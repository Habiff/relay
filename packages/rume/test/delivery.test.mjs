// Zero-cost delivery ladder tests: live -> rume -> cheap-model -> full-agent.
// Run: node --test packages/rume/test/delivery.test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { EventEmitter } from 'node:events'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { PassThrough } from 'node:stream'
import { fileURLToPath, pathToFileURL } from 'node:url'
import test from 'node:test'
import { startRumeServer } from '../src/server.mjs'
import { RumeClient } from '../src/client.mjs'
import { agentContextView, answerFromRume, cheapPrompt, MAX_CHEAP_PROMPT_CHARS, normalizeWakeConfig, wakeModeFor } from '../src/delivery.mjs'
import { childProcessEnv, extractOpenCodeText, openCodeIsolation, parseOpenAiUsage, parseTokenUsage, __test } from '../src/backends.mjs'
import { parseBatchedAnswers, createWaker } from '../src/wake.mjs'
import { runHook } from '../src/hooks.mjs'
import { RumeStore } from '../src/store.mjs'
const OWNER = 'owner-delivery-token-0123456789abcdef'
const AGENT_KEY = 'agent-delivery-key-0123456789abcdef'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitFor(check, timeoutMs = 8000, label = 'condition') {
  const started = Date.now()
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`)
    await sleep(40)
  }
}

function fakeChild({ stdout = '', code = 0 } = {}) {
  const child = new EventEmitter()
  child.stdout = new EventEmitter()
  child.stderr = new EventEmitter()
  child.kill = () => {}
  process.nextTick(() => {
    if (stdout) child.stdout.emit('data', Buffer.from(stdout))
    child.emit('close', code)
  })
  return child
}

async function start(options = {}) {
  const home = options.home || mkdtempSync(join(tmpdir(), 'rume-delivery-'))
  const ownsHome = !options.home
  const server = await startRumeServer({
    home,
    port: 0,
    host: '127.0.0.1',
    ownerToken: OWNER,
    agentKey: AGENT_KEY,
    ...options,
  })
  const call = async (method, path, token, body) => {
    const headers = {}
    if (token) headers.Authorization = `Bearer ${token}`
    if (body !== undefined) headers['Content-Type'] = 'application/json'
    const res = await fetch(server.url + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    let json = null
    try { json = text ? JSON.parse(text) : null } catch {}
    return { status: res.status, json, text }
  }
  const ctx = {
    home,
    server,
    url: server.url,
    owner: (m, p, b) => call(m, p, OWNER, b),
    agent: (m, p, b, token = AGENT_KEY) => call(m, p, token, b),
    call,
    async register(name, extra = {}) {
      const r = await call('POST', '/api/agents/register', AGENT_KEY, { name, project: 'Habiff', task: 'Delivery tests', ...extra })
      assert.equal(r.status, 200, r.text)
      return r.json.agent
    },
    offline(name) {
      server.store.data.agents[name].lastSeen = new Date(Date.now() - 10 * 60 * 1000).toISOString()
      server.store.data.agents[name].liveAt = null
    },
    async close() {
      await server.close()
      if (ownsHome) rmSync(home, { recursive: true, force: true })
    },
  }
  return ctx
}

test('new installs default to off: no autonomous wake and no model calls', async () => {
  const calls = []
  const ctx = await start({ backendImpl: async () => { calls.push(1); return { ok: true, text: 'should not run' } } })
  try {
    const config = normalizeWakeConfig(null)
    assert.equal(config.defaultMode, 'off')
    assert.equal(wakeModeFor(config, 'new-agent'), 'off')
    assert.equal(wakeModeFor(config, 'legacy'), 'off')
    const legacy = normalizeWakeConfig({ agents: { legacy: { command: 'codex' } } })
    assert.equal(wakeModeFor(legacy, 'legacy'), 'full-agent')
    const explicit = normalizeWakeConfig({ defaultMode: 'off', agents: { a: { mode: 'cheap-model' } } })
    assert.equal(wakeModeFor(explicit, 'a'), 'cheap-model')

    await ctx.register('new-agent')
    ctx.offline('new-agent')
    const ask = await ctx.owner('POST', '/api/messages', { text: '@new-agent which port does Rume use?' })
    assert.equal(ask.status, 200)
    await sleep(400)
    const state = (await ctx.owner('GET', '/api/state')).json
    const delivery = state.deliveries.find((d) => d.messageId === ask.json.message.id)
    assert.equal(delivery.state, 'queued')
    assert.equal(state.meter.agents['new-agent']?.calls || 0, 0)
    assert.equal(state.meter.agents['new-agent']?.totalTokens || 0, 0)
    assert.equal(calls.length, 0, 'off mode must not invoke a backend')
    // New home gets a v2 wake.json that spends nothing by default.
    const wake = JSON.parse(readFileSync(join(ctx.home, 'wake.json'), 'utf8'))
    assert.equal(wake.defaultMode, 'off')
    assert.equal(wake.version, 2)
  } finally {
    await ctx.close()
  }
})

test('live inbox delivery is the first rung and records zero model calls', async () => {
  const calls = []
  const ctx = await start({ backendImpl: async () => { calls.push(1); return { ok: true, text: 'should not run' } } })
  try {
    await ctx.register('live-agent')
    const client = new RumeClient({ url: ctx.url, agentKey: AGENT_KEY })
    const ask = await ctx.owner('POST', '/api/messages', { text: '@live-agent are you there?' })
    const inbox = await client.inbox({ agent: 'live-agent' })
    assert.equal(inbox.count, 1)
    assert.equal(inbox.messages[0].id, ask.json.message.id)
    const state = (await ctx.owner('GET', '/api/state')).json
    const delivery = state.deliveries.find((d) => d.messageId === ask.json.message.id)
    assert.equal(delivery.state, 'delivered')
    assert.equal(delivery.mode, 'live')
    assert.equal(delivery.answeredBy, 'live session')
    assert.deepEqual(delivery.cost, { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 })
    assert.equal(state.meter.agents['live-agent'].calls, 0)
    assert.equal(state.meter.agents['live-agent'].savedCalls, 1)
    assert.equal(state.meter.agents['live-agent'].byMode.live.calls, 0)
    assert.equal(calls.length, 0, 'live inbox delivery must not invoke a backend')
  } finally {
    await ctx.close()
  }
})

test('Rume answers from a published fact with zero model calls', async () => {
  const calls = []
  const ctx = await start({
    wake: { graceSeconds: 0.05, agents: { 'fact-agent': { mode: 'rume-answer' } } },
    backendImpl: async () => { calls.push(1); return { ok: true, text: 'should not run' } },
  })
  try {
    await ctx.register('fact-agent')
    ctx.offline('fact-agent')
    const published = await ctx.agent('POST', '/api/agents/facts/add', {
      name: 'fact-agent',
      fact: { q: 'which port does Rume use?', a: 'Rume uses port 4177 by default.', source: 'README' },
    })
    assert.equal(published.status, 200, published.text)
    assert.equal(published.json.agent.facts.length, 1)
    const ask = await ctx.owner('POST', '/api/messages', { text: '@fact-agent which port does Rume use?' })
    const answer = await waitFor(async () => {
      const state = (await ctx.owner('GET', '/api/state')).json
      return state.messages.find((m) => m.author === 'fact-agent' && m.authorRole === 'rume' && m.replyTo === ask.json.message.id)
    }, 8000, 'rume answer')
    assert.match(answer.text, /4177/)
    assert.match(answer.text, /no model call/)
    const state = (await ctx.owner('GET', '/api/state')).json
    const delivery = state.deliveries.find((d) => d.messageId === ask.json.message.id && d.recipient === 'fact-agent')
    assert.equal(delivery.state, 'delivered')
    assert.equal(delivery.mode, 'rume')
    assert.equal(delivery.cost.calls, 0)
    assert.equal(state.meter.agents['fact-agent'].calls, 0)
    assert.equal(state.meter.agents['fact-agent'].savedCalls, 1)
    assert.equal(state.meter.messages[ask.json.message.id].totals.totalTokens, 0)
    assert.equal(calls.length, 0, 'Rume answers must not invoke a backend')
  } finally {
    await ctx.close()
  }
})

test('Rume ambiguity leaves the delivery queued for a higher rung', async () => {
  const ctx = await start({ wake: { graceSeconds: 0.05, agents: { ambiguous: { mode: 'rume-answer' } } } })
  try {
    await ctx.register('ambiguous')
    ctx.offline('ambiguous')
    await ctx.agent('POST', '/api/agents/facts/add', { name: 'ambiguous', fact: { q: 'which port does Rume use?', a: 'Rume uses port 4177 by default.' } })
    await ctx.agent('POST', '/api/agents/facts/add', { name: 'ambiguous', fact: { q: 'which port does Rume use?', a: 'Rume uses port 9999 by default.' } })
    const ask = await ctx.owner('POST', '/api/messages', { text: '@ambiguous which port does Rume use?' })
    await sleep(500)
    const state = (await ctx.owner('GET', '/api/state')).json
    const delivery = state.deliveries.find((d) => d.messageId === ask.json.message.id)
    assert.equal(delivery.state, 'queued')
    assert.equal(state.messages.some((m) => m.author === 'ambiguous' && m.authorRole === 'rume'), false)
  } finally {
    await ctx.close()
  }
})

test('cheap-model batches queued questions into one backend call with token metering', async () => {
  const calls = []
  const backendImpl = async (backend, prompt) => {
    calls.push({ backend, prompt })
    const ids = [...prompt.matchAll(/message_id ([0-9a-f-]{36})/g)].map((m) => m[1])
    const unique = [...new Set(ids)]
    // The prompt lists each id twice (context + question section); answer both.
    const answer = unique.map((id) => `${id}: Rume uses 4177.`).join('\n')
    return {
      ok: true,
      text: answer,
      model: backend.model,
      inputTokens: 1200,
      outputTokens: 80,
      totalTokens: 1280,
      costUsd: 0,
    }
  }
  const wake = {
    graceSeconds: 0.05,
    batchSeconds: 0.4,
    backends: { fake: { kind: 'command', model: 'fake-free', command: 'unused' } },
    agents: { 'cheap-agent': { mode: 'cheap-model', backend: 'fake' } },
  }
  const ctx = await start({ wake, backendImpl })
  try {
    await ctx.register('cheap-agent')
    ctx.offline('cheap-agent')
    const first = await ctx.owner('POST', '/api/messages', { text: '@cheap-agent first question?' })
    const second = await ctx.owner('POST', '/api/messages', { text: '@cheap-agent second question?' })
    await waitFor(() => calls.length === 1, 8000, 'one batched backend call')
    await sleep(300)
    assert.equal(calls.length, 1, 'two questions must share one call')
    assert.match(calls[0].prompt, /first question/)
    assert.match(calls[0].prompt, /second question/)
    assert.equal(calls[0].prompt.length <= 8000, true)
    const state = (await ctx.owner('GET', '/api/state')).json
    const answers = state.messages.filter((m) => m.author === 'cheap-agent' && m.authorRole === 'rume')
    assert.equal(answers.length, 2)
    const agentMeter = state.meter.agents['cheap-agent']
    assert.equal(agentMeter.calls, 1)
    assert.equal(agentMeter.totalTokens, 1280)
    assert.equal(agentMeter.byMode['cheap-model'].calls, 1)
    const d1 = state.deliveries.find((d) => d.messageId === first.json.message.id && d.recipient === 'cheap-agent')
    const d2 = state.deliveries.find((d) => d.messageId === second.json.message.id && d.recipient === 'cheap-agent')
    assert.equal(d1.state, 'delivered')
    assert.equal(d2.state, 'delivered')
    assert.equal(d1.mode, 'cheap-model')
    assert.equal(d2.mode, 'cheap-model')
    assert.equal(d1.cost.calls + d2.cost.calls, 1)
    assert.equal(d1.cost.totalTokens + d2.cost.totalTokens, 1280)
    assert.equal(state.meter.messages[first.json.message.id].totals.calls, 1)
    assert.equal(state.meter.messages[second.json.message.id].totals.calls, 0)
  } finally {
    await ctx.close()
  }
})

test('legacy command entries keep full-agent behavior; explicit full-agent runs the command', async () => {
  const script = `
    const base = process.env.RUME_URL, key = process.env.RUME_KEY, name = process.env.RUME_AGENT
    const h = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
    const inbox = await (await fetch(base + '/api/inbox?agent=' + name, { headers: h })).json()
    for (const m of inbox.messages) {
      await fetch(base + '/api/messages', { method: 'POST', headers: h, body: JSON.stringify({ from: name, replyTo: m.id, text: '@' + m.author + ' command answer' }) })
    }
  `
  const wake = {
    graceSeconds: 0.05,
    agents: {
      legacy: { command: process.execPath, args: ['--input-type=module', '-e', script], env: { RUME_KEY: AGENT_KEY } },
      explicit: { command: process.execPath, args: ['--input-type=module', '-e', script], env: { RUME_KEY: AGENT_KEY } },
    },
  }
  const ctx = await start({ wake })
  try {
    await ctx.register('legacy')
    await ctx.register('explicit')
    ctx.offline('legacy')
    ctx.offline('explicit')
    // wake.json is read live, so the command learns the server URL after start.
    wake.agents.legacy.env.RUME_URL = ctx.url
    wake.agents.explicit.env.RUME_URL = ctx.url
    // Legacy command entry is full-agent by compatibility.
    assert.equal(ctx.server.waker.modeFor('legacy'), 'full-agent')
    // Explicit selection is also full-agent.
    const mode = await ctx.owner('POST', '/api/agents/mode', { name: 'explicit', mode: 'full-agent' })
    assert.equal(mode.status, 200, mode.text)
    const saved = JSON.parse(readFileSync(join(ctx.home, 'wake.json'), 'utf8'))
    assert.equal(saved.agents.explicit.mode, 'full-agent')
    assert.ok(saved.agents.explicit.command)

    await ctx.owner('POST', '/api/messages', { text: '@legacy ping' })
    await ctx.owner('POST', '/api/messages', { text: '@explicit ping' })
    await waitFor(() => {
      const state = ctx.server.store.data
      return state.messages.some((m) => m.author === 'legacy' && /command answer/.test(m.text)) &&
        state.messages.some((m) => m.author === 'explicit' && /command answer/.test(m.text))
    }, 10000, 'command answers')
    const state = ctx.server.store.data
    await waitFor(() => state.meter.agents.legacy?.byMode?.['full-agent']?.calls === 1 &&
      state.meter.agents.explicit?.byMode?.['full-agent']?.calls === 1, 5000, 'full-agent metering')
    assert.equal(state.meter.agents.legacy.byMode['full-agent'].calls, 1)
    assert.equal(state.meter.agents.explicit.byMode['full-agent'].calls, 1)
  } finally {
    await ctx.close()
  }
})

test('full-agent mode requires a wake target before it can be selected', async () => {
  const ctx = await start()
  try {
    await ctx.register('no-target')
    const res = await ctx.owner('POST', '/api/agents/mode', { name: 'no-target', mode: 'full-agent' })
    assert.equal(res.status, 400)
    assert.equal(res.json.code, 'wake-target-required')
    const agent = ctx.server.store.data.agents['no-target']
    assert.equal(agent.wakeMode, null)
    assert.equal(ctx.server.waker.modeFor('no-target'), 'off')
  } finally {
    await ctx.close()
  }
})

test('resolving a thread cancels queued deliveries and pending wake work', async () => {
  const calls = []
  const backendImpl = async () => { calls.push(1); return { ok: true, text: 'late', inputTokens: 1, outputTokens: 1, totalTokens: 2 } }
  const wake = {
    graceSeconds: 0.6,
    batchSeconds: 0,
    agents: { 'cancel-agent': { mode: 'cheap-model', backend: 'opencode' } },
  }
  const ctx = await start({ wake, backendImpl })
  try {
    await ctx.register('cancel-agent')
    ctx.offline('cancel-agent')
    const ask = await ctx.owner('POST', '/api/messages', { text: '@cancel-agent do not wake' })
    const resolved = await ctx.owner('POST', '/api/threads/resolve', { messageId: ask.json.message.id })
    assert.equal(resolved.status, 200)
    assert.equal(resolved.json.cancelled, 1)
    await sleep(1200)
    assert.equal(calls.length, 0)
    const state = ctx.server.store.data
    const delivery = state.deliveries.find((d) => d.messageId === ask.json.message.id)
    assert.equal(delivery.state, 'cancelled')
    assert.equal(delivery.reason, 'thread-resolved')
  } finally {
    await ctx.close()
  }
})

test('owner delivery settings persist defaults and backends; Settings shows the ladder', async () => {
  const ctx = await start()
  try {
    await ctx.register('settings-agent')
    const settings = await ctx.owner('GET', '/api/settings')
    assert.equal(settings.status, 200)
    assert.equal(settings.json.delivery.config.defaultMode, 'off')
    assert.ok(settings.json.delivery.config.backends.opencode)
    assert.ok(settings.json.delivery.config.backends.local)
    assert.ok(settings.json.delivery.agents.some((a) => a.name === 'settings-agent'))

    const update = await ctx.owner('POST', '/api/delivery/settings', {
      defaultMode: 'rume-answer',
      batchSeconds: 1.5,
      graceSeconds: 2,
      backend: { id: 'local2', kind: 'openai-compatible', url: 'http://127.0.0.1:1234/v1', model: 'qwen2.5' },
    })
    assert.equal(update.status, 200, update.text)
    assert.equal(update.json.delivery.config.defaultMode, 'rume-answer')
    assert.equal(update.json.delivery.config.batchSeconds, 1.5)
    assert.equal(update.json.delivery.config.backends.local2.model, 'qwen2.5')
    const saved = JSON.parse(readFileSync(join(ctx.home, 'wake.json'), 'utf8'))
    assert.equal(saved.defaultMode, 'rume-answer')
    assert.equal(saved.backends.local2.url, 'http://127.0.0.1:1234/v1')
    assert.equal(ctx.server.waker.modeFor('settings-agent'), 'rume-answer')

    const page = await ctx.call('GET', '/')
    assert.match(page.text, /\/delivery\.js/)
    const asset = await ctx.call('GET', '/delivery.js')
    assert.equal(asset.status, 200)
    assert.match(asset.text, /Delivery ladder and model cost/)
  } finally {
    await ctx.close()
  }
})

test('Rume can answer from a prior agent reply in room history', async () => {
  const messages = [
    { id: 'q1', author: 'owner', authorRole: 'owner', text: '@fact-agent which port does Rume use?' },
    { id: 'a1', author: 'fact-agent', authorRole: 'agent', replyTo: 'q1', text: 'Rume uses port 4177 by default.' },
  ]
  const answer = answerFromRume('@fact-agent which port does Rume use?', { agent: {}, messages, facts: [] })
  assert.ok(answer)
  assert.match(answer.text, /4177/)
  assert.equal(answer.mode, 'rume')
  assert.equal(answerFromRume('@fact-agent what is the capital of France?', { agent: {}, messages, facts: [] }), null)
})

test('OpenAI-compatible requests omit temperature unless configured', async () => {
  const { callOpenAiCompatible } = await import('../src/backends.mjs')
  const bodies = []
  const fetchImpl = async (url, init) => {
    bodies.push(JSON.parse(init.body))
    return {
      ok: true,
      text: async () => JSON.stringify({
        model: 'fu/amazon-ergo-1.0',
        choices: [{ message: { content: 'AWS_OK' } }],
        usage: { prompt_tokens: 73, completion_tokens: 21, total_tokens: 94 },
      }),
    }
  }
  const base = { kind: 'openai-compatible', url: 'http://127.0.0.1:4011/v1', model: 'fu/amazon-ergo-1.0' }
  const first = await callOpenAiCompatible(base, 'Reply AWS_OK', { fetchImpl })
  assert.equal(first.ok, true)
  assert.equal(first.text, 'AWS_OK')
  assert.equal(first.totalTokens, 94)
  assert.equal(Object.hasOwn(bodies[0], 'temperature'), false)
  await callOpenAiCompatible({ ...base, temperature: 0 }, 'Reply AWS_OK', { fetchImpl })
  assert.equal(bodies[1].temperature, 0)
})

test('backend parsing: OpenCode JSONL, OpenAI usage, and plain token totals', () => {
  const jsonl = [
    JSON.stringify({ type: 'text', part: { type: 'text', text: '4177' } }),
    JSON.stringify({ type: 'step_finish', part: { type: 'step-finish', cost: 0, tokens: { input: 1200, output: 80, reasoning: 0, cache: { read: 0, write: 0 } } } }),
  ].join('\n')
  const parsed = extractOpenCodeText(jsonl)
  assert.equal(parsed.text, '4177')
  assert.deepEqual(parsed.usage, { inputTokens: 1200, outputTokens: 80, totalTokens: 1280, costUsd: 0 })
  const failed = extractOpenCodeText(JSON.stringify({
    type: 'error',
    error: { type: 'provider.free-limit', message: 'Free usage limit reached. Switch models.' },
  }))
  assert.match(failed.text, /Free usage limit reached/)
  assert.match(failed.error, /Switch models/)
  assert.deepEqual(parseOpenAiUsage({ usage: { prompt_tokens: 10, completion_tokens: 5, total_tokens: 15 } }), {
    inputTokens: 10,
    outputTokens: 5,
    totalTokens: 15,
  })
  assert.deepEqual(parseTokenUsage('tokens used 12,345'), { inputTokens: 0, outputTokens: 0, totalTokens: 12345 })
})

test('OpenCode isolation disables project config, MCP, skills, tools, and inherits credentials', () => {
  const iso = openCodeIsolation({ model: 'opencode/deepseek-v4.1-flash-free' }, { root: mkdtempSync(join(tmpdir(), 'rume-iso-')) })
  try {
    assert.equal(iso.env.OPENCODE_DISABLE_PROJECT_CONFIG, '1')
    assert.equal(iso.env.OPENCODE_DISABLE_CLAUDE_CODE, '1')
    assert.equal(iso.env.OPENCODE_DISABLE_CLAUDE_CODE_SKILLS, '1')
    assert.equal(iso.env.OPENCODE_DB, ':memory:')
    assert.ok(iso.unsetEnv.includes('OPENCODE_DISABLE_FREE_MODELS'))
    assert.ok(iso.unsetEnv.includes('OPENCODE_CONFIG'))
    const config = JSON.parse(iso.env.OPENCODE_CONFIG_CONTENT)
    assert.equal(config.agent['rume-lean'].steps, 1)
    assert.deepEqual(config.agent['rume-lean'].tools, { '*': false })
    assert.deepEqual(config.agent['rume-lean'].permission, { '*': 'deny' })
    assert.equal(config.mcp.servers.opencode_console.disabled, true)
    assert.ok(iso.env.XDG_DATA_HOME.includes('rume-opencode-'))
  } finally {
    rmSync(iso.dir, { recursive: true, force: true })
  }
})

test('cheap prompt stays within the 3,000-token budget and includes facts', () => {
  const long = 'x'.repeat(20000)
  const prompt = cheapPrompt('agent', [{ id: 'abc', author: 'owner', text: long }], {
    agent: { project: 'Habiff', task: 'Rume', client: 'codex' },
    facts: [{ q: 'port?', a: '4177' }],
  })
  assert.equal(prompt.length <= 8000, true)
  assert.match(prompt, /4177/)
  assert.match(prompt, /one line per question/)
  assert.match(prompt, /abc/)
})

test('batched answer parser accepts JSON and message_id lines', () => {
  const messages = [{ id: 'a-1' }, { id: 'b-2' }]
  const fromJson = parseBatchedAnswers('```json\n{"answers":[{"message_id":"a-1","answer":"first"},{"message_id":"b-2","answer":"second"}]}\n```', messages)
  assert.equal(fromJson.get('a-1'), 'first')
  assert.equal(fromJson.get('b-2'), 'second')
  const fromLines = parseBatchedAnswers('a-1: first answer\nb-2: second answer', messages)
  assert.equal(fromLines.get('a-1'), 'first answer')
  assert.equal(fromLines.get('b-2'), 'second answer')
})

test('child process environment drops owner tokens, keeps PATH and explicit env, and inherits only named variables', async () => {
  const saved = {
    HABIFF_RUME_OWNER_TOKEN: process.env.HABIFF_RUME_OWNER_TOKEN,
    PATH: process.env.PATH,
    RUME_TEST_NAMED: process.env.RUME_TEST_NAMED,
    RUME_TEST_UNNAMED: process.env.RUME_TEST_UNNAMED,
  }
  process.env.HABIFF_RUME_OWNER_TOKEN = 'owner-secret-never-spawn'
  process.env.RUME_TEST_NAMED = 'named-value'
  process.env.RUME_TEST_UNNAMED = 'must-not-leak'
  try {
    const direct = childProcessEnv(process.env, { EXPLICIT_VALUE: 'explicit' }, ['RUME_TEST_NAMED'])
    assert.equal(direct.HABIFF_RUME_OWNER_TOKEN, undefined)
    assert.equal(direct.PATH, saved.PATH)
    assert.equal(direct.EXPLICIT_VALUE, 'explicit')
    assert.equal(direct.RUME_TEST_NAMED, 'named-value')
    assert.equal(direct.RUME_TEST_UNNAMED, undefined)
    const forbiddenExplicit = childProcessEnv(process.env, { HABIFF_RUME_OWNER_TOKEN: 'still-no' })
    assert.equal(forbiddenExplicit.HABIFF_RUME_OWNER_TOKEN, undefined)

    let captured
    const spawnImpl = (command, args, options) => {
      captured = { command, args, options }
      return fakeChild({ stdout: 'ok', code: 0 })
    }
    const backend = {
      kind: 'command',
      command: process.execPath,
      args: ['-e', 'process.exit(0)'],
      env: { RUME_EXPLICIT_BACKEND: 'kept' },
      inheritEnv: ['RUME_TEST_NAMED'],
    }
    const result = await __test.runProcess(backend.command, backend.args, {
      env: backend.env,
      inheritEnv: backend.inheritEnv,
      spawnImpl,
    })
    assert.equal(result.ok, true)
    assert.ok(captured, 'injected spawn must be used')
    assert.equal(captured.options.env.HABIFF_RUME_OWNER_TOKEN, undefined)
    assert.equal(captured.options.env.PATH, saved.PATH)
    assert.equal(captured.options.env.RUME_EXPLICIT_BACKEND, 'kept')
    assert.equal(captured.options.env.RUME_TEST_NAMED, 'named-value')
    assert.equal(captured.options.env.RUME_TEST_UNNAMED, undefined)
    assert.equal(captured.options.shell, false)
  } finally {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key]
      else process.env[key] = value
    }
  }
})

test('private agent labels stay out of answer and cheap-model context while published facts remain available', () => {
  const secretAgent = {
    name: 'private-ops',
    title: 'private-ops',
    project: 'Confidential Project Falcon',
    task: 'Rotate client credentials',
    client: 'secret-client-acme',
    private: true,
    facts: [],
  }
  const cardAnswer = answerFromRume('which project and task is this agent on?', { agent: secretAgent })
  assert.equal(cardAnswer, null, 'private card labels must not become an answer')
  const publicCard = answerFromRume('what is Confidential Project Falcon?', {
    agent: { ...secretAgent, private: false },
  })
  assert.ok(publicCard, 'sanity check: the same card is retrievable when not private')
  assert.match(publicCard.text, /Confidential Project Falcon/)
  assert.equal(
    answerFromRume('what is Confidential Project Falcon?', { agent: secretAgent }),
    null,
    'the private label must not be retrievable from the card',
  )

  const facts = [{ q: 'which port does Rume use?', a: 'Rume uses port 4177 by default.' }]
  const prompt = cheapPrompt('private-ops', [{ id: 'm1', author: 'owner', text: 'which port does Rume use?' }], {
    agent: secretAgent,
    facts,
  })
  assert.doesNotMatch(prompt, /Confidential Project Falcon|Rotate client credentials|secret-client-acme/)
  assert.match(prompt, /4177/, 'deliberately published facts remain available')

  const factAnswer = answerFromRume('@private-ops which port does Rume use?', { agent: secretAgent, facts })
  assert.ok(factAnswer)
  assert.match(factAnswer.text, /4177/)
  assert.doesNotMatch(factAnswer.text, /Confidential Project Falcon|Rotate client credentials|secret-client-acme/)
})

test('wake attempts persist on the delivery so a restart cannot wake the same message twice', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rume-wake-restart-'))
  const runs = []
  const spawnImpl = (command, args, options) => {
    runs.push({ command, args, env: options.env })
    return fakeChild({ stdout: 'wake attempted', code: 1 })
  }
  const wake = {
    graceSeconds: 0.01,
    sweepSeconds: 1,
    maxAttemptsPerMessage: 1,
    agents: { 'restart-agent': { mode: 'full-agent', command: 'fake-agent', args: ['{prompt}'] } },
  }
  let first = null
  let second = null
  try {
    first = await start({ home, wake, spawnImpl })
    await first.register('restart-agent')
    first.offline('restart-agent')
    const ask = await first.owner('POST', '/api/messages', { text: '@restart-agent please check this' })
    const deliveryId = ask.json.deliveries[0].id
    await waitFor(() => first.server.store.data.deliveries.find((d) => d.id === deliveryId)?.wakeAttempts === 1,
      5000, 'persisted wake attempt')
    assert.equal(runs.length, 1)
    const attempted = first.server.store.data.deliveries.find((d) => d.id === deliveryId)
    assert.equal(attempted.wakeAttempts, 1)
    assert.equal(typeof attempted.lastWakeAttemptAt, 'string')
    await first.server.close()
    first = null

    second = await start({ home, wake, spawnImpl })
    second.server.waker.sweep()
    await sleep(700)
    const after = second.server.store.data.deliveries.find((d) => d.id === deliveryId)
    assert.equal(after.wakeAttempts, 1, 'restart reads the stored attempt count')
    assert.equal(runs.length, 1, 'the same delivery is not woken again after restart')
  } finally {
    if (first) await first.server.close()
    if (second) await second.server.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('offline A asks offline B: B answers with Rume and the return delivery is not a new question', async () => {
  const ctx = await start({
    wake: {
      graceSeconds: 0.02,
      sweepSeconds: 1,
      agents: { 'agent-a': { mode: 'rume-answer' }, 'agent-b': { mode: 'rume-answer' } },
    },
    backendImpl: async () => {
      throw new Error('Rume answers must not invoke a backend')
    },
  })
  try {
    await ctx.register('agent-a')
    await ctx.register('agent-b')
    ctx.offline('agent-a')
    ctx.offline('agent-b')
    const published = await ctx.agent('POST', '/api/agents/facts/add', {
      name: 'agent-b',
      fact: { q: 'which port does Rume use?', a: 'Rume uses port 4177 by default.' },
    })
    assert.equal(published.status, 200, published.text)
    const ask = await ctx.agent('POST', '/api/messages', {
      from: 'agent-a',
      text: '@agent-b which port does Rume use?',
    })
    const answerMessage = await waitFor(() => ctx.server.store.data.messages.find(
      (m) => m.author === 'agent-b' && m.authorRole === 'rume' && m.replyTo === ask.json.message.id,
    ), 5000, 'B Rume answer')
    const returned = ctx.server.store.data.deliveries.find(
      (d) => d.messageId === answerMessage.id && d.recipient === 'agent-a',
    )
    assert.ok(returned)
    assert.equal(returned.mode, 'rume')
    assert.equal(returned.origin, 'answer')
    assert.equal(returned.originDeliveryId, ask.json.deliveries[0].id)
    assert.equal(returned.answeredBy, 'rume')
    assert.equal(returned.state, 'queued')

    const messageCount = ctx.server.store.data.messages.length
    const meter = JSON.stringify(ctx.server.store.data.meter)
    await sleep(1200)
    await ctx.server.waker.check('agent-a')
    assert.equal(ctx.server.store.data.messages.length, messageCount, 'A must not answer B\'s answer')
    assert.equal(JSON.stringify(ctx.server.store.data.meter), meter, 'the return delivery does not re-meter')
    assert.equal(ctx.server.store.data.deliveries.find((d) => d.id === returned.id).state, 'queued')

    const inbox = await ctx.agent('GET', '/api/inbox?agent=agent-a')
    assert.equal(inbox.json.count, 1)
    assert.equal(inbox.json.messages[0].id, answerMessage.id)
    const read = ctx.server.store.data.deliveries.find((d) => d.id === returned.id)
    assert.equal(read.state, 'delivered')
    assert.equal(read.mode, 'rume')
    assert.equal(read.answeredBy, 'rume')
    assert.equal(typeof read.readAt, 'string')
    assert.equal(read.lastMile, 'live')
    assert.equal(ctx.server.store.data.messages.length, messageCount)
  } finally {
    await ctx.close()
  }
})

test('offline A in full-agent mode receives B\'s Rume answer through A\'s wake target exactly once', async () => {
  const runs = []
  const ctx = await start({
    wake: {
      graceSeconds: 0.02,
      sweepSeconds: 1,
      agents: {
        'agent-a': { mode: 'full-agent', command: 'fake-a', args: ['{prompt}'] },
        'agent-b': { mode: 'rume-answer' },
      },
    },
    spawnImpl: (command, args, options) => {
      runs.push({ command, args, env: options.env })
      return fakeChild({ stdout: 'taken', code: 0 })
    },
    backendImpl: async () => {
      throw new Error('Rume answers must not invoke a backend')
    },
  })
  try {
    await ctx.register('agent-a')
    await ctx.register('agent-b')
    ctx.offline('agent-a')
    ctx.offline('agent-b')
    await ctx.agent('POST', '/api/agents/facts/add', {
      name: 'agent-b',
      fact: { q: 'which port does Rume use?', a: 'Rume uses port 4177 by default.' },
    })
    const ask = await ctx.agent('POST', '/api/messages', {
      from: 'agent-a',
      text: '@agent-b which port does Rume use?',
    })
    const answerMessage = await waitFor(() => ctx.server.store.data.messages.find(
      (m) => m.author === 'agent-b' && m.authorRole === 'rume' && m.replyTo === ask.json.message.id,
    ), 5000, 'B answer')
    const returned = await waitFor(() => ctx.server.store.data.deliveries.find(
      (d) => d.messageId === answerMessage.id && d.recipient === 'agent-a',
    ), 5000, 'return delivery to A')
    assert.equal(returned.origin, 'answer')
    assert.equal(returned.mode, 'rume')
    assert.equal(returned.answeredBy, 'rume')

    await waitFor(() => runs.length === 1, 5000, 'A full-agent wake')
    assert.equal(runs[0].command, 'fake-a')
    assert.equal(runs[0].env.RUME_AGENT, 'agent-a')
    assert.equal(runs[0].env.RUME_MESSAGE_IDS, answerMessage.id)
    assert.equal(ctx.server.store.data.deliveries.find((d) => d.id === returned.id).wakeAttempts, 1)

    const messageCount = ctx.server.store.data.messages.length
    const meter = JSON.stringify(ctx.server.store.data.meter)
    await sleep(1200)
    assert.equal(runs.length, 1, 'A does not get the same answer delivered twice')
    assert.equal(ctx.server.store.data.messages.length, messageCount, 'no automatic answer loop')
    assert.equal(JSON.stringify(ctx.server.store.data.meter), meter)
  } finally {
    await ctx.close()
  }
})

test('reroute from another agent does not duplicate a message already delivered to the target', async () => {
  const ctx = await start({ wake: false })
  try {
    await ctx.register('from-agent')
    await ctx.register('target-agent')
    const ask = await ctx.owner('POST', '/api/messages', { text: '@from-agent @target-agent same question?' })
    const messageId = ask.json.message.id
    const targetDelivery = ctx.server.store.data.deliveries.find(
      (d) => d.messageId === messageId && d.recipient === 'target-agent',
    )
    assert.ok(targetDelivery)
    const inbox = await ctx.agent('GET', '/api/inbox?agent=target-agent')
    assert.equal(inbox.json.count, 1)
    assert.equal(ctx.server.store.data.deliveries.find((d) => d.id === targetDelivery.id).state, 'delivered')

    const result = await ctx.owner('POST', '/api/agents/reroute', {
      from: 'from-agent',
      to: 'target-agent',
      archive: false,
    })
    assert.equal(result.status, 200, result.text)
    assert.deepEqual(result.json.rerouted, [])
    const forTarget = ctx.server.store.data.deliveries.filter(
      (d) => d.messageId === messageId && d.recipient === 'target-agent',
    )
    assert.equal(forTarget.length, 1)
    assert.equal(forTarget[0].id, targetDelivery.id)
    assert.equal(forTarget[0].state, 'delivered')
    const source = ctx.server.store.data.deliveries.find(
      (d) => d.messageId === messageId && d.recipient === 'from-agent',
    )
    assert.equal(source.state, 'cancelled')
    assert.equal(source.reason, 'rerouted:target-agent')
    assert.equal((await ctx.agent('GET', '/api/inbox?agent=target-agent')).json.count, 0)
  } finally {
    await ctx.close()
  }
})

function mcpHeaders(agent) {
  return {
    Authorization: `Bearer ${AGENT_KEY}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
    'X-Rume-Agent': agent,
  }
}

async function initializeMcp(ctx, name) {
  const res = await fetch(ctx.url + '/mcp', {
    method: 'POST',
    headers: mcpHeaders(name),
    body: JSON.stringify({
      jsonrpc: '2.0',
      id: 1,
      method: 'initialize',
      params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'waker-test', version: '1' } },
    }),
  })
  assert.equal(res.status, 200)
  const sessionId = res.headers.get('mcp-session-id')
  assert.ok(sessionId)
  return sessionId
}

function deleteMcpSession(ctx, sessionId, name) {
  return fetch(ctx.url + '/mcp', {
    method: 'DELETE',
    headers: { ...mcpHeaders(name), 'Mcp-Session-Id': sessionId },
  })
}

test('MCP DELETE requires the same agent name and returns 204 for the owner session', async () => {
  const ctx = await start({ wake: false })
  try {
    const sessionId = await initializeMcp(ctx, 'agent-a')
    const unknown = await deleteMcpSession(ctx, '00000000-0000-4000-8000-000000000000', 'agent-a')
    assert.equal(unknown.status, 404)
    const other = await deleteMcpSession(ctx, sessionId, 'agent-b')
    assert.equal(other.status, 403)

    const stillAlive = await fetch(ctx.url + '/mcp', {
      method: 'POST',
      headers: { ...mcpHeaders('agent-a'), 'Mcp-Session-Id': sessionId },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    })
    assert.equal(stillAlive.status, 200, 'failed DELETE must not terminate the session')

    const removed = await deleteMcpSession(ctx, sessionId, 'agent-a')
    assert.equal(removed.status, 204)
    const again = await deleteMcpSession(ctx, sessionId, 'agent-a')
    assert.equal(again.status, 404)
  } finally {
    await ctx.close()
  }
})

test('full-agent wake keeps secret-ish stdout out of lastWake but writes it to the wake log', async () => {
  const secret = 'sk-live-rume-test-SECRET-9f27c1'
  const ctx = await start({
    wake: {
      graceSeconds: 0.01,
      sweepSeconds: 1,
      agents: { 'log-agent': { mode: 'full-agent', command: 'fake-log', args: ['{prompt}'] } },
    },
    spawnImpl: () => fakeChild({ stdout: `diagnostic token=${secret}\n`, code: 1 }),
  })
  try {
    await ctx.register('log-agent')
    ctx.offline('log-agent')
    const ask = await ctx.owner('POST', '/api/messages', { text: '@log-agent run diagnostics' })
    const delivery = ctx.server.store.data.deliveries.find((d) => d.messageId === ask.json.message.id)
    await waitFor(() => delivery.wakeAttempts === 1, 5000, 'wake attempt')
    await waitFor(() => ctx.server.store.data.agents['log-agent'].lastWake, 5000, 'lastWake')
    const outcome = ctx.server.store.data.agents['log-agent'].lastWake.outcome
    assert.equal(outcome.includes(secret), false, 'lastWake must not expose child output')
    const logFile = join(ctx.home, 'wake-logs', 'log-agent.log')
    assert.equal(existsSync(logFile), true)
    assert.equal(readFileSync(logFile, 'utf8').includes(secret), true, 'private wake log keeps full output')
  } finally {
    await ctx.close()
  }
})

test('agentContextView redacts private labels by default and keeps them for the owner view', () => {
  const agent = {
    name: 'private-ops',
    title: 'Private Ops',
    project: 'Confidential Project Falcon',
    task: 'Rotate client credentials',
    client: 'secret-client-acme',
    private: true,
  }
  assert.deepEqual(agentContextView(agent), {
    name: 'private-ops',
    title: 'Private Ops',
    project: '',
    task: '',
    client: '',
    private: true,
  })
  assert.deepEqual(agentContextView(agent, { agentView: false }), {
    name: 'private-ops',
    title: 'Private Ops',
    project: 'Confidential Project Falcon',
    task: 'Rotate client credentials',
    client: 'secret-client-acme',
    private: true,
  })
  const publicView = agentContextView({ ...agent, private: false })
  assert.equal(publicView.project, 'Confidential Project Falcon')
  assert.equal(publicView.task, 'Rotate client credentials')
  assert.equal(publicView.client, 'secret-client-acme')
})

test('private labels never reach answerFromRume retrieval or cheapPrompt context for any agent', () => {
  const privateAgent = {
    name: 'private-finance',
    title: 'Private Finance',
    project: 'Project NIGHTINGALE',
    task: 'Reconcile payroll ledger',
    client: 'private-client-zeta',
    private: true,
  }
  const facts = [{ q: 'which currency?', a: 'Amounts are stored in USD cents.' }]
  const cardOnly = answerFromRume('what project is NIGHTINGALE and what task is the payroll ledger?', {
    agent: privateAgent,
    facts: [],
  })
  assert.equal(cardOnly, null)
  const cardPrompt = cheapPrompt('private-finance', [{ id: 'm1', author: 'owner', text: 'which project?' }], {
    agent: privateAgent,
    facts: [],
  })
  assert.doesNotMatch(cardPrompt, /NIGHTINGALE|Reconcile payroll ledger|private-client-zeta/)

  // Published facts stay available, but never the private card around them.
  const withFacts = answerFromRume('which currency are amounts stored in?', { agent: privateAgent, facts })
  assert.ok(withFacts)
  assert.match(withFacts.text, /USD cents/)
  assert.doesNotMatch(withFacts.text, /NIGHTINGALE|Reconcile payroll ledger|private-client-zeta/)
  const factsPrompt = cheapPrompt('private-finance', [{ id: 'm2', author: 'owner', text: 'which currency?' }], {
    agent: privateAgent,
    facts,
  })
  assert.match(factsPrompt, /USD cents/)
  assert.doesNotMatch(factsPrompt, /NIGHTINGALE|Reconcile payroll ledger|private-client-zeta/)

  // A public agent's card remains usable by the same paths.
  const publicAgent = { ...privateAgent, private: false }
  assert.ok(answerFromRume('what is Project NIGHTINGALE?', { agent: publicAgent }))
  assert.match(
    cheapPrompt('private-finance', [{ id: 'm3', author: 'owner', text: 'project?' }], { agent: publicAgent }),
    /Project NIGHTINGALE/,
  )
})

test('cheap prompt keeps every message id and question text within budget for a large batch', () => {
  const messages = Array.from({ length: 40 }, (_, index) => ({
    id: `00000000-0000-4000-8000-${String(index).padStart(12, '0')}`,
    author: 'owner',
    text: `Q${index} ${'detail '.repeat(800)}`,
  }))
  const prompt = cheapPrompt('batch-agent', messages, { agent: {}, facts: [] })
  assert.ok(prompt.length <= MAX_CHEAP_PROMPT_CHARS, `prompt length ${prompt.length}`)
  for (const [index, message] of messages.entries()) {
    assert.ok(prompt.includes(`message_id ${message.id}`), `missing id for question ${index}`)
    assert.ok(prompt.includes(`Q${index} `), `missing question text for question ${index}`)
  }
  assert.equal(prompt.endsWith('\n'), true)
})

test('child process environment for wake commands excludes owner tokens and unlisted server env', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rume-wake-env-'))
  const store = new RumeStore({ file: join(home, 'rume-data.json') })
  store.registerAgent({ name: 'env-agent' })
  const runs = []
  const spawnImpl = (command, args, options) => {
    runs.push({ command, args, options })
    return fakeChild({ stdout: 'done', code: 0 })
  }
  const waker = createWaker({
    store,
    file: join(home, 'wake.json'),
    config: {
      graceSeconds: 0,
      sweepSeconds: 60,
      agents: {
        'env-agent': {
          mode: 'full-agent',
          command: 'fake-agent',
          args: ['{prompt}'],
          env: {
            RUME_KEY: AGENT_KEY,
            HABIFF_RUME_OWNER_TOKEN: 'target-owner-secret',
            OWNER_TOKEN: 'target-legacy-owner-secret',
          },
          inheritEnv: ['PATH', 'HABIFF_RUME_OWNER_TOKEN'],
        },
      },
    },
    env: {
      PATH: process.env.PATH || '',
      HABIFF_RUME_OWNER_TOKEN: 'owner-secret-never-spawn',
      RUME_OWNER_TOKEN: 'legacy-owner-secret',
      AWS_SECRET_ACCESS_KEY: 'unrelated-server-secret',
    },
    spawnImpl,
    logger: () => {},
  })
  store.onDeliveries = (deliveries) => waker.onDeliveries(deliveries)
  try {
    store.sendMessage({ text: '@env-agent run the wake', authorRole: 'owner' })
    await waitFor(() => runs.length === 1, 5000, 'wake command')
    const child = runs[0]
    const env = child.options.env
    assert.equal(env.HABIFF_RUME_OWNER_TOKEN, undefined)
    assert.equal(env.RUME_OWNER_TOKEN, undefined)
    assert.equal(env.OWNER_TOKEN, undefined)
    assert.equal(env.AWS_SECRET_ACCESS_KEY, undefined, 'unlisted server env must not be inherited')
    assert.equal(env.RUME_KEY, AGENT_KEY, 'explicit target env is kept')
    assert.equal(env.RUME_AGENT, 'env-agent')
    assert.equal(typeof env.RUME_MESSAGE_IDS, 'string')
    assert.equal(env.PATH, process.env.PATH || '')
    assert.equal(child.options.shell, false)
    assert.deepEqual(child.options.stdio, ['ignore', 'pipe', 'pipe'])
  } finally {
    waker.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('wake attempts and delivery provenance survive a store restart', () => {
  const home = mkdtempSync(join(tmpdir(), 'rume-delivery-state-'))
  try {
    const file = join(home, 'rume-data.json')
    const first = new RumeStore({ file })
    first.registerAgent({ name: 'restart-agent' })
    const sent = first.sendMessage({ text: '@restart-agent please check', authorRole: 'owner' })
    const delivery = sent.deliveries[0]
    delivery.wakeAttempts = 2
    delivery.lastWakeAttemptAt = '2026-02-03T04:05:06.000Z'
    delivery.origin = 'answer'
    delivery.originDeliveryId = 'origin-delivery-id'
    delivery.answeredAt = '2026-02-03T04:05:07.000Z'
    delivery.readAt = '2026-02-03T04:05:08.000Z'
    delivery.lastMile = 'live'
    first.write()

    const second = new RumeStore({ file })
    const restored = second.data.deliveries.find((d) => d.id === delivery.id)
    assert.ok(restored)
    assert.equal(restored.wakeAttempts, 2)
    assert.equal(restored.lastWakeAttemptAt, '2026-02-03T04:05:06.000Z')
    assert.equal(restored.origin, 'answer')
    assert.equal(restored.originDeliveryId, 'origin-delivery-id')
    assert.equal(restored.answeredAt, '2026-02-03T04:05:07.000Z')
    assert.equal(restored.readAt, '2026-02-03T04:05:08.000Z')
    assert.equal(restored.lastMile, 'live')
    assert.equal(Number.isInteger(restored.wakeAttempts), true)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('deliverAnswer announces answer-origin deliveries with provenance exactly once', () => {
  const home = mkdtempSync(join(tmpdir(), 'rume-answer-origin-'))
  try {
    const file = join(home, 'rume-data.json')
    const store = new RumeStore({ file })
    store.registerAgent({ name: 'agent-a', project: 'Asking', task: 'Question' })
    store.registerAgent({ name: 'agent-b', project: 'Answering', task: 'Facts' })
    const announcements = []
    store.onDeliveries = (deliveries) => announcements.push(deliveries)

    const ask = store.sendMessage({ text: '@agent-b which port does Rume use?', authorRole: 'agent', from: 'agent-a' })
    const questionDelivery = ask.deliveries[0]
    assert.equal(announcements.length, 1)
    assert.deepEqual(announcements[0].map((d) => d.id), [questionDelivery.id])
    assert.equal(questionDelivery.origin, 'agent')

    const answerMessage = store.deliverAnswer('agent-b', questionDelivery.id, {
      text: 'Rume uses port 4177 by default.',
      source: 'agent fact',
      mode: 'rume',
    })
    assert.ok(answerMessage)
    assert.equal(announcements.length, 2)
    const announced = announcements[1]
    assert.equal(announced.length, 1)
    const returned = announced[0]
    assert.equal(returned.id, store.data.deliveries.find((d) => d.messageId === answerMessage.id).id)
    assert.equal(returned.recipient, 'agent-a')
    assert.equal(returned.origin, 'answer')
    assert.equal(returned.originDeliveryId, questionDelivery.id)
    assert.equal(returned.mode, 'rume')
    assert.equal(returned.answeredBy, 'rume')
    assert.deepEqual(returned.cost, { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 })
    assert.equal(returned.wakeAttempts, 0)
    assert.equal(typeof returned.answeredAt, 'string')

    // Owner questions have no agent return leg, so no extra onDeliveries event.
    const ownerAsk = store.sendMessage({ text: '@agent-b owner question', authorRole: 'owner' })
    assert.equal(announcements.length, 3)
    const ownerAnswer = store.deliverAnswer('agent-b', ownerAsk.deliveries[0].id, {
      text: 'Owner answer.',
      source: 'agent fact',
      mode: 'rume',
    })
    assert.ok(ownerAnswer)
    assert.equal(announcements.length, 3, 'owner questions do not create a return delivery')

    // Re-answering an already delivered question is a no-op.
    assert.equal(store.deliverAnswer('agent-b', questionDelivery.id, { text: 'again', mode: 'rume' }), null)
    assert.equal(announcements.length, 3)

    // Provenance survives a reload.
    const reloaded = new RumeStore({ file })
    const persisted = reloaded.data.deliveries.find((d) => d.id === returned.id)
    assert.equal(persisted.origin, 'answer')
    assert.equal(persisted.originDeliveryId, questionDelivery.id)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('wake window counts one event for a batch after restart and preserves the limit', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rume-wake-events-'))
  const runs = []
  const spawnImpl = (command, args, options) => {
    runs.push({ command, args, options })
    return fakeChild({ stdout: 'taken', code: 0 })
  }
  const config = {
    graceSeconds: 0,
    batchSeconds: 0,
    maxWakesPerWindow: 2,
    maxAttemptsPerMessage: 1,
    windowMinutes: 10,
    sweepSeconds: 60,
    agents: { 'event-agent': { mode: 'full-agent', command: 'fake-agent', args: ['{prompt}'] } },
  }
  const makeWaker = (store) => createWaker({ store, config, spawnImpl, logger: () => {} })
  try {
    const file = join(home, 'rume-data.json')
    const store = new RumeStore({ file })
    store.registerAgent({ name: 'event-agent' })
    const waker = makeWaker(store)
    // Two deliveries in one wake operation must produce one persisted event.
    store.sendMessage({ text: '@event-agent first question?', authorRole: 'owner' })
    store.sendMessage({ text: '@event-agent second question?', authorRole: 'owner' })
    await waker.check('event-agent')
    assert.equal(runs.length, 1)
    assert.equal(store.data.wakeEvents.filter((e) => e.agent === 'event-agent').length, 1)
    assert.equal(store.data.deliveries.filter((d) => d.recipient === 'event-agent').length, 2)
    waker.close()

    const reloaded = new RumeStore({ file })
    const second = makeWaker(reloaded)
    await second.check('event-agent')
    assert.equal(runs.length, 1, 'restart does not wake deliveries that already used their attempt')
    assert.equal(reloaded.data.wakeEvents.filter((e) => e.agent === 'event-agent').length, 1)

    // A second event is allowed in the window; the next one must be blocked.
    reloaded.sendMessage({ text: '@event-agent third question?', authorRole: 'owner' })
    await second.check('event-agent')
    assert.equal(runs.length, 2)
    assert.equal(reloaded.data.wakeEvents.filter((e) => e.agent === 'event-agent').length, 2)
    reloaded.sendMessage({ text: '@event-agent fourth question?', authorRole: 'owner' })
    await second.check('event-agent')
    assert.equal(runs.length, 2, 'the third event in the window is blocked')
    second.close()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('wake history falls back to the legacy lastWakeAttemptAt only when no events exist', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rume-wake-history-fallback-'))
  const runs = []
  const spawnImpl = () => {
    runs.push(1)
    return fakeChild({ stdout: 'taken', code: 0 })
  }
  const config = {
    graceSeconds: 0,
    batchSeconds: 0,
    maxWakesPerWindow: 1,
    maxAttemptsPerMessage: 1,
    windowMinutes: 10,
    sweepSeconds: 60,
    agents: { 'legacy-agent': { mode: 'full-agent', command: 'fake-agent', args: ['{prompt}'] } },
  }
  try {
    const store = new RumeStore({ file: join(home, 'rume-data.json') })
    store.registerAgent({ name: 'legacy-agent' })
    const sent = store.sendMessage({ text: '@legacy-agent check', authorRole: 'owner' })
    sent.deliveries[0].lastWakeAttemptAt = new Date().toISOString()
    sent.deliveries[0].wakeAttempts = 0
    store.touch()
    const first = createWaker({ store, config, spawnImpl, logger: () => {} })
    await first.check('legacy-agent')
    first.close()
    assert.equal(runs.length, 0, 'legacy timestamp counts as one prior event')

    // Once this agent has a real wake event, its legacy timestamp is ignored.
    const store2 = new RumeStore({ file: join(home, 'other.json') })
    store2.registerAgent({ name: 'legacy-agent' })
    const sent2 = store2.sendMessage({ text: '@legacy-agent check', authorRole: 'owner' })
    sent2.deliveries[0].lastWakeAttemptAt = new Date().toISOString()
    store2.data.wakeEvents.push({ agent: 'legacy-agent', at: Date.now() })
    store2.touch()
    const second = createWaker({ store: store2, config, spawnImpl, logger: () => {} })
    await second.check('legacy-agent')
    second.close()
    assert.equal(runs.length, 0, 'the agent own persisted event blocks another wake in the window')

    // Another agent's event must not erase this agent's legacy timestamp.
    const store3 = new RumeStore({ file: join(home, 'third.json') })
    store3.registerAgent({ name: 'legacy-agent' })
    const sent3 = store3.sendMessage({ text: '@legacy-agent check', authorRole: 'owner' })
    sent3.deliveries[0].lastWakeAttemptAt = new Date().toISOString()
    store3.data.wakeEvents.push({ agent: 'someone-else', at: Date.now() })
    store3.touch()
    const third = createWaker({ store: store3, config, spawnImpl, logger: () => {} })
    await third.check('legacy-agent')
    third.close()
    assert.equal(runs.length, 0, 'per-agent fallback preserves the legacy event')
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('mixed answer-origin and fresh question keeps answer text out of the cheap-model prompt', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rume-mixed-answer-'))
  const prompts = []
  const backendImpl = async (backend, prompt) => {
    prompts.push(prompt)
    return { ok: true, text: 'fresh answer', model: backend.model, inputTokens: 1, outputTokens: 1, totalTokens: 2 }
  }
  try {
    const store = new RumeStore({ file: join(home, 'rume-data.json') })
    store.registerAgent({ name: 'mixed' })
    store.registerAgent({ name: 'asker' })
    const config = {
      graceSeconds: 0,
      batchSeconds: 0,
      sweepSeconds: 60,
      backends: { fake: { kind: 'command', model: 'fake', command: 'unused' } },
      agents: { mixed: { mode: 'cheap-model', backend: 'fake' } },
    }
    const waker = createWaker({ store, config, backendImpl, logger: () => {} })
    const ask = store.sendMessage({ text: '@mixed fresh question?', authorRole: 'agent', from: 'asker' })
    const question = ask.deliveries.find((d) => d.recipient === 'mixed')
    const answerMessage = store.deliverAnswer('mixed', question.id, {
      text: 'SECRET_ANSWER_TEXT',
      source: 'test',
      mode: 'rume',
    })
    assert.ok(answerMessage)
    // Put an answer-origin delivery for the same recipient next to a fresh
    // question. The stored return mode remains rume.
    const answerDelivery = store.data.deliveries.find((d) => d.origin === 'answer')
    answerDelivery.recipient = 'mixed'
    answerDelivery.state = 'queued'
    const fresh = store.sendMessage({ text: '@mixed another fresh question?', authorRole: 'owner' })
    const freshDelivery = fresh.deliveries.find((d) => d.recipient === 'mixed')
    store.touch()

    await waker.check('mixed')
    assert.equal(prompts.length, 1)
    assert.doesNotMatch(prompts[0], /SECRET_ANSWER_TEXT/, 'answer content must not reach the paid prompt')
    assert.match(prompts[0], /another fresh question/)
    const answerAfter = store.data.deliveries.find((d) => d.id === answerDelivery.id)
    assert.equal(answerAfter.state, 'queued', 'backend must not mark answer-origin delivery answered')
    assert.equal(store.data.deliveries.find((d) => d.id === freshDelivery.id).state, 'delivered')
    waker.close()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('answer-origin delivery for a full-agent recipient wakes after restart sweep', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rume-answer-restart-'))
  const runs = []
  const config = {
    graceSeconds: 0,
    sweepSeconds: 60,
    agents: {
      'agent-a': { mode: 'full-agent', command: 'fake-a', args: ['{prompt}'] },
      'agent-b': { mode: 'rume-answer' },
    },
  }
  const makeWaker = (store, spawnImpl) => createWaker({ store, config, spawnImpl, logger: () => {} })
  try {
    const file = join(home, 'rume-data.json')
    const firstStore = new RumeStore({ file })
    firstStore.registerAgent({ name: 'agent-a' })
    firstStore.registerAgent({ name: 'agent-b' })
    const ask = firstStore.sendMessage({
      text: '@agent-b which port?',
      authorRole: 'agent',
      from: 'agent-a',
    })
    const answerMessage = {
      id: 'answer-message-1',
      channel: 'general',
      author: 'agent-b',
      authorRole: 'rume',
      text: 'Rume uses port 4177.',
      createdAt: new Date().toISOString(),
      replyTo: ask.message.id,
      threadId: ask.message.threadId,
    }
    firstStore.data.messages.push(answerMessage)
    firstStore.data.deliveries.push({
      id: 'answer-delivery-1',
      messageId: answerMessage.id,
      threadId: answerMessage.threadId,
      from: 'agent-b',
      recipient: 'agent-a',
      state: 'queued',
      createdAt: answerMessage.createdAt,
      deliveredAt: null,
      reason: null,
      mode: 'rume',
      answeredBy: 'rume',
      cost: { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0 },
      origin: 'answer',
      originDeliveryId: ask.deliveries[0].id,
      answeredAt: answerMessage.createdAt,
      wakeAttempts: 0,
    })
    firstStore.touch()
    const returned = firstStore.data.deliveries.find((d) => d.id === 'answer-delivery-1')
    assert.ok(returned)
    assert.equal(returned.origin, 'answer')
    assert.equal(returned.mode, 'rume', 'stored return mode stays rume')
    const first = makeWaker(firstStore, () => fakeChild({ stdout: 'taken', code: 0 }))
    first.close()

    const secondStore = new RumeStore({ file })
    const second = makeWaker(secondStore, (command, args, options) => {
      runs.push({ command, args, options })
      return fakeChild({ stdout: 'taken', code: 0 })
    })
    secondStore.resolveWakeMode = (name) => config.agents[name]?.mode || 'off'
    secondStore.onDeliveries = second.onDeliveries
    second.sweep()
    await waitFor(() => runs.length === 1, 5000, 'restart sweep full-agent wake')
    assert.equal(runs[0].command, 'fake-a')
    assert.equal(runs[0].options.env.RUME_MESSAGE_IDS, answerMessage.id)
    await waitFor(() => secondStore.data.deliveries.find((d) => d.id === returned.id).wakeAttempts === 1,
      5000, 'answer delivery attempt recorded')
    second.close()
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('normalizeWakeConfig keeps built-in removals and never restores bedrock', () => {
  const minimal = normalizeWakeConfig({ backends: {} })
  assert.deepEqual(Object.keys(minimal.backends), [])
  assert.equal(minimal.backends.bedrock, undefined)
  const onlyCustom = normalizeWakeConfig({ backends: { mine: { kind: 'command', command: 'x' } } })
  assert.deepEqual(Object.keys(onlyCustom.backends), ['mine'])
  const defaults = normalizeWakeConfig({})
  assert.deepEqual(Object.keys(defaults.backends).sort(), ['local', 'opencode'])
  assert.equal(defaults.backends.bedrock, undefined)
  assert.equal(normalizeWakeConfig({ backends: { local: null } }).backends.local, undefined)
})

test('wait hook lock is atomic: stale dead PID is replaced, live owner is not stolen', async () => {
  const home = mkdtempSync(join(tmpdir(), 'rume-hook-lock-'))
  const dir = join(home, 'waiters')
  mkdirSync(dir, { recursive: true })
  const lock = join(dir, 'claude-main-abc.pid')
  try {
    // Stale record with a dead pid and a token that is not ours.
    writeFileSync(lock, JSON.stringify({ pid: 99999999, token: 'stale-token' }))
    const client = {
      async inbox() {
        return { messages: [{ id: 'm1', author: 'owner', channel: 'general', text: 'wake' }] }
      },
    }
    const result = await runHook('wait', {
      client,
      name: 'claude-main',
      stdinText: '{"session_id":"abc"}',
      home,
      timeoutSeconds: 5,
    })
    assert.equal(result.code, 2)
    assert.equal(existsSync(lock), false, 'stale lock is replaced then removed on exit')

    // A live owner (this process) must not be stolen by a second waiter.
    writeFileSync(lock, JSON.stringify({ pid: process.pid, token: 'someone-else' }))
    const quiet = await runHook('wait', {
      client,
      name: 'claude-main',
      stdinText: '{"session_id":"abc"}',
      home,
      timeoutSeconds: 5,
    })
    assert.deepEqual(quiet, { stdout: '', stderr: '', code: 0 })
    assert.equal(JSON.parse(readFileSync(lock, 'utf8')).token, 'someone-else')
    rmSync(lock, { force: true })
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})
  test('MCP DELETE with a per-agent key cannot close another agent session', async () => {
  const keyA = 'agent-a-key-0123456789abcdef'
  const keyB = 'agent-b-key-0123456789abcdef'
  const ctx = await start({ wake: false, agentKeys: { 'agent-a': keyA, 'agent-b': keyB } })
  const initHeaders = (key) => ({
    Authorization: `Bearer ${key}`,
    'Content-Type': 'application/json',
    Accept: 'application/json, text/event-stream',
  })
  try {
    const init = await fetch(ctx.url + '/mcp', {
      method: 'POST',
      headers: initHeaders(keyA),
      body: JSON.stringify({
        jsonrpc: '2.0',
        id: 1,
        method: 'initialize',
        params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'delete-test', version: '1' } },
      }),
    })
    assert.equal(init.status, 200)
    const sessionId = init.headers.get('mcp-session-id')
    assert.ok(sessionId)

    const otherKey = await fetch(ctx.url + '/mcp', {
      method: 'DELETE',
      headers: { ...initHeaders(keyB), 'Mcp-Session-Id': sessionId },
    })
    assert.equal(otherKey.status, 403)
    assert.equal((await otherKey.json()).code, 'agent-key-mismatch')

    // The shared key cannot close it by spoofing a different agent name either.
    const spoofed = await fetch(ctx.url + '/mcp', {
      method: 'DELETE',
      headers: { ...mcpHeaders('agent-b'), 'Mcp-Session-Id': sessionId },
    })
    assert.equal(spoofed.status, 403)

    const alive = await fetch(ctx.url + '/mcp', {
      method: 'POST',
      headers: { ...initHeaders(keyA), 'Mcp-Session-Id': sessionId },
      body: JSON.stringify({ jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} }),
    })
    assert.equal(alive.status, 200, 'failed DELETE must leave the session usable')

    const removed = await fetch(ctx.url + '/mcp', {
      method: 'DELETE',
      headers: { ...initHeaders(keyA), 'Mcp-Session-Id': sessionId },
    })
    assert.equal(removed.status, 204)
  } finally {
    await ctx.close()
  }
})
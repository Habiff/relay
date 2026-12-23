// Zero-cost delivery ladder tests: live -> rume -> cheap-model -> full-agent.
// Run: node --test packages/rume/test/delivery.test.mjs
import assert from 'node:assert/strict'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { startRumeServer } from '../src/server.mjs'
import { RumeClient } from '../src/client.mjs'
import { answerFromRume, cheapPrompt, normalizeWakeConfig, wakeModeFor } from '../src/delivery.mjs'
import { extractOpenCodeText, openCodeIsolation, parseOpenAiUsage, parseTokenUsage } from '../src/backends.mjs'
import { parseBatchedAnswers } from '../src/wake.mjs'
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

async function start(options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'rume-delivery-'))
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
      rmSync(home, { recursive: true, force: true })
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
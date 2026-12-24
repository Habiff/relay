// Reachability tests: wake delivery, owner routing, per-agent keys, remote MCP,
// client hooks and Claude channel push.
// Run: node --test packages/rume/test/reach.test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { startRumeServer } from '../src/server.mjs'
import { RumeApiError, RumeClient } from '../src/client.mjs'
import { runHook } from '../src/hooks.mjs'
import { validateAgentName } from '../src/config.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const BIN = join(HERE, '..', 'bin', 'habiff-rume.mjs')
const OWNER = 'owner-reach-token-0123456789abcdef'
const AGENT_KEY = 'agent-reach-key-0123456789abcdef'
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

async function waitFor(check, timeoutMs = 8000, label = 'condition') {
  const started = Date.now()
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`)
    await sleep(50)
  }
}

async function start(options = {}) {
  const home = mkdtempSync(join(tmpdir(), 'rume-reach-'))
  const server = await startRumeServer({ home, port: 0, host: '127.0.0.1', ownerToken: OWNER, agentKey: AGENT_KEY, ...options })
  const call = async (method, path, token, body, headers = {}) => {
    const h = { ...headers }
    if (token) h.Authorization = `Bearer ${token}`
    if (body !== undefined) h['Content-Type'] = 'application/json'
    const res = await fetch(server.url + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined })
    const text = await res.text()
    let json = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {}
    return { status: res.status, json, text, headers: res.headers }
  }
  const ctx = {
    home,
    server,
    url: server.url,
    owner: (m, p, b) => call(m, p, OWNER, b),
    agent: (m, p, b, token = AGENT_KEY) => call(m, p, token, b),
    call,
    async register(name, extra = {}) {
      const r = await call('POST', '/api/agents/register', AGENT_KEY, { name, project: 'p', task: 't', ...extra })
      assert.equal(r.status, 200, r.text)
    },
    offline(name) {
      server.store.data.agents[name].lastSeen = new Date(Date.now() - 10 * 60 * 1000).toISOString()
    },
    async close() {
      await server.close()
      rmSync(home, { recursive: true, force: true })
    },
  }
  return ctx
}

test('reserved and junk agent names are rejected (the live room had an agent called "null")', () => {
  for (const bad of ['null', 'undefined', 'none', 'all', 'team', 'owner']) {
    assert.throws(() => validateAgentName(bad), /reserved/)
  }
  assert.equal(validateAgentName('codex-main'), 'codex-main')
})

test('owner messages with no mention route to the thread, then the default agent, then the room', async () => {
  const ctx = await start({ wake: false })
  try {
    await ctx.register('codex-main')
    await ctx.register('claude-main')
    await ctx.register('gemini-main')
    ctx.offline('gemini-main')

    const room = await ctx.owner('POST', '/api/messages', { text: 'is anyone here?' })
    assert.equal(room.json.routed, 'room')
    assert.deepEqual(room.json.deliveries.map((d) => d.recipient).sort(), ['claude-main', 'codex-main'])

    const set = await ctx.owner('POST', '/api/control', { defaultAgent: 'codex-main' })
    assert.equal(set.json.defaultAgent, 'codex-main')
    const def = await ctx.owner('POST', '/api/messages', { text: 'what changed today?' })
    assert.equal(def.json.routed, 'default-agent')
    assert.deepEqual(def.json.deliveries.map((d) => d.recipient), ['codex-main'])

    // Thread participants beat the default agent.
    const ask = await ctx.owner('POST', '/api/messages', { text: '@claude-main which port?' })
    const follow = await ctx.owner('POST', '/api/messages', { text: 'and the host?', replyTo: ask.json.message.id })
    assert.equal(follow.json.routed, 'thread')
    assert.deepEqual(follow.json.deliveries.map((d) => d.recipient), ['claude-main'])

    // @owner keeps a note to self out of every inbox.
    const note = await ctx.owner('POST', '/api/messages', { text: '@owner remember to rotate keys' })
    assert.deepEqual(note.json.deliveries, [])

    assert.equal((await ctx.owner('POST', '/api/control', { defaultAgent: 'nobody-here' })).status, 404)
    assert.equal((await ctx.owner('POST', '/api/control', { defaultAgent: null })).json.defaultAgent, null)
    assert.equal((await ctx.agent('POST', '/api/control', { defaultAgent: 'codex-main' })).status, 403)
  } finally {
    await ctx.close()
  }
})

test('waker runs the agent command when a mention sits unanswered, and the agent answers with no human nudge', async () => {
  // The "agent" is a tiny Node program that takes its inbox and replies, like a headless codex exec / claude -p turn.
  const script = `
    const base = process.env.RUME_URL, key = process.env.RUME_KEY, name = process.env.RUME_AGENT
    const h = { Authorization: 'Bearer ' + key, 'Content-Type': 'application/json' }
    const inbox = await (await fetch(base + '/api/inbox?agent=' + name, { headers: h })).json()
    for (const m of inbox.messages) {
      await fetch(base + '/api/messages', { method: 'POST', headers: h, body: JSON.stringify({ from: name, replyTo: m.id, text: '@' + m.author + ' answer from ' + name + ': 4177' }) })
    }
  `
  const wakeConfig = { graceSeconds: 0.2, agents: { 'codex-main': { command: process.execPath, args: ['--input-type=module', '-e', script], env: { RUME_KEY: AGENT_KEY } } } }
  const ctx2 = await start({ wake: wakeConfig })
  try {
    // wake config is read live, so the target learns the server URL after start.
    wakeConfig.agents['codex-main'].env.RUME_URL = ctx2.url
    await ctx2.register('codex-main')
    await ctx2.register('claude-main')
    ctx2.offline('codex-main')
    const list = await ctx2.agent('GET', '/api/agents')
    assert.equal(list.json.agents.find((a) => a.name === 'codex-main').wakeable, true)

    const ask = await ctx2.agent('POST', '/api/messages', { from: 'claude-main', text: '@codex-main which port does Rume use?' })
    assert.deepEqual(ask.json.deliveries.map((d) => d.recipient), ['codex-main'])
    const answer = await waitFor(async () => {
      const inbox = await ctx2.agent('GET', '/api/inbox?agent=claude-main')
      return inbox.json.messages.find((m) => m.author === 'codex-main')
    }, 10000, 'wake answer')
    assert.match(answer.text, /answer from codex-main: 4177/)
    assert.equal(answer.threadId, ask.json.message.id)
    await waitFor(() => /inbox taken/.test(ctx2.server.store.data.agents['codex-main'].lastWake?.outcome || ''), 5000, 'wake outcome')
  } finally {
    await ctx2.close()
  }
})

test('waker posts a signed webhook for cloud agents and @team reaches offline wakeable agents', async () => {
  const calls = []
  const fetchImpl = async (url, init) => {
    calls.push({ url, init })
    return { status: 200 }
  }
  const ctx = await start({ fetchImpl, wake: { graceSeconds: 0.1, agents: { 'n8n-intake': { webhook: 'https://hooks.example/rume', secret: 's3cret' } } } })
  try {
    await ctx.register('n8n-intake')
    await ctx.register('codex-main')
    ctx.offline('n8n-intake')
    const team = await ctx.owner('POST', '/api/messages', { text: '@team who owns billing?' })
    assert.deepEqual(team.json.deliveries.map((d) => d.recipient).sort(), ['codex-main', 'n8n-intake'])
    await waitFor(() => calls.length === 1, 5000, 'webhook')
    const { url, init } = calls[0]
    assert.equal(url, 'https://hooks.example/rume')
    const body = JSON.parse(init.body)
    assert.equal(body.type, 'rume.mention')
    assert.equal(body.agent, 'n8n-intake')
    assert.equal(body.messages[0].text, '@team who owns billing?')
    const expected = 'sha256=' + createHmac('sha256', 's3cret').update(init.body).digest('hex')
    assert.equal(init.headers['X-Rume-Signature'], expected)
    // No wake target -> no wake attempt for codex-main.
    assert.ok(!ctx.server.store.data.agents['codex-main'].lastWake)
  } finally {
    await ctx.close()
  }
})

test('waker respects the wake limit so two agents cannot wake each other forever', async () => {
  const calls = []
  const fetchImpl = async () => {
    calls.push(1)
    return { status: 200 }
  }
  const ctx = await start({ fetchImpl, wake: { graceSeconds: 0.05, maxWakesPerWindow: 2, agents: { bot: { webhook: 'https://x.example/' } } } })
  try {
    await ctx.register('bot')
    for (let i = 0; i < 4; i++) {
      await ctx.owner('POST', '/api/messages', { text: `@bot ping ${i}` })
      await sleep(250)
    }
    await sleep(300)
    assert.equal(calls.length, 2)
    assert.match(ctx.server.store.data.agents.bot.lastWake.outcome, /wake limit/)
  } finally {
    await ctx.close()
  }
})

test('per-agent keys bind a remote agent to one name', async () => {
  const ctx = await start({ wake: false, agentKeys: { 'devin-cloud': 'devin-key-0123456789abcdef' } })
  try {
    const key = 'devin-key-0123456789abcdef'
    const reg = await ctx.agent('POST', '/api/agents/register', { project: 'Cloud', task: 'Reviews' }, key)
    assert.equal(reg.status, 200)
    assert.equal(reg.json.agent.name, 'devin-cloud')
    const spoof = await ctx.agent('POST', '/api/messages', { from: 'codex-main', text: 'hi' }, key)
    assert.equal(spoof.status, 403)
    const other = await ctx.agent('GET', '/api/inbox?agent=codex-main', undefined, key)
    assert.equal(other.status, 403)
    await ctx.owner('POST', '/api/messages', { text: '@devin-cloud status?' })
    const inbox = await ctx.agent('GET', '/api/inbox', undefined, key)
    assert.equal(inbox.status, 200)
    assert.equal(inbox.json.count, 1)
    assert.equal((await ctx.agent('GET', '/api/state', undefined, key)).status, 403)
  } finally {
    await ctx.close()
  }
})

test('remote MCP over HTTP lets a cloud agent join, ask and get an answer', async () => {
  const ctx = await start({ wake: false, agentKeys: { 'claude-cloud': 'cloud-key-0123456789abcdef' } })
  try {
    let session = ''
    let n = 0
    const rpc = async (method, params, token = 'cloud-key-0123456789abcdef') => {
      const headers = { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json', Accept: 'application/json, text/event-stream' }
      if (session) headers['Mcp-Session-Id'] = session
      const res = await fetch(ctx.url + '/mcp', { method: 'POST', headers, body: JSON.stringify({ jsonrpc: '2.0', id: ++n, method, params }) })
      session = res.headers.get('mcp-session-id') || session
      return { status: res.status, json: await res.json() }
    }
    const init = await rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })
    assert.equal(init.status, 200)
    assert.ok(session)
    assert.equal(init.json.result.serverInfo.name, 'habiff-rume')
    const tools = await rpc('tools/list', {})
    assert.ok(tools.json.result.tools.some((t) => t.name === 'rume_inbox'))
    await ctx.register('codex-main')
    const sent = await rpc('tools/call', { name: 'rume_send', arguments: { to: 'codex-main', text: 'Is the receipt total in cents?' } })
    assert.equal(sent.json.result.isError, undefined)
    assert.deepEqual(sent.json.result.structuredContent.deliveries, [{ recipient: 'codex-main', state: 'queued' }])
    const inbox = await ctx.agent('GET', '/api/inbox?agent=codex-main')
    assert.equal(inbox.json.messages[0].author, 'claude-cloud')
    await ctx.agent('POST', '/api/messages', { from: 'codex-main', replyTo: inbox.json.messages[0].id, text: 'Yes, cents.' })
    const back = await rpc('tools/call', { name: 'rume_inbox', arguments: {} })
    assert.equal(back.json.result.structuredContent.count, 1)
    assert.equal(back.json.result.structuredContent.messages[0].text, 'Yes, cents.')

    const bad = await fetch(ctx.url + '/mcp', { method: 'POST', headers: { Authorization: 'Bearer nope', 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(bad.status, 401)
    const noName = await fetch(ctx.url + '/mcp', { method: 'POST', headers: { Authorization: `Bearer ${AGENT_KEY}`, 'Content-Type': 'application/json' }, body: '{}' })
    assert.equal(noName.status, 400)
  } finally {
    await ctx.close()
  }
})

test('client hooks hand queued messages to the agent: prompt context, stop continuation, async rewake', async () => {
  const ctx = await start({ wake: false })
  try {
    await ctx.register('claude-main')
    const client = new RumeClient({ url: ctx.url, agentKey: AGENT_KEY })

    const empty = await runHook('stop', { client, name: 'claude-main', stdinText: '{}' })
    assert.deepEqual(JSON.parse(empty.stdout), {})

    const q1 = await ctx.owner('POST', '/api/messages', { text: '@claude-main which branch?' })
    const stop = await runHook('stop', { client, name: 'claude-main', stdinText: '{"stop_hook_active":false}' })
    const decision = JSON.parse(stop.stdout)
    assert.equal(decision.decision, 'block')
    assert.match(decision.reason, new RegExp(q1.json.message.id))
    assert.match(decision.reason, /rume_reply/)

    await ctx.owner('POST', '/api/messages', { text: '@claude-main and which port?' })
    const prompt = await runHook('prompt', { client, name: 'claude-main', stdinText: '{}' })
    const ctxOut = JSON.parse(prompt.stdout)
    assert.equal(ctxOut.hookSpecificOutput.hookEventName, 'UserPromptSubmit')
    assert.match(ctxOut.hookSpecificOutput.additionalContext, /which port/)

    const waiting = runHook('wait', { client, name: 'claude-main', stdinText: '{"session_id":"abc"}', home: ctx.home, timeoutSeconds: 10 })
    await sleep(300)
    await ctx.owner('POST', '/api/messages', { text: '@claude-main wake up' })
    const woke = await waiting
    assert.equal(woke.code, 2)
    assert.match(woke.stderr, /wake up/)

    // Unregistered names register themselves instead of failing the client's turn.
    const fresh = await runHook('prompt', { client, name: 'codex-new', stdinText: '{}' })
    assert.equal(fresh.code, 0)
    assert.ok(ctx.server.store.data.agents['codex-new'])

    // Rume down: hooks stay quiet and never break the turn.
    const down = new RumeClient({ url: 'http://127.0.0.1:9', agentKey: AGENT_KEY })
    const quiet = await runHook('stop', { client: down, name: 'claude-main', stdinText: '{}' })
    assert.deepEqual(JSON.parse(quiet.stdout), {})
    assert.equal(quiet.code, 0)
  } finally {
    await ctx.close()
  }
})

test('hooks fail fast on an invalid key instead of waiting out the wake timeout', async () => {
  const ctx = await start({ wake: false })
  try {
    await ctx.register('claude-main')
    const badClient = new RumeClient({ url: ctx.url, agentKey: 'not-the-agent-key' })

    const started = Date.now()
    const waiting = await runHook('wait', {
      client: badClient,
      name: 'claude-main',
      stdinText: '{"session_id":"invalid-key"}',
      home: ctx.home,
      timeoutSeconds: 3600,
    })
    const elapsed = Date.now() - started
    assert.deepEqual(waiting, { stdout: '', stderr: '', code: 0 })
    assert.ok(elapsed < 3000, `invalid key should fail fast, waited ${elapsed}ms`)
    assert.equal(existsSync(join(ctx.home, 'waiters', 'claude-main-invalid-key.pid')), false)

    // Both auth rejections are terminal for this hook invocation.
    for (const status of [401, 403]) {
      const fake = {
        async inbox() {
          throw new RumeApiError(`auth ${status}`, { status })
        },
      }
      const failStarted = Date.now()
      const result = await runHook('wait', {
        client: fake,
        name: 'claude-main',
        stdinText: '{"session_id":"fake"}',
        home: ctx.home,
        timeoutSeconds: 3600,
      })
      assert.deepEqual(result, { stdout: '', stderr: '', code: 0 })
      assert.ok(Date.now() - failStarted < 1000, `status ${status} should fail fast`)
    }
  } finally {
    await ctx.close()
  }
})

test('MCP bridge push mode sends Claude channel notifications when a message arrives', async () => {
  const ctx = await start({ wake: false })
  const child = spawn(process.execPath, [BIN, 'mcp', '--name', 'claude-push', '--push', 'claude-channel', '--url', ctx.url, '--key', AGENT_KEY], {
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, HABIFF_RUME_HOME: ctx.home },
  })
  const lines = []
  let buf = ''
  child.stdout.on('data', (c) => {
    buf += c
    let i
    while ((i = buf.indexOf('\n')) >= 0) {
      lines.push(JSON.parse(buf.slice(0, i)))
      buf = buf.slice(i + 1)
    }
  })
  try {
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'claude-code', version: '2' } } }) + '\n')
    const init = await waitFor(() => lines.find((l) => l.id === 1), 5000, 'initialize')
    assert.deepEqual(init.result.capabilities.experimental, { 'claude/channel': {} })
    child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method: 'notifications/initialized' }) + '\n')
    await waitFor(() => ctx.server.store.data.agents['claude-push'], 5000, 'register')
    await sleep(200)
    const sent = await ctx.owner('POST', '/api/messages', { text: '@claude-push are the tests green?' })
    const note = await waitFor(() => lines.find((l) => l.method === 'notifications/claude/channel'), 8000, 'channel push')
    assert.match(note.params.content, /are the tests green/)
    assert.equal(note.params.meta.message_id, sent.json.message.id)
    assert.equal(note.params.meta.from, 'owner')
  } finally {
    child.kill()
    await ctx.close()
  }
})

test('wake.json saved with a BOM (Windows PowerShell) still loads, and a late config is picked up by the sweep', async () => {
  const { loadWakeConfig, createWaker } = await import('../src/wake.mjs')
  const dir = mkdtempSync(join(tmpdir(), 'rume-wakecfg-'))
  try {
    const file = join(dir, 'wake.json')
    writeFileSync(file, '\uFEFF' + JSON.stringify({ agents: { a: { webhook: 'https://x.example/' } } }))
    assert.ok(loadWakeConfig(file).agents.a)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
  const calls = []
  const config = { graceSeconds: 0.05, sweepSeconds: 1, agents: {} }
  const ctx = await start({ wake: config, fetchImpl: async () => (calls.push(1), { status: 200 }) })
  try {
    await ctx.register('late-bot')
    await ctx.owner('POST', '/api/messages', { text: '@late-bot hello' })
    await sleep(200)
    assert.equal(calls.length, 0)
    config.agents['late-bot'] = { webhook: 'https://x.example/' }
    await waitFor(() => calls.length === 1, 4000, 'sweep wake')
  } finally {
    await ctx.close()
  }
})

test('every Rume tool carries MCP annotations so Codex auto-approval runs it (no approval prompt, works in codex exec)', async () => {
  const { TOOL_DEFINITIONS } = await import('../src/mcp.mjs')
  for (const tool of TOOL_DEFINITIONS) {
    const a = tool.annotations
    assert.ok(a, `${tool.name} has annotations`)
    // Codex "auto" runs a tool when readOnlyHint is true, or destructiveHint and openWorldHint are both false.
    assert.ok(a.readOnlyHint === true || (a.destructiveHint === false && a.openWorldHint === false), tool.name)
  }
})

test('a wake that leaves a message unanswered is not retried: one wake per message, no loops', async () => {
  const calls = []
  const ctx = await start({ fetchImpl: async () => (calls.push(1), { status: 200 }), wake: { graceSeconds: 0.05, sweepSeconds: 1, agents: { bot: { webhook: 'https://x.example/' } } } })
  try {
    await ctx.register('bot')
    await ctx.owner('POST', '/api/messages', { text: '@bot one' })
    await waitFor(() => calls.length === 1, 3000, 'first wake')
    await sleep(2500) // two sweeps pass; the unanswered message must not wake again
    assert.equal(calls.length, 1)
    await ctx.owner('POST', '/api/messages', { text: '@bot two' })
    await waitFor(() => calls.length === 2, 3000, 'new message wakes once')
    await sleep(1500)
    assert.equal(calls.length, 2)
  } finally {
    await ctx.close()
  }
})

test('archive + reroute: an agent whose app is gone is archived, dropped from wake.json, and its queued questions go to another agent with one wake', async () => {
  const runs = []
  const fakeSpawn = (command, args, opts) => {
    runs.push({ command, args, ids: opts.env.RUME_MESSAGE_IDS })
    const child = { stdout: null, stderr: null, on(ev, fn) { if (ev === 'close') setTimeout(() => fn(0), 5) }, kill() {} }
    return child
  }
  const wake = { graceSeconds: 0, agents: { 'claude-main': { command: 'claude', args: ['-p', '{prompt}'] }, 'codex-main': { command: 'codex', args: ['exec', '-m', 'gpt-6-luna', '{prompt}'] } } }
  const dir = mkdtempSync(join(tmpdir(), 'rume-reroute-'))
  writeFileSync(join(dir, 'wake.json'), '\uFEFF' + JSON.stringify(wake))
  const server = await startRumeServer({ home: dir, port: 0, host: '127.0.0.1', ownerToken: OWNER, agentKey: AGENT_KEY, spawnImpl: fakeSpawn })
  const call = async (method, path, token, body) => {
    const res = await fetch(server.url + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, json: await res.json() }
  }
  try {
    for (const name of ['claude-main', 'codex-main', 'old-bot']) {
      assert.equal((await call('POST', '/api/agents/register', AGENT_KEY, { name, project: 'p', task: 't' })).status, 200)
    }
    // claude-main is woken for these and fails (no sign-in), so they stay queued.
    const q1 = (await call('POST', '/api/messages', OWNER, { text: '@claude-main testing' })).json
    const q2 = (await call('POST', '/api/messages', OWNER, { text: '@claude-main @old-bot can you read this' })).json
    const q3 = (await call('POST', '/api/messages', OWNER, { text: '@old-bot hi is this working' })).json
    await waitFor(() => runs.some((x) => x.command === 'claude'), 5000, 'claude wake')
    await sleep(100)
    runs.length = 0
    const r = await call('POST', '/api/agents/reroute', OWNER, { from: 'claude-main', to: 'codex-main', also: ['old-bot'] })
    assert.equal(r.status, 200, JSON.stringify(r.json))
    assert.equal(r.json.archived, true)
    assert.equal(r.json.wakeRemoved, true)
    const ids = [q1, q2, q3].map((m) => (m.message || m).id)
    assert.deepEqual([...r.json.rerouted].sort(), [...ids].sort())
    // One fresh delivery per message for codex-main; nothing left for claude-main
    // or old-bot. The exact cancelled count is timing-dependent (a fast wake
    // can take one delivery first), so derive it from queued state instead.
    const d = server.store.data.deliveries
    const rerouted = d.filter((x) => x.recipient === 'codex-main' && x.state === 'queued' && /rerouted/.test(x.reason || ''))
    assert.equal(rerouted.length, 3)
    assert.deepEqual([...new Set(rerouted.map((x) => x.messageId))].sort(), [...ids].sort())
    // The cancelled count includes deliveries that a prior failed wake already
    // attempted; it must be at least the three fresh reroutes.
    assert.ok(r.json.cancelled >= rerouted.length)
    assert.equal(d.filter((x) => ['claude-main', 'old-bot'].includes(x.recipient) && x.state === 'queued').length, 0)
    // codex-main is woken once with all three questions.
    await waitFor(() => runs.filter((x) => x.command === 'codex').length >= 1, 5000, 'codex wake')
    await sleep(150)
    const codexRuns = runs.filter((x) => x.command === 'codex')
    assert.equal(codexRuns.length, 1)
    assert.deepEqual(codexRuns[0].ids.split(',').sort(), [...ids].sort())
    assert.ok(codexRuns[0].args.includes('gpt-6-luna'))
    assert.equal(runs.filter((x) => x.command === 'claude').length, 0)
    // The archived agent is not mentionable and is never woken again.
    const later = (await call('POST', '/api/messages', OWNER, { text: '@claude-main again?' })).json
    assert.ok(((later.message || later).archived || []).includes('claude-main'))
    assert.equal((await call('POST', '/api/agents/reroute', OWNER, { from: 'codex-main', to: 'codex-main' })).status, 400)
    assert.equal((await call('POST', '/api/agents/reroute', AGENT_KEY, { from: 'codex-main', to: 'claude-main' })).status, 403)
  } finally {
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

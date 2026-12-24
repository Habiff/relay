// Server, store, HTTP API, SSE, persistence and real-bridge integration tests.
// Run: node --test packages/rume/test/server.test.mjs
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { startRumeServer, CSP, VERSION } from '../src/server.mjs'
import { RumeClient } from '../src/client.mjs'
import { parseMentions } from '../src/store.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const BIN = join(HERE, '..', 'bin', 'habiff-rume.mjs')
const OWNER = 'owner-test-token-0123456789abcdef'
const AGENT_KEY = 'agent-test-key-0123456789abcdef'
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

function tempDir(prefix = 'rume-test-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function withTimeout(promise, ms, label) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`Timed out: ${label}`)), ms)
    Promise.resolve(promise).then(
      (value) => {
        clearTimeout(timer)
        resolve(value)
      },
      (error) => {
        clearTimeout(timer)
        reject(error)
      },
    )
  })
}

async function waitFor(check, timeoutMs = 6000, label = 'condition') {
  const started = Date.now()
  for (;;) {
    if (await check()) return
    if (Date.now() - started > timeoutMs) throw new Error(`Timed out waiting for ${label}`)
    await sleep(40)
  }
}

async function startTestServer(options = {}) {
  const home = options.home || tempDir()
  const server = await startRumeServer({
    home,
    port: 0,
    host: '127.0.0.1',
    ownerToken: OWNER,
    agentKey: AGENT_KEY,
    ...options,
  })
  const url = server.url
  const call = async (method, path, { token, body, headers = {} } = {}) => {
    const h = { ...headers }
    if (token) h.Authorization = `Bearer ${token}`
    if (body !== undefined) h['Content-Type'] = 'application/json'
    const res = await fetch(url + path, {
      method,
      headers: h,
      body: body !== undefined ? JSON.stringify(body) : undefined,
    })
    const text = await res.text()
    let json = null
    try {
      json = text ? JSON.parse(text) : null
    } catch {
      json = null
    }
    return { status: res.status, headers: res.headers, text, json }
  }
  const client = {
    url,
    call,
    owner: (method, path, body) => call(method, path, { token: OWNER, body }),
    agent: (method, path, body) => call(method, path, { token: AGENT_KEY, body }),
    get: (path, token) => call('GET', path, { token }),
  }
  return { server, home, url, client, dataFile: join(home, 'rume-data.json') }
}

async function cleanup(ctx) {
  try {
    await ctx.server.close()
  } catch {
    // Already closed.
  }
  rmSync(ctx.home, { recursive: true, force: true })
}

async function register(ctx, name, extra = {}) {
  const res = await ctx.client.agent('POST', '/api/agents/register', {
    name,
    project: `${name} project`,
    task: `${name} task`,
    client: 'mcp',
    ...extra,
  })
  assert.equal(res.status, 200, `register ${name}: ${res.text}`)
  return res.json.agent
}

function setOffline(server, name) {
  server.store.data.agents[name].lastSeen = new Date(Date.now() - 10 * 60 * 1000).toISOString()
}

function setOnline(server, name) {
  server.store.data.agents[name].lastSeen = new Date().toISOString()
}

// ---------------------------------------------------------------------------
// Store helpers
// ---------------------------------------------------------------------------

test('parseMentions finds @name and @team in first-seen order and ignores emails', () => {
  assert.deepEqual(parseMentions('@Claude-Orders ping @team and @codex-api, @claude-orders again'), [
    'claude-orders',
    'team',
    'codex-api',
  ])
  assert.deepEqual(parseMentions('mail me at dev@example.com or (@codex-api) or hi.@claude-orders!'), [
    'codex-api',
    'claude-orders',
  ])
  assert.deepEqual(parseMentions('no mentions here'), [])
  assert.deepEqual(parseMentions(''), [])
})

// ---------------------------------------------------------------------------
// First run, static owner room, security headers, credentials
// ---------------------------------------------------------------------------

test('fresh server serves health and the owner room with security headers and no leaked tokens', async () => {
  const ctx = await startTestServer()
  try {
    const { client, server, dataFile } = ctx

    const health = await client.call('GET', '/api/health')
    assert.equal(health.status, 200)
    assert.equal(health.json.ok, true)
    assert.equal(health.json.service, 'habiff-rume')
    assert.equal(health.json.version, VERSION)
    assert.equal(typeof health.json.instanceId, 'string')
    assert.ok(health.json.instanceId.length > 0)
    assert.equal(health.json.pid, undefined)
    assert.equal(Object.hasOwn(health.json, 'pid'), false, 'public health must not include a PID field')
    assert.ok(health.json.startedAt)

    const state = await client.owner('GET', '/api/state')
    assert.equal(state.status, 200)
    assert.equal(state.json.workspace.name, 'Habiff Rume')
    assert.equal(state.json.paused, false)
    assert.deepEqual(state.json.channels.map((c) => c.name), ['general'])
    assert.deepEqual(state.json.agents, [])
    assert.deepEqual(state.json.messages, [])
    assert.deepEqual(state.json.deliveries, [])
    assert.equal(typeof state.json.seq, 'number')
    assert.equal(state.json.server.version, VERSION)
    assert.equal(state.json.server.onlineWindowMs, 30000)
    assert.equal(typeof state.json.server.startedAt, 'string')
    assert.ok(!state.text.includes(OWNER) && !state.text.includes(AGENT_KEY))

    const status = await client.owner('GET', '/api/status')
    assert.equal(status.status, 200)
    assert.equal(status.json.ok, true)
    assert.equal(status.json.service, 'habiff-rume')
    assert.equal(status.json.version, VERSION)
    assert.equal(status.json.paused, false)
    assert.equal(status.json.channels, 1)
    assert.deepEqual(status.json.agents, { total: 0, online: 0 })
    assert.deepEqual(status.json.messages, { total: 0, threads: 0 })
    assert.equal(typeof status.json.uptimeSec, 'number')
    assert.ok(!status.text.includes(OWNER) && !status.text.includes(AGENT_KEY))

    // Data file exists and has the documented v1 shape.
    assert.equal(existsSync(dataFile), true)
    const onDisk = JSON.parse(readFileSync(dataFile, 'utf8'))
    assert.equal(onDisk.version, 1)
    assert.equal(onDisk.workspace.name, 'Habiff Rume')
    assert.equal(onDisk.settings.paused, false)
    assert.equal(typeof onDisk.agents, 'object')
    assert.ok(Array.isArray(onDisk.messages))
    assert.ok(Array.isArray(onDisk.deliveries))
    assert.ok(Array.isArray(onDisk.pairLog))
    assert.equal(onDisk.channels[0].name, 'general')

    // Static owner room.
    const page = await client.call('GET', '/')
    assert.equal(page.status, 200)
    assert.match(page.headers.get('content-type'), /^text\/html/)
    assert.equal(page.headers.get('x-content-type-options'), 'nosniff')
    assert.equal(page.headers.get('referrer-policy'), 'no-referrer')
    assert.equal(page.headers.get('x-frame-options'), 'DENY')
    assert.equal(page.headers.get('content-security-policy'), CSP)
    assert.match(page.text, /\/app\.js/)
    assert.match(page.text, /\/styles\.css/)
    assert.ok(!page.text.includes(OWNER) && !page.text.includes(AGENT_KEY))
    assert.ok(!/<script(?![^>]*\bsrc=)/i.test(page.text), 'HTML must not contain inline scripts')

    const assets = [
      ['/app.js', /^text\/javascript/],
      ['/styles.css', /^text\/css/],
      ['/favicon.svg', /^image\/svg\+xml/],
      ['/rume-mark.svg', /^image\/svg\+xml/],
    ]
    for (const [path, type] of assets) {
      const res = await client.call('GET', path)
      assert.equal(res.status, 200, path)
      assert.match(res.headers.get('content-type'), type, path)
      assert.equal(res.headers.get('x-content-type-options'), 'nosniff', path)
      assert.equal(res.headers.get('x-frame-options'), 'DENY', path)
      assert.ok(res.text.length > 50, path)
      assert.ok(!res.text.includes(OWNER) && !res.text.includes(AGENT_KEY), path)
    }

    const head = await client.call('HEAD', '/')
    assert.equal(head.status, 200)
    assert.equal(head.text, '')

    // Unknown paths, traversal attempts and wrong methods.
    for (const path of ['/nope', '/../package.json', '/..%2fpackage.json', '/src/server.mjs', '/api/nope']) {
      const res = await client.call('GET', path)
      assert.equal(res.status, 404, path)
    }
    const wrongMethod = await client.call('POST', '/')
    assert.equal(wrongMethod.status, 405)
    const wrongHealthMethod = await client.call('POST', '/api/health')
    assert.equal(wrongHealthMethod.status, 405)

    // No temporary write files are left behind.
    const leftovers = readdirSync(ctx.home).filter((name) => name.endsWith('.tmp'))
    assert.deepEqual(leftovers, [])
    assert.equal(server.port > 0, true)
  } finally {
    await cleanup(ctx)
  }
})

test('authentication boundaries separate owner, agent and public access', async () => {
  const ctx = await startTestServer()
  try {
    const { client } = ctx
    await register(ctx, 'codex-api')

    // Public health only.
    assert.equal((await client.call('GET', '/api/health')).status, 200)

    // No token or a wrong token is 401.
    for (const [method, path, body] of [
      ['GET', '/api/state'],
      ['GET', '/api/events'],
      ['GET', '/api/status'],
      ['GET', '/api/agents'],
      ['GET', '/api/channels'],
      ['POST', '/api/channels', { name: 'x' }],
      ['POST', '/api/control', { paused: true }],
      ['POST', '/api/messages', { text: 'hi' }],
      ['POST', '/api/agents/register', { name: 'x' }],
      ['POST', '/api/agents/heartbeat', { name: 'codex-api' }],
      ['POST', '/api/agents/identity', { name: 'codex-api' }],
      ['POST', '/api/agents/edit', { name: 'codex-api' }],
      ['GET', '/api/inbox?agent=codex-api'],
      ['GET', '/api/messages/status?id=x'],
      ['POST', '/api/threads/resolve', { messageId: 'x' }],
      ['GET', '/api/search?q=a'],
      ['GET', '/api/export?format=json'],
    ]) {
      const res = await client.call(method, path, { body })
      assert.equal(res.status, 401, `no token: ${method} ${path}`)
      const wrong = await client.call(method, path, { token: 'definitely-wrong', body })
      assert.equal(wrong.status, 401, `wrong token: ${method} ${path}`)
    }

    // Owner-only endpoints reject the agent key with 403.
    for (const [method, path, body] of [
      ['GET', '/api/state'],
      ['GET', '/api/events'],
      ['POST', '/api/control', { paused: true }],
      ['POST', '/api/channels', { name: 'agent-made' }],
      ['POST', '/api/agents/edit', { name: 'codex-api', title: 'Nope' }],
      ['GET', '/api/export?format=json'],
    ]) {
      const res = await client.agent(method, path, body)
      assert.equal(res.status, 403, `agent key on owner route: ${method} ${path}`)
    }

    // Agent-only endpoints reject the owner token with 403.
    for (const [method, path, body] of [
      ['POST', '/api/agents/register', { name: 'other' }],
      ['POST', '/api/agents/heartbeat', { name: 'codex-api' }],
      ['POST', '/api/agents/identity', { name: 'codex-api' }],
      ['GET', '/api/inbox?agent=codex-api'],
    ]) {
      const res = await client.owner(method, path, body)
      assert.equal(res.status, 403, `owner token on agent route: ${method} ${path}`)
    }

    // Shared endpoints accept both tokens.
    for (const path of ['/api/status', '/api/agents', '/api/channels', '/api/search?q=hello']) {
      assert.equal((await client.get(path, OWNER)).status, 200, `owner ${path}`)
      assert.equal((await client.get(path, AGENT_KEY)).status, 200, `agent ${path}`)
    }
    const agentStatus = await client.get('/api/status', AGENT_KEY)
    assert.ok(!agentStatus.text.includes(OWNER) && !agentStatus.text.includes(AGENT_KEY))

    // Wrong methods on known routes are 405.
    assert.equal((await client.owner('POST', '/api/state')).status, 405)
    assert.equal((await client.owner('DELETE', '/api/channels')).status, 405)
    assert.equal((await client.owner('GET', '/api/messages')).status, 405)
    assert.equal((await client.owner('POST', '/api/search?q=a')).status, 405)

    // Invalid JSON body and non-object JSON body.
    const badJson = await fetch(ctx.url + '/api/control', {
      method: 'POST',
      headers: { Authorization: `Bearer ${OWNER}`, 'Content-Type': 'application/json' },
      body: '{ nope',
    })
    assert.equal(badJson.status, 400)
    assert.match((await badJson.json()).error, /valid JSON/i)
    const arrayBody = await client.owner('POST', '/api/control', [])
    assert.equal(arrayBody.status, 400)
  } finally {
    await cleanup(ctx)
  }
})

// ---------------------------------------------------------------------------
// Agents
// ---------------------------------------------------------------------------

test('agent registration validates names, redacts private labels for agents and supports owner edits', async () => {
  const ctx = await startTestServer()
  try {
    const { client } = ctx
    for (const bad of ['Bad Name', 'UPPER', '-leading', 'trailing-', 'double--hyphen', 'owner', 'team', 'a'.repeat(41), '']) {
      const res = await client.agent('POST', '/api/agents/register', { name: bad })
      assert.equal(res.status, 400, `name should be rejected: "${bad}"`)
      assert.equal(typeof res.json.error, 'string')
    }
    const missingName = await client.agent('POST', '/api/agents/register', { project: 'x' })
    assert.equal(missingName.status, 400)

    const reg = await client.agent('POST', '/api/agents/register', {
      name: 'codex-receipts',
      project: 'Orders API',
      task: 'Fix receipt total',
      client: 'codex',
    })
    assert.equal(reg.status, 200)
    const agent = reg.json.agent
    assert.equal(agent.name, 'codex-receipts')
    assert.equal(agent.title, 'codex-receipts')
    assert.equal(agent.project, 'Orders API')
    assert.equal(agent.task, 'Fix receipt total')
    assert.equal(agent.client, 'codex')
    assert.equal(agent.private, false)
    assert.equal(agent.online, true)
    assert.equal(agent.archived, false)
    assert.equal(agent.pinned, false)
    assert.equal(agent.pending, 0)
    assert.equal(agent.role, 'agent')
    const registeredAt = agent.registeredAt
    assert.ok(agent.lastSeen && registeredAt)

    // Re-registering updates metadata and keeps the registration time and owner title.
    const edit = await client.owner('POST', '/api/agents/edit', { name: 'codex-receipts', title: 'Receipt fixer' })
    assert.equal(edit.status, 200)
    assert.equal(edit.json.agent.title, 'Receipt fixer')
    const again = await client.agent('POST', '/api/agents/register', { name: 'codex-receipts', task: 'Check tax line' })
    assert.equal(again.json.agent.task, 'Check tax line')
    assert.equal(again.json.agent.title, 'Receipt fixer')
    assert.equal(again.json.agent.registeredAt, registeredAt)
    assert.equal(again.json.agent.project, 'Orders API')

    // Heartbeat and identity.
    const missingBeat = await client.agent('POST', '/api/agents/heartbeat', { name: 'nobody' })
    assert.equal(missingBeat.status, 404)
    const beat = await client.agent('POST', '/api/agents/heartbeat', { name: 'codex-receipts' })
    assert.equal(beat.status, 200)
    assert.equal(beat.json.ok, true)
    const identity = await client.agent('POST', '/api/agents/identity', {
      name: 'codex-receipts',
      project: 'Orders API v2',
      task: 'Round totals',
      private: true,
    })
    assert.equal(identity.status, 200)
    assert.equal(identity.json.agent.project, 'Private project')
    assert.equal(identity.json.agent.task, 'Private task')
    assert.equal(identity.json.agent.private, true)
    const unknownIdentity = await client.agent('POST', '/api/agents/identity', { name: 'ghost', project: 'x' })
    assert.equal(unknownIdentity.status, 404)

    // A private second agent: agents see redacted labels, the owner sees real ones.
    const claude = await register(ctx, 'claude-orders', { private: true, project: 'Orders API', task: 'Order totals' })
    assert.equal(claude.project, 'Private project')
    assert.equal(claude.task, 'Private task')

    const agentView = await client.get('/api/agents', AGENT_KEY)
    const codexForAgent = agentView.json.agents.find((a) => a.name === 'codex-receipts')
    const claudeForAgent = agentView.json.agents.find((a) => a.name === 'claude-orders')
    assert.equal(codexForAgent.project, 'Private project')
    assert.equal(claudeForAgent.project, 'Private project')
    assert.equal(claudeForAgent.task, 'Private task')

    const ownerView = await client.owner('GET', '/api/agents')
    const codexForOwner = ownerView.json.agents.find((a) => a.name === 'codex-receipts')
    const claudeForOwner = ownerView.json.agents.find((a) => a.name === 'claude-orders')
    assert.equal(codexForOwner.project, 'Orders API v2')
    assert.equal(codexForOwner.task, 'Round totals')
    assert.equal(claudeForOwner.project, 'Orders API')
    assert.equal(claudeForOwner.task, 'Order totals')

    const ownerState = await client.owner('GET', '/api/state')
    assert.equal(ownerState.json.agents.find((a) => a.name === 'claude-orders').project, 'Orders API')
    assert.ok(!agentView.text.includes('Orders API v2'))

    // Owner edits title, pin, archive, project, task. Address stays fixed.
    const edited = await client.owner('POST', '/api/agents/edit', {
      name: 'claude-orders',
      title: 'Orders reviewer',
      pinned: true,
      archived: true,
      project: 'Orders API',
      task: 'Review rounding',
    })
    assert.equal(edited.status, 200)
    assert.equal(edited.json.agent.name, 'claude-orders')
    assert.equal(edited.json.agent.title, 'Orders reviewer')
    assert.equal(edited.json.agent.pinned, true)
    assert.equal(edited.json.agent.archived, true)
    assert.equal(edited.json.agent.online, false)
    const sorted = (await client.owner('GET', '/api/agents')).json.agents
    assert.equal(sorted[sorted.length - 1].name, 'claude-orders', 'archived agents sort last')

    const unknownEdit = await client.owner('POST', '/api/agents/edit', { name: 'nobody', title: 'x' })
    assert.equal(unknownEdit.status, 404)

    // Empty title falls back to the address.
    const resetTitle = await client.owner('POST', '/api/agents/edit', { name: 'claude-orders', title: '   ' })
    assert.equal(resetTitle.json.agent.title, 'claude-orders')

    // Restore clears archived.
    const restored = await client.owner('POST', '/api/agents/edit', { name: 'claude-orders', archived: false })
    assert.equal(restored.json.agent.archived, false)
  } finally {
    await cleanup(ctx)
  }
})

test('presence uses the online window and archived agents count as offline', async () => {
  const ctx = await startTestServer({ onlineWindowMs: 120 })
  try {
    const { client, server } = ctx
    await register(ctx, 'slow-agent')
    let status = await client.owner('GET', '/api/status')
    assert.deepEqual(status.json.agents, { total: 1, online: 1 })
    await sleep(240)
    const afterWindow = await client.owner('GET', '/api/agents')
    assert.equal(afterWindow.json.agents[0].online, false)
    status = await client.owner('GET', '/api/status')
    assert.deepEqual(status.json.agents, { total: 1, online: 0 })

    const beat = await client.agent('POST', '/api/agents/heartbeat', { name: 'slow-agent' })
    assert.equal(beat.json.online, true)
    const backOnline = await client.owner('GET', '/api/agents')
    assert.equal(backOnline.json.agents[0].online, true)

    // Archiving an online agent makes it offline and drops it from status totals.
    setOnline(server, 'slow-agent')
    await client.owner('POST', '/api/agents/edit', { name: 'slow-agent', archived: true })
    const archived = await client.owner('GET', '/api/agents')
    assert.equal(archived.json.agents[0].online, false)
    assert.equal(archived.json.agents[0].archived, true)
    status = await client.owner('GET', '/api/status')
    assert.deepEqual(status.json.agents, { total: 0, online: 0 })
    const archivedBeat = await client.agent('POST', '/api/agents/heartbeat', { name: 'slow-agent' })
    assert.equal(archivedBeat.json.online, false)
    assert.equal((await client.owner('GET', '/api/agents')).json.agents[0].online, false)
  } finally {
    await cleanup(ctx)
  }
})

// ---------------------------------------------------------------------------
// Messages, mentions, channels, threads
// ---------------------------------------------------------------------------

test('owner and agent messages route mentions, channels and thread fallbacks correctly', async () => {
  const ctx = await startTestServer()
  try {
    const { client, server } = ctx
    await register(ctx, 'codex-receipts')
    await register(ctx, 'claude-orders')
    await register(ctx, 'gemini-docs')
    setOffline(server, 'gemini-docs')

    // Owner message without mentions reaches the room (online agents) instead of nobody.
    const plain = await client.owner('POST', '/api/messages', { text: 'Morning notes for the room.' })
    assert.equal(plain.json.routed, 'room')
    assert.deepEqual(plain.json.deliveries.map((d) => d.recipient).sort(), ['claude-orders', 'codex-receipts'])
    // "@owner" marks a note to self: history only.
    const note = await client.owner('POST', '/api/messages', { text: '@owner Morning notes for the record.' })
    assert.equal(note.status, 200)
    assert.equal(note.json.message.author, 'owner')
    assert.equal(note.json.message.authorRole, 'owner')
    assert.equal(note.json.message.channel, 'general')
    assert.equal(note.json.message.replyTo, null)
    assert.equal(note.json.message.threadId, note.json.message.id)
    assert.deepEqual(note.json.deliveries, [])
    assert.deepEqual(note.json.blocked, [])
    // Drain the room deliveries so later inbox counts stay as before.
    await client.agent('GET', '/api/inbox?agent=claude-orders')
    await client.agent('GET', '/api/inbox?agent=codex-receipts')

    // Validation.
    assert.equal((await client.owner('POST', '/api/messages', { text: '' })).status, 400)
    assert.equal((await client.owner('POST', '/api/messages', { text: '   ' })).status, 400)
    assert.equal((await client.owner('POST', '/api/messages', { text: 'x'.repeat(8001) })).status, 400)
    assert.equal((await client.owner('POST', '/api/messages', { text: 42 })).status, 400)
    assert.equal((await client.owner('POST', '/api/messages', { text: 'hello', channel: 'missing-room' })).status, 400)
    assert.equal((await client.owner('POST', '/api/messages', { text: '@codex-receipts hi', replyTo: 'not-a-message' })).status, 404)

    // Owner mentions: explicit offline agents still queue; unknown names are tracked.
    const mentions = await client.owner('POST', '/api/messages', {
      text: '@codex-receipts @claude-orders @gemini-docs @ghost @owner please check.',
    })
    assert.equal(mentions.status, 200)
    assert.deepEqual(mentions.json.message.unknown, ['ghost'])
    assert.deepEqual(mentions.json.message.archived, [])
    assert.deepEqual(
      mentions.json.deliveries.map((d) => d.recipient).sort(),
      ['claude-orders', 'codex-receipts', 'gemini-docs'],
    )
    for (const d of mentions.json.deliveries) {
      assert.equal(d.state, 'queued')
      assert.equal(d.messageId, mentions.json.message.id)
      assert.equal(d.threadId, mentions.json.message.id)
      assert.equal(d.from, 'owner')
      assert.equal(d.deliveredAt, null)
    }

    // @team from the owner reaches only online, non-archived agents.
    const ownerTeam = await client.owner('POST', '/api/messages', { text: '@team standup in five.' })
    assert.deepEqual(ownerTeam.json.deliveries.map((d) => d.recipient).sort(), ['claude-orders', 'codex-receipts'])
    assert.ok(!ownerTeam.json.message.unknown.includes('team'))

    // Agents must register before sending; archived agents cannot send.
    const noFrom = await client.agent('POST', '/api/messages', { text: 'hello' })
    assert.equal(noFrom.status, 400)
    const unregistered = await client.agent('POST', '/api/messages', { text: 'hello', from: 'ghost-agent' })
    assert.equal(unregistered.status, 400)
    await client.owner('POST', '/api/agents/edit', { name: 'claude-orders', archived: true })
    const archivedSend = await client.agent('POST', '/api/messages', { text: 'hello', from: 'claude-orders' })
    assert.equal(archivedSend.status, 400)
    assert.match(archivedSend.json.error, /Archived agents cannot send/i)
    await client.owner('POST', '/api/agents/edit', { name: 'claude-orders', archived: false })

    // Archived agents are tracked in message.archived and get no delivery.
    await client.owner('POST', '/api/agents/edit', { name: 'gemini-docs', archived: true })
    const archivedMention = await client.owner('POST', '/api/messages', { text: '@gemini-docs notes are pending.' })
    assert.deepEqual(archivedMention.json.message.archived, ['gemini-docs'])
    assert.deepEqual(archivedMention.json.deliveries, [])
    // @team no longer includes the archived gemini-docs.
    const teamAfterArchive = await client.owner('POST', '/api/messages', { text: '@team ping' })
    assert.ok(!teamAfterArchive.json.deliveries.some((d) => d.recipient === 'gemini-docs'))

    // Agent self-mentions do not deliver to self; @team skips self and offline agents.
    const selfMsg = await client.agent('POST', '/api/messages', {
      text: '@codex-receipts @claude-orders quick check',
      from: 'codex-receipts',
    })
    assert.equal(selfMsg.status, 200)
    assert.equal(selfMsg.json.message.author, 'codex-receipts')
    assert.equal(selfMsg.json.message.authorRole, 'agent')
    assert.deepEqual(selfMsg.json.deliveries.map((d) => d.recipient), ['claude-orders'])

    setOffline(server, 'claude-orders')
    const agentTeam = await client.agent('POST', '/api/messages', { text: '@team anyone free?', from: 'codex-receipts' })
    assert.deepEqual(agentTeam.json.deliveries, [])
    await client.agent('POST', '/api/agents/heartbeat', { name: 'claude-orders' })

    // Channels: validation, duplicates, creation and channel-scoped messages.
    assert.equal((await client.owner('POST', '/api/channels', { name: 'Bad Name!' })).status, 400)
    assert.equal((await client.owner('POST', '/api/channels', { name: '' })).status, 400)
    assert.equal((await client.owner('POST', '/api/channels', { name: 'general' })).status, 409)
    const createdChannel = await client.owner('POST', '/api/channels', { name: 'orders-api', topic: 'Orders API questions' })
    assert.equal(createdChannel.status, 200)
    assert.equal(createdChannel.json.channel.name, 'orders-api')
    assert.equal(createdChannel.json.channel.topic, 'Orders API questions')
    const channelsForAgent = await client.get('/api/channels', AGENT_KEY)
    assert.deepEqual(channelsForAgent.json.channels.map((c) => c.name), ['general', 'orders-api'])
    const channelMessage = await client.owner('POST', '/api/messages', {
      text: '@claude-orders Does the API return cents?',
      channel: 'orders-api',
    })
    assert.equal(channelMessage.status, 200)
    assert.equal(channelMessage.json.message.channel, 'orders-api')
    assert.equal((await client.agent('POST', '/api/messages', { text: 'no channel', from: 'codex-receipts', channel: 'nope' })).status, 400)

    // Threads: agent reply with no resolved mention falls back to the root author.
    const root = await client.agent('POST', '/api/messages', {
      text: '@claude-orders Does GET /orders return cents or dollars? A sample total is 2499.',
      from: 'codex-receipts',
      channel: 'general',
    })
    assert.equal(root.status, 200)
    const rootId = root.json.message.id
    assert.equal(root.json.threadId, rootId)
    assert.deepEqual(root.json.deliveries.map((d) => d.recipient), ['claude-orders'])

    // Channel passed on a reply is ignored in favor of the root channel.
    const reply = await client.agent('POST', '/api/messages', {
      text: 'Cents. 2499 means $24.99.',
      from: 'claude-orders',
      replyTo: rootId,
      channel: 'orders-api',
    })
    assert.equal(reply.status, 200)
    const replyId = reply.json.message.id
    assert.equal(reply.json.message.replyTo, rootId)
    assert.equal(reply.json.message.threadId, rootId)
    assert.equal(reply.json.message.channel, 'general')
    assert.deepEqual(reply.json.message.mentions, [])
    assert.deepEqual(reply.json.deliveries.map((d) => d.recipient), ['codex-receipts'])

    // Owner reply without mention goes to the agents already in the thread.
    const ownerReply = await client.owner('POST', '/api/messages', { text: 'Good catch.', replyTo: replyId })
    assert.equal(ownerReply.status, 200)
    assert.equal(ownerReply.json.message.threadId, rootId)
    assert.equal(ownerReply.json.message.replyTo, replyId)
    assert.equal(ownerReply.json.routed, 'thread')
    assert.ok(ownerReply.json.deliveries.length >= 1)
    for (const d of ownerReply.json.deliveries) await client.agent('GET', `/api/inbox?agent=${d.recipient}`)

    // Owner reply with mention delivers to that agent.
    const ownerMentionReply = await client.owner('POST', '/api/messages', { text: '@claude-orders Please add a test.', replyTo: rootId })
    assert.deepEqual(ownerMentionReply.json.deliveries.map((d) => d.recipient), ['claude-orders'])

    // Agent reply without mention to a reply thread: root author is self, so no fallback delivery.
    const selfReply = await client.agent('POST', '/api/messages', {
      text: 'Formatting 2499 as $24.99 now.',
      from: 'codex-receipts',
      replyTo: replyId,
    })
    assert.deepEqual(selfReply.json.deliveries, [])
    const selfReplyId = selfReply.json.message.id

    // Another agent replying to that message without a mention falls back to the root author.
    const claudeReply = await client.agent('POST', '/api/messages', {
      text: 'Confirmed, look for the fixture.',
      from: 'claude-orders',
      replyTo: selfReplyId,
    })
    assert.equal(claudeReply.json.message.threadId, rootId)
    assert.deepEqual(claudeReply.json.deliveries.map((d) => d.recipient), ['codex-receipts'])

    // Mentioning @owner is not an unknown agent and creates no delivery.
    const atOwner = await client.agent('POST', '/api/messages', { text: '@owner quick note', from: 'codex-receipts' })
    assert.deepEqual(atOwner.json.message.unknown, [])
    assert.deepEqual(atOwner.json.deliveries, [])

    // Message status resolves a reply id to its thread root and lists replies.
    const threadStatus = await client.get(`/api/messages/status?id=${encodeURIComponent(replyId)}`, OWNER)
    assert.equal(threadStatus.status, 200)
    assert.equal(threadStatus.json.message.id, rootId)
    assert.equal(threadStatus.json.resolved, false)
    assert.equal(threadStatus.json.replies.length, 5)
    assert.ok(threadStatus.json.deliveries.length >= 4)
    assert.ok(threadStatus.json.deliveries.every((d) => d.threadId === rootId))
    const agentStatus = await client.get(`/api/messages/status?id=${encodeURIComponent(rootId)}`, AGENT_KEY)
    assert.equal(agentStatus.status, 200)
    assert.equal((await client.get('/api/messages/status', OWNER)).status, 400)
    assert.equal((await client.get('/api/messages/status?id=nope', OWNER)).status, 404)
  } finally {
    await cleanup(ctx)
  }
})

// ---------------------------------------------------------------------------
// Inbox and delivery receipts
// ---------------------------------------------------------------------------

test('inbox marks queued deliveries delivered once with full message context', async () => {
  const ctx = await startTestServer()
  try {
    const { client } = ctx
    await register(ctx, 'codex-receipts')
    await register(ctx, 'claude-orders')

    const first = await client.owner('POST', '/api/messages', { text: '@codex-receipts first question' })
    await client.owner('POST', '/api/messages', { text: '@codex-receipts second question' })
    await client.owner('POST', '/api/messages', { text: '@codex-receipts third question' })

    let agents = (await client.owner('GET', '/api/agents')).json.agents
    assert.equal(agents.find((a) => a.name === 'codex-receipts').pending, 3)
    assert.equal(agents.find((a) => a.name === 'claude-orders').pending, 0)
    const agentsForAgent = (await client.get('/api/agents', AGENT_KEY)).json.agents
    assert.equal(agentsForAgent.find((a) => a.name === 'codex-receipts').pending, 3)

    const page1 = await client.agent('GET', '/api/inbox?agent=codex-receipts&limit=1')
    assert.equal(page1.status, 200)
    assert.equal(page1.json.count, 1)
    assert.equal(page1.json.messages.length, 1)
    const item = page1.json.messages[0]
    assert.equal(item.id, first.json.message.id)
    assert.equal(item.threadId, first.json.message.id)
    assert.equal(item.channel, 'general')
    assert.equal(item.author, 'owner')
    assert.equal(item.authorRole, 'owner')
    assert.equal(item.text, '@codex-receipts first question')
    assert.equal(item.replyTo, null)
    assert.equal(item.replyToAuthor, null)
    assert.equal(item.resolved, false)
    assert.equal(typeof item.deliveryId, 'string')
    assert.equal(typeof item.createdAt, 'string')

    // The delivery moved queued -> delivered with a timestamp.
    const state1 = (await client.owner('GET', '/api/state')).json
    const delivery = state1.deliveries.find((d) => d.id === item.deliveryId)
    assert.equal(delivery.state, 'delivered')
    assert.equal(typeof delivery.deliveredAt, 'string')
    agents = (await client.owner('GET', '/api/agents')).json.agents
    assert.equal(agents.find((a) => a.name === 'codex-receipts').pending, 2)

    // Next fetch gets only new deliveries, never repeats.
    const page2 = await client.agent('GET', '/api/inbox?agent=codex-receipts&limit=10')
    assert.equal(page2.json.count, 2)
    assert.deepEqual(page2.json.messages.map((m) => m.text), ['@codex-receipts second question', '@codex-receipts third question'])
    const page3 = await client.agent('GET', '/api/inbox?agent=codex-receipts')
    assert.deepEqual(page3.json, { messages: [], count: 0 })
    agents = (await client.owner('GET', '/api/agents')).json.agents
    assert.equal(agents.find((a) => a.name === 'codex-receipts').pending, 0)

    // Missing and unknown agents are rejected clearly.
    assert.equal((await client.agent('GET', '/api/inbox')).status, 400)
    assert.equal((await client.agent('GET', '/api/inbox?agent=ghost-agent')).status, 404)

    // Reply context: replyToAuthor, resolved flag and delivery to the root author.
    const root = await client.agent('POST', '/api/messages', {
      text: '@claude-orders Which unit does GET /orders return?',
      from: 'codex-receipts',
    })
    const rootId = root.json.message.id
    const claudeInbox = await client.agent('GET', '/api/inbox?agent=claude-orders&wait=0')
    assert.equal(claudeInbox.json.count, 1)
    assert.equal(claudeInbox.json.messages[0].id, rootId)
    assert.equal(claudeInbox.json.messages[0].author, 'codex-receipts')
    const reply = await client.agent('POST', '/api/messages', {
      text: 'Cents. 2499 means $24.99.',
      from: 'claude-orders',
      replyTo: rootId,
    })
    const replyId = reply.json.message.id
    const codexInbox = await client.agent('GET', '/api/inbox?agent=codex-receipts')
    assert.equal(codexInbox.json.count, 1)
    assert.equal(codexInbox.json.messages[0].id, replyId)
    assert.equal(codexInbox.json.messages[0].replyTo, rootId)
    assert.equal(codexInbox.json.messages[0].replyToAuthor, 'codex-receipts')
    assert.equal(codexInbox.json.messages[0].resolved, false)

    // Resolve, then queue a new reply in the same thread: inbox reports resolved true.
    assert.equal((await client.owner('POST', '/api/threads/resolve', { messageId: rootId })).status, 200)
    await client.agent('POST', '/api/messages', {
      text: '@codex-receipts Follow-up after resolve.',
      from: 'claude-orders',
      replyTo: rootId,
    })
    const afterResolve = await client.agent('GET', '/api/inbox?agent=codex-receipts')
    assert.equal(afterResolve.json.count, 1)
    assert.equal(afterResolve.json.messages[0].resolved, true)
  } finally {
    await cleanup(ctx)
  }
})

test('inbox long-poll wakes for a matching queued delivery and times out quietly', async () => {
  const ctx = await startTestServer()
  try {
    const { client } = ctx
    await register(ctx, 'waiter')
    await register(ctx, 'bystander')

    // Long poll wakes when a matching delivery arrives.
    const waiting = client.agent('GET', '/api/inbox?agent=waiter&wait=5')
    await sleep(150)
    await client.owner('POST', '/api/messages', { text: '@waiter Did you get this?' })
    const result = await withTimeout(waiting, 3000, 'long-poll delivery')
    assert.equal(result.status, 200)
    assert.equal(result.json.count, 1)
    assert.equal(result.json.messages[0].text, '@waiter Did you get this?')

    // A long poll for one agent is not woken by a message to another agent.
    const startedBystander = Date.now()
    const bystanderWait = client.agent('GET', '/api/inbox?agent=bystander&wait=1')
    await sleep(150)
    await client.owner('POST', '/api/messages', { text: '@waiter only for waiter' })
    const bystanderResult = await withTimeout(bystanderWait, 3000, 'bystander timeout')
    const elapsedBystander = Date.now() - startedBystander
    assert.equal(bystanderResult.json.count, 0)
    assert.ok(elapsedBystander >= 800, `bystander should wait about a second, waited ${elapsedBystander}ms`)

    // Timeout with no messages returns empty.
    const started = Date.now()
    const empty = await withTimeout(client.agent('GET', '/api/inbox?agent=bystander&wait=1'), 3500, 'empty long poll')
    const elapsed = Date.now() - started
    assert.deepEqual(empty.json, { messages: [], count: 0 })
    assert.ok(elapsed >= 800, `expected to wait about 1s, waited ${elapsed}ms`)
    assert.ok(elapsed < 2800, `should time out near 1s, waited ${elapsed}ms`)
  } finally {
    await cleanup(ctx)
  }
})

// ---------------------------------------------------------------------------
// Resolve, pause and resume
// ---------------------------------------------------------------------------

test('resolving a thread cancels queued deliveries, is idempotent, and keeps delivered history', async () => {
  const ctx = await startTestServer()
  try {
    const { client } = ctx
    await register(ctx, 'codex-receipts')
    await register(ctx, 'claude-orders')

    // Root from codex to claude, plus a reply that mentions codex: both deliveries queued.
    const root = await client.agent('POST', '/api/messages', {
      text: '@claude-orders Does GET /orders return cents or dollars?',
      from: 'codex-receipts',
    })
    const rootId = root.json.message.id
    const reply = await client.agent('POST', '/api/messages', {
      text: '@codex-receipts Cents. 2499 means $24.99.',
      from: 'claude-orders',
      replyTo: rootId,
    })
    const replyId = reply.json.message.id

    const resolved = await client.owner('POST', '/api/threads/resolve', { messageId: replyId })
    assert.equal(resolved.status, 200)
    assert.deepEqual(resolved.json, { threadId: rootId, cancelled: 2, resolved: true })

    const state = (await client.owner('GET', '/api/state')).json
    const threadRoot = state.messages.find((m) => m.id === rootId)
    assert.equal(threadRoot.resolved, true)
    assert.equal(threadRoot.resolvedBy, 'owner')
    assert.equal(typeof threadRoot.resolvedAt, 'string')
    const threadDeliveries = state.deliveries.filter((d) => d.threadId === rootId)
    assert.equal(threadDeliveries.length, 2)
    for (const d of threadDeliveries) {
      assert.equal(d.state, 'cancelled')
      assert.equal(d.reason, 'thread-resolved')
    }
    // Both inboxes are empty: cancelled deliveries are never handed out.
    assert.equal((await client.agent('GET', '/api/inbox?agent=codex-receipts')).json.count, 0)
    assert.equal((await client.agent('GET', '/api/inbox?agent=claude-orders')).json.count, 0)

    // Idempotent: resolving again cancels nothing and keeps the original resolver.
    const resolvedAt = threadRoot.resolvedAt
    await sleep(10)
    const again = await client.owner('POST', '/api/threads/resolve', { messageId: rootId })
    assert.deepEqual(again.json, { threadId: rootId, cancelled: 0, resolved: true })
    const stateAgain = (await client.owner('GET', '/api/state')).json
    assert.equal(stateAgain.messages.find((m) => m.id === rootId).resolvedAt, resolvedAt)

    // Unknown and missing ids.
    assert.equal((await client.owner('POST', '/api/threads/resolve', { messageId: 'missing' })).status, 404)
    assert.equal((await client.owner('POST', '/api/threads/resolve', {})).status, 400)

    // Deliveries that were already delivered stay delivered after resolve.
    const deliveredMsg = await client.owner('POST', '/api/messages', { text: '@codex-receipts Fresh question.' })
    const got = await client.agent('GET', '/api/inbox?agent=codex-receipts')
    assert.equal(got.json.count, 1)
    const deliveredThread = deliveredMsg.json.message.id
    const afterDelivered = await client.owner('POST', '/api/threads/resolve', { messageId: deliveredThread })
    assert.equal(afterDelivered.json.cancelled, 0)
    const deliveredState = (await client.owner('GET', '/api/state')).json
    const kept = deliveredState.deliveries.find((d) => d.messageId === deliveredThread)
    assert.equal(kept.state, 'delivered')
    assert.equal(typeof kept.deliveredAt, 'string')

    // A new reply in a resolved thread still creates deliveries; resolving again cancels them
    // but keeps the original resolver and timestamp.
    const late = await client.agent('POST', '/api/messages', {
      text: '@codex-receipts Late follow-up.',
      from: 'claude-orders',
      replyTo: rootId,
    })
    assert.equal(late.json.deliveries.length, 1)
    const resolvedAgain = await client.agent('POST', '/api/threads/resolve', { messageId: rootId, from: 'claude-orders' })
    assert.equal(resolvedAgain.status, 200)
    assert.equal(resolvedAgain.json.cancelled, 1)
    assert.equal(resolvedAgain.json.resolved, true)
    const finalState = (await client.owner('GET', '/api/state')).json
    assert.equal(finalState.messages.find((m) => m.id === rootId).resolvedBy, 'owner')
    assert.equal(finalState.messages.find((m) => m.id === rootId).resolvedAt, resolvedAt)
    assert.equal((await client.agent('GET', '/api/inbox?agent=codex-receipts')).json.count, 0)

    // A fresh thread resolved by an agent records that agent as the resolver.
    const freshRoot = await client.agent('POST', '/api/messages', {
      text: '@claude-orders Second question.',
      from: 'codex-receipts',
    })
    const freshId = freshRoot.json.message.id
    const resolvedByAgent = await client.agent('POST', '/api/threads/resolve', { messageId: freshId, from: 'claude-orders' })
    assert.equal(resolvedByAgent.status, 200)
    assert.equal(resolvedByAgent.json.cancelled, 1)
    const freshState = (await client.owner('GET', '/api/state')).json
    const freshRootAfter = freshState.messages.find((m) => m.id === freshId)
    assert.equal(freshRootAfter.resolved, true)
    assert.equal(freshRootAfter.resolvedBy, 'claude-orders')
    assert.equal(typeof freshRootAfter.resolvedAt, 'string')
  } finally {
    await cleanup(ctx)
  }
})

test('pause saves messages without deliveries and does not replay them after resume', async () => {
  const ctx = await startTestServer()
  try {
    const { client, server } = ctx
    await register(ctx, 'codex-receipts')

    const badControl = await client.owner('POST', '/api/control', { paused: 'yes' })
    assert.equal(badControl.status, 400)
    const paused = await client.owner('POST', '/api/control', { paused: true })
    assert.equal(paused.status, 200)
    assert.deepEqual(paused.json, { paused: true })
    assert.equal((await client.owner('GET', '/api/status')).json.paused, true)
    assert.equal((await client.owner('GET', '/api/state')).json.paused, true)

    const duringPause = await client.owner('POST', '/api/messages', { text: '@codex-receipts Please check the tax line.' })
    assert.equal(duringPause.status, 200)
    assert.equal(duringPause.json.message.paused, true)
    assert.deepEqual(duringPause.json.deliveries, [])
    assert.equal((await client.owner('GET', '/api/state')).json.deliveries.length, 0)
    assert.equal((await client.agent('GET', '/api/inbox?agent=codex-receipts')).json.count, 0)

    // An agent can still post while paused; no deliveries are created either.
    const agentDuringPause = await client.agent('POST', '/api/messages', { text: '@codex-receipts note', from: 'codex-receipts' })
    assert.equal(agentDuringPause.json.message.paused, true)
    assert.deepEqual(agentDuringPause.json.deliveries, [])

    const resumed = await client.owner('POST', '/api/control', { paused: false })
    assert.deepEqual(resumed.json, { paused: false })
    // Paused messages are not delivered retroactively.
    assert.equal((await client.agent('GET', '/api/inbox?agent=codex-receipts')).json.count, 0)
    const waiting = (await client.owner('GET', '/api/state')).json.deliveries.filter((d) => d.state === 'queued')
    assert.equal(waiting.length, 0)

    const afterResume = await client.owner('POST', '/api/messages', { text: '@codex-receipts New message after resume.' })
    assert.equal(afterResume.json.message.paused, false)
    assert.equal(afterResume.json.deliveries.length, 1)
    assert.equal((await client.agent('GET', '/api/inbox?agent=codex-receipts')).json.count, 1)

    // Pair log is not consumed by paused messages: set a tiny limit scenario is covered elsewhere.
    assert.equal(server.store.data.settings.paused, false)
  } finally {
    await cleanup(ctx)
  }
})

// ---------------------------------------------------------------------------
// Pair limit
// ---------------------------------------------------------------------------

test('pair limit blocks looping agent pairs, counts unordered pairs, and owner messages reset it', async () => {
  const ctx = await startTestServer({ pairLimit: 2, pairWindowMs: 60000 })
  try {
    const { client, server } = ctx
    await register(ctx, 'agent-a')
    await register(ctx, 'agent-b')
    await register(ctx, 'agent-c')

    const sendAs = (from, text) => client.agent('POST', '/api/messages', { text, from })

    // Two deliveries fit under a limit of two.
    assert.equal((await sendAs('agent-a', '@agent-b one')).json.deliveries.length, 1)
    assert.equal((await sendAs('agent-a', '@agent-b two')).json.deliveries.length, 1)
    // Third is stored but blocked.
    const blocked = await sendAs('agent-a', '@agent-b three')
    assert.equal(blocked.status, 200)
    assert.equal(blocked.json.message.loopBlocked, true)
    assert.deepEqual(blocked.json.deliveries, [])
    assert.deepEqual(blocked.json.blocked, [{ recipient: 'agent-b', reason: 'pair-limit' }])
    const stored = (await client.owner('GET', '/api/state')).json.messages.find((m) => m.id === blocked.json.message.id)
    assert.ok(stored, 'blocked message is still saved')
    assert.equal(stored.loopBlocked, true)

    // The pair is unordered: agent-b -> agent-a is blocked too.
    const reverse = await sendAs('agent-b', '@agent-a reply')
    assert.equal(reverse.json.message.loopBlocked, true)
    assert.deepEqual(reverse.json.deliveries, [])
    assert.deepEqual(reverse.json.blocked, [{ recipient: 'agent-a', reason: 'pair-limit' }])

    // A different pair still works.
    const otherPair = await sendAs('agent-a', '@agent-c hello')
    assert.equal(otherPair.json.deliveries.length, 1)
    assert.equal(otherPair.json.message.loopBlocked, false)

    // Owner message mentioning one agent clears pairs that involve that agent only.
    assert.equal((await sendAs('agent-b', '@agent-c hi')).json.deliveries.length, 1)
    await sendAs('agent-b', '@agent-c again')
    assert.equal((await sendAs('agent-b', '@agent-c third')).status, 200)
    await client.owner('POST', '/api/messages', { text: '@agent-a thanks, carry on.' })
    const unblocked = await sendAs('agent-a', '@agent-b after owner reset')
    assert.equal(unblocked.json.message.loopBlocked, false)
    assert.equal(unblocked.json.deliveries.length, 1)
    // b<->c history is untouched by mentioning only agent-a.
    const stillBlocked = await sendAs('agent-b', '@agent-c still over limit')
    assert.equal(stillBlocked.json.message.loopBlocked, true)
    assert.deepEqual(stillBlocked.json.deliveries, [])

    // Owner @team message clears all pairs.
    await client.owner('POST', '/api/messages', { text: '@team reset everything' })
    const afterTeam = await sendAs('agent-b', '@agent-c free again')
    assert.equal(afterTeam.json.message.loopBlocked, false)
    assert.equal(afterTeam.json.deliveries.length, 1)

    // Owner message with no mentions also clears all pairs.
    await sendAs('agent-b', '@agent-c one more')
    await sendAs('agent-b', '@agent-c two more')
    assert.equal((await sendAs('agent-b', '@agent-c blocked again')).json.message.loopBlocked, true)
    await client.owner('POST', '/api/messages', { text: 'Owner note with no mentions.' })
    assert.equal((await sendAs('agent-b', '@agent-c unblocked')).json.deliveries.length, 1)

    // Owner -> agent deliveries are never limited or counted.
    for (let i = 0; i < 5; i++) {
      const ownerSend = await client.owner('POST', '/api/messages', { text: `@agent-a owner note ${i}` })
      assert.equal(ownerSend.json.deliveries.length, 1)
      assert.equal(ownerSend.json.message.loopBlocked, false)
    }

    // Deliveries are still queued only; the owner reset does not duplicate them.
    const pending = server.store.data.deliveries.filter((d) => d.state === 'queued' && d.recipient === 'agent-b')
    assert.ok(pending.length >= 1)
  } finally {
    await cleanup(ctx)
  }
})

test('pair limit window expires and defaults can be overridden with environment variables', async () => {
  const envCtx = await startTestServer({
    env: { ...process.env, HABIFF_RUME_PAIR_LIMIT: '1', HABIFF_RUME_PAIR_WINDOW_MS: '250' },
  })
  try {
    const { client } = envCtx
    await register(envCtx, 'fast-a')
    await register(envCtx, 'fast-b')
    const first = await client.agent('POST', '/api/messages', { text: '@fast-b one', from: 'fast-a' })
    assert.equal(first.json.deliveries.length, 1)
    const second = await client.agent('POST', '/api/messages', { text: '@fast-b two', from: 'fast-a' })
    assert.equal(second.json.message.loopBlocked, true)
    assert.deepEqual(second.json.blocked, [{ recipient: 'fast-b', reason: 'pair-limit' }])
    await sleep(320)
    const afterWindow = await client.agent('POST', '/api/messages', { text: '@fast-b three', from: 'fast-a' })
    assert.equal(afterWindow.json.message.loopBlocked, false)
    assert.equal(afterWindow.json.deliveries.length, 1)
  } finally {
    await cleanup(envCtx)
  }
})

// ---------------------------------------------------------------------------
// Search and export
// ---------------------------------------------------------------------------

test('search is case-insensitive, newest first, channel-scoped and reflects thread resolution', async () => {
  const ctx = await startTestServer()
  try {
    const { client } = ctx
    await register(ctx, 'claude-orders')
    await register(ctx, 'codex-api')
    await client.owner('POST', '/api/channels', { name: 'orders-api', topic: 'Orders API' })

    const q1 = await client.agent('POST', '/api/messages', {
      text: '@claude-orders Does GET /orders return cents or dollars?',
      from: 'codex-api',
    })
    const q1Id = q1.json.message.id
    await client.agent('POST', '/api/messages', {
      text: 'Cents. 2499 means $24.99.',
      from: 'claude-orders',
      replyTo: q1Id,
    })
    const other = await client.owner('POST', '/api/messages', {
      text: 'Deploy notes: the CENTS formatting changed.',
      channel: 'orders-api',
    })
    await sleep(5)
    const newest = await client.owner('POST', '/api/messages', { text: 'Ping about cents again.' })

    const all = await client.get('/api/search?q=cents', OWNER)
    assert.equal(all.status, 200)
    assert.equal(all.json.results.length, 4)
    const texts = all.json.results.map((r) => r.text)
    assert.ok(texts[0].startsWith('Ping about cents again.'), 'newest match comes first')
    assert.equal(texts[1], 'Deploy notes: the CENTS formatting changed.')
    assert.equal(texts[2], 'Cents. 2499 means $24.99.')
    assert.equal(all.json.results[3].id, q1Id)
    assert.equal(all.json.results[2].threadId, q1Id)
    for (const r of all.json.results) {
      for (const key of ['id', 'threadId', 'channel', 'author', 'authorRole', 'text', 'createdAt', 'resolved']) {
        assert.ok(key in r, `search result has ${key}`)
      }
    }

    // Channel filter.
    const scoped = await client.get('/api/search?q=CENTS&channel=orders-api', AGENT_KEY)
    assert.equal(scoped.json.results.length, 1)
    assert.equal(scoped.json.results[0].id, other.json.message.id)

    // Limit.
    const limited = await client.get('/api/search?q=cents&limit=2', OWNER)
    assert.equal(limited.json.results.length, 2)
    assert.equal(limited.json.results[0].id, newest.json.message.id)

    // Resolved state is reported for both root and reply matches.
    await client.owner('POST', '/api/threads/resolve', { messageId: q1Id })
    const resolvedSearch = await client.get('/api/search?q=cents&channel=general', OWNER)
    const replyMatch = resolvedSearch.json.results.find((r) => r.text.startsWith('Cents. 2499'))
    assert.equal(replyMatch.resolved, true)
    assert.equal(replyMatch.threadId, q1Id)
    const rootMatch = resolvedSearch.json.results.find((r) => r.id === q1Id)
    assert.equal(rootMatch.resolved, true)

    // Empty query and missing auth.
    assert.equal((await client.get('/api/search?q=', OWNER)).status, 400)
    assert.equal((await client.get('/api/search?q=cents')).status, 401)
    const noMatch = await client.get('/api/search?q=zzzznothing', OWNER)
    assert.deepEqual(noMatch.json, { results: [] })
  } finally {
    await cleanup(ctx)
  }
})

test('export produces JSON and Markdown without credentials and can be scoped to one channel', async () => {
  const ctx = await startTestServer()
  try {
    const { client } = ctx
    await register(ctx, 'claude-orders', { private: true, project: 'Secret project', task: 'Secret task' })
    await client.owner('POST', '/api/channels', { name: 'orders-api', topic: 'Orders API' })
    const generalMsg = await client.owner('POST', '/api/messages', {
      text: '@claude-orders Does GET /orders return cents or dollars?',
    })
    await client.agent('POST', '/api/messages', {
      text: '@owner Cents. 2499 means $24.99.',
      from: 'claude-orders',
      replyTo: generalMsg.json.message.id,
    })
    await client.owner('POST', '/api/messages', { text: '@owner Only in orders-api channel.', channel: 'orders-api' })
    await client.owner('POST', '/api/threads/resolve', { messageId: generalMsg.json.message.id })

    // JSON, all channels.
    const jsonRes = await client.owner('GET', '/api/export?format=json')
    assert.equal(jsonRes.status, 200)
    assert.match(jsonRes.headers.get('content-type'), /^application\/json/)
    assert.match(jsonRes.headers.get('content-disposition'), /^attachment; filename="habiff-rume-export-\d{4}-\d{2}-\d{2}\.json"$/)
    const exported = JSON.parse(jsonRes.text)
    assert.equal(exported.version, 1)
    assert.equal(exported.messages.length, 3)
    assert.equal(exported.deliveries.length, 1)
    assert.equal(exported.deliveries[0].recipient, 'claude-orders')
    assert.equal(exported.deliveries[0].state, 'cancelled')
    assert.deepEqual(exported.channels.map((c) => c.name), ['general', 'orders-api'])
    assert.equal(exported.agents.find((a) => a.name === 'claude-orders').project, 'Secret project', 'owner export keeps real project')
    assert.ok(!jsonRes.text.includes(OWNER) && !jsonRes.text.includes(AGENT_KEY))
    assert.ok(!jsonRes.text.includes('ownerToken') && !jsonRes.text.includes('agentKey'))

    // JSON scoped to orders-api.
    const scopedJson = await client.owner('GET', '/api/export?format=json&channel=orders-api')
    assert.equal(scopedJson.status, 200)
    const scoped = JSON.parse(scopedJson.text)
    assert.deepEqual(scoped.messages.map((m) => m.text), ['@owner Only in orders-api channel.'])
    assert.deepEqual(scoped.channels.map((c) => c.name), ['orders-api'])
    assert.equal(scoped.deliveries.length, 0)

    // Markdown, all channels.
    const mdRes = await client.owner('GET', '/api/export?format=md')
    assert.equal(mdRes.status, 200)
    assert.match(mdRes.headers.get('content-type'), /^text\/markdown/)
    assert.match(mdRes.headers.get('content-disposition'), /attachment; filename="habiff-rume-export-\d{4}-\d{2}-\d{2}\.md"/)
    assert.match(mdRes.text, /^# Rume export/)
    assert.match(mdRes.text, /## #general/)
    assert.match(mdRes.text, /## #orders-api — Orders API/)
    assert.match(mdRes.text, /Does GET \/orders return cents or dollars\?/)
    assert.match(mdRes.text, /Cents\. 2499 means \$24\.99\./)
    assert.match(mdRes.text, /Only in orders-api channel\./)
    assert.match(mdRes.text, /Resolved/)
    assert.match(mdRes.text, /Receipts: @claude-orders cancelled/)
    assert.ok(!mdRes.text.includes(OWNER) && !mdRes.text.includes(AGENT_KEY))

    // Markdown scoped to orders-api omits general content.
    const scopedMd = await client.owner('GET', '/api/export?format=md&channel=orders-api')
    assert.match(scopedMd.text, /Only in orders-api channel\./)
    assert.ok(!scopedMd.text.includes('Cents. 2499'))

    // Errors.
    assert.equal((await client.owner('GET', '/api/export?format=pdf')).status, 400)
    assert.equal((await client.owner('GET', '/api/export?format=json&channel=ghost')).status, 404)
    assert.equal((await client.agent('GET', '/api/export?format=json')).status, 403)
    assert.equal((await client.call('GET', '/api/export?format=json')).status, 401)
  } finally {
    await cleanup(ctx)
  }
})

// ---------------------------------------------------------------------------
// SSE
// ---------------------------------------------------------------------------

async function openSse(url, token) {
  const controller = new AbortController()
  const res = await fetch(url + '/api/events', {
    headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
    signal: controller.signal,
  })
  if (res.status !== 200) return { res, nextState: async () => null, close: () => controller.abort() }
  const reader = res.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  let ended = false
  async function nextState(timeoutMs = 4000) {
    const started = Date.now()
    for (;;) {
      let index
      while ((index = buffer.indexOf('\n\n')) >= 0) {
        const frame = buffer.slice(0, index)
        buffer = buffer.slice(index + 2)
        let event = 'message'
        let data = ''
        for (const line of frame.split(/\r?\n/)) {
          if (line.startsWith('event:')) event = line.slice(6).trim()
          else if (line.startsWith('data:')) data += line.slice(5).trim()
        }
        if (event === 'state') return JSON.parse(data)
      }
      if (ended) throw new Error('SSE stream ended early')
      const remaining = timeoutMs - (Date.now() - started)
      if (remaining <= 0) throw new Error('Timed out waiting for an SSE state event')
      let timer
      const chunk = await Promise.race([
        reader.read(),
        new Promise((_, reject) => {
          timer = setTimeout(() => reject(new Error('SSE read timed out')), remaining)
        }),
      ]).finally(() => clearTimeout(timer))
      if (chunk.done) {
        ended = true
        continue
      }
      buffer += decoder.decode(chunk.value, { stream: true })
    }
  }
  return { res, nextState, close: () => controller.abort() }
}

test('SSE stream sends an initial state event and a new event after each mutation', async () => {
  const ctx = await startTestServer()
  try {
    const { client, url } = ctx

    // Auth is enforced with the Authorization header.
    const denied = await client.call('GET', '/api/events')
    assert.equal(denied.status, 401)
    const agentDenied = await client.agent('GET', '/api/events')
    assert.equal(agentDenied.status, 403)

    // Register an agent first so the stream has a baseline to connect to.
    await register(ctx, 'codex-api')

    const sse = await openSse(url, OWNER)
    try {
      assert.equal(sse.res.status, 200)
      assert.match(sse.res.headers.get('content-type'), /^text\/event-stream/)
      assert.equal(sse.res.headers.get('cache-control'), 'no-cache, no-transform')
      const initial = await sse.nextState(3000)
      assert.equal(typeof initial.seq, 'number')

      const sent = await client.owner('POST', '/api/messages', { text: '@codex-api hello over sse' })
      assert.equal(sent.status, 200)
      const afterSend = await sse.nextState(3000)
      assert.ok(afterSend.seq > initial.seq, `expected seq to grow: ${initial.seq} -> ${afterSend.seq}`)

      // Heartbeats do not bump seq or emit an event; a later mutation still arrives.
      await client.agent('POST', '/api/agents/heartbeat', { name: 'codex-api' })
      const afterPause = await client.owner('POST', '/api/control', { paused: true })
      assert.equal(afterPause.status, 200)
      const afterControl = await sse.nextState(3000)
      assert.ok(afterControl.seq > afterSend.seq)
    } finally {
      sse.close()
    }
  } finally {
    await cleanup(ctx)
  }
})

// ---------------------------------------------------------------------------
// Persistence and corruption recovery
// ---------------------------------------------------------------------------

test('data persists across restarts and a corrupt file is kept as a timestamped backup', async () => {
  const home = tempDir('rume-persist-')
  let ctx = await startTestServer({ home, onlineWindowMs: 120 })
  let rootId
  try {
    await register(ctx, 'codex-receipts')
    await register(ctx, 'claude-orders')
    const root = await ctx.client.owner('POST', '/api/messages', {
      text: '@claude-orders Does GET /orders return cents or dollars?',
    })
    rootId = root.json.message.id
    await ctx.client.agent('POST', '/api/messages', {
      text: 'Cents. 2499 means $24.99.',
      from: 'claude-orders',
      replyTo: rootId,
    })
    await ctx.client.owner('POST', '/api/channels', { name: 'orders-api', topic: 'Orders API' })
    await ctx.client.owner('POST', '/api/agents/edit', { name: 'claude-orders', title: 'Orders reviewer', pinned: true })
    await ctx.client.owner('POST', '/api/messages', { text: '@owner A note in orders-api.', channel: 'orders-api' })
    await ctx.client.owner('POST', '/api/threads/resolve', { messageId: rootId })
    const before = (await ctx.client.owner('GET', '/api/state')).json
    await ctx.server.close()

    // Reopen the same home in a new server instance after the online window passes.
    await sleep(180)
    ctx = await startTestServer({ home, onlineWindowMs: 120 })
    const after = (await ctx.client.owner('GET', '/api/state')).json
    assert.equal(after.messages.length, before.messages.length)
    assert.deepEqual(after.messages.map((m) => m.id), before.messages.map((m) => m.id))
    assert.equal(after.channels.length, 2)
    assert.equal(after.channels[1].name, 'orders-api')
    assert.equal(after.channels[1].topic, 'Orders API')
    assert.equal(after.agents.length, 2)
    const claude = after.agents.find((a) => a.name === 'claude-orders')
    assert.equal(claude.title, 'Orders reviewer')
    assert.equal(claude.pinned, true)
    assert.equal(claude.project, 'claude-orders project')
    const rootAfter = after.messages.find((m) => m.id === rootId)
    assert.equal(rootAfter.resolved, true)
    assert.equal(rootAfter.resolvedBy, 'owner')
    assert.equal(after.deliveries.length, before.deliveries.length)
    assert.ok(after.deliveries.every((d) => d.state === 'queued' || d.state === 'delivered' || d.state === 'cancelled'))
    // Resolve state and cancelled deliveries survive a restart.
    assert.equal(after.deliveries.length, 1)
    assert.equal(after.deliveries[0].recipient, 'claude-orders')
    assert.equal(after.deliveries[0].state, 'cancelled')
    assert.equal(after.deliveries[0].reason, 'thread-resolved')
    // Agents are offline after restart until they heartbeat.
    assert.ok(after.agents.every((a) => a.online === false))
    await ctx.server.close()

    // Corrupt data file: keep a timestamped copy and start fresh.
    const garbage = '{ this is not valid json ]['
    writeFileSync(ctx.dataFile, garbage, 'utf8')
    ctx = await startTestServer({ home, onlineWindowMs: 120 })
    const fresh = (await ctx.client.owner('GET', '/api/state')).json
    assert.equal(fresh.messages.length, 0)
    assert.equal(fresh.agents.length, 0)
    assert.deepEqual(fresh.channels.map((c) => c.name), ['general'])
    const backups = readdirSync(home).filter((name) => name.startsWith('rume-data.json.corrupt-'))
    assert.equal(backups.length, 1, `expected one .corrupt copy, found: ${backups.join(', ')}`)
    assert.equal(readFileSync(join(home, backups[0]), 'utf8'), garbage)
    const rewritten = JSON.parse(readFileSync(ctx.dataFile, 'utf8'))
    assert.equal(rewritten.version, 1)
    assert.deepEqual(rewritten.messages, [])
    assert.equal(rewritten.channels[0].name, 'general')

    // Non-object JSON is also treated as corrupt.
    await ctx.server.close()
    writeFileSync(ctx.dataFile, '[]', 'utf8')
    ctx = await startTestServer({ home, onlineWindowMs: 120 })
    const freshAgain = (await ctx.client.owner('GET', '/api/state')).json
    assert.equal(freshAgain.messages.length, 0)
    const backups2 = readdirSync(home).filter((name) => name.startsWith('rume-data.json.corrupt-'))
    assert.equal(backups2.length, 2)
    assert.equal(readFileSync(join(home, backups2.find((n) => !backups.includes(n))), 'utf8'), '[]')
  } finally {
    await cleanup(ctx)
  }
})

// ---------------------------------------------------------------------------
// MCP bridge end-to-end against the real server
// ---------------------------------------------------------------------------

class RpcClient {
  constructor(child) {
    this.child = child
    this.nextId = 1
    this.pending = new Map()
    this.raw = []
    this.buffer = ''
    child.stdin.on('error', () => {})
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      this.buffer += chunk
      let index
      while ((index = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, index).replace(/\r$/, '')
        this.buffer = this.buffer.slice(index + 1)
        if (!line.trim()) continue
        this.raw.push(line)
        let message
        try {
          message = JSON.parse(line)
        } catch {
          continue
        }
        if (message.id !== undefined && message.id !== null && this.pending.has(message.id)) {
          const entry = this.pending.get(message.id)
          this.pending.delete(message.id)
          clearTimeout(entry.timer)
          entry.resolve(message)
        }
      }
    })
    child.once('exit', () => {
      for (const [id, entry] of this.pending) {
        clearTimeout(entry.timer)
        entry.resolve({ id, error: { code: -32000, message: 'bridge exited' } })
        this.pending.delete(id)
      }
    })
  }

  request(method, params, timeoutMs = 8000) {
    const id = this.nextId++
    return withTimeout(
      new Promise((resolve) => {
        const timer = setTimeout(() => {
          this.pending.delete(id)
          resolve({ id, timeout: true })
        }, timeoutMs)
        this.pending.set(id, { resolve, timer })
        this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) }) + '\n')
      }),
      timeoutMs + 500,
      `${method} reply`,
    ).then((message) => {
      if (message && message.timeout) throw new Error(`Bridge did not answer ${method} in time`)
      return message
    })
  }

  notify(method, params) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) }) + '\n')
  }

  async close() {
    try {
      this.child.stdin.end()
    } catch {
      // Already closed.
    }
    await new Promise((resolve) => {
      if (this.child.exitCode !== null) return resolve()
      const timer = setTimeout(() => {
        try {
          this.child.kill('SIGKILL')
        } catch {
          // Gone.
        }
        resolve()
      }, 3000)
      this.child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
}

function startBridge(url, name, home, extraArgs = []) {
  const child = spawn(
    process.execPath,
    [BIN, 'mcp', '--name', name, '--project', 'Orders API', '--task', 'Receipt total', '--url', url, '--key', AGENT_KEY, ...extraArgs],
    {
      env: { ...process.env, NO_COLOR: '1', HABIFF_RUME_HOME: join(home, 'bridge-home') },
      stdio: ['pipe', 'pipe', 'pipe'],
    },
  )
  child.stderr.setEncoding('utf8')
  let stderr = ''
  child.stderr.on('data', (chunk) => (stderr += chunk))
  return { child, rpc: new RpcClient(child), stderr: () => stderr }
}

function toolResult(response) {
  assert.equal(response.error, undefined, `Unexpected JSON-RPC error: ${JSON.stringify(response.error)}`)
  const content = response.result && response.result.content
  assert.ok(Array.isArray(content) && content[0] && typeof content[0].text === 'string', 'tool result has text content')
  return { data: JSON.parse(content[0].text), isError: !!response.result.isError }
}

test('two MCP bridges run a full question, reply, check and resolve exchange on the real server', async () => {
  const ctx = await startTestServer()
  const codex = startBridge(ctx.url, 'codex-api', ctx.home)
  const claude = startBridge(ctx.url, 'claude-orders', ctx.home)
  try {
    await waitFor(
      async () => {
        const res = await ctx.client.owner('GET', '/api/agents')
        const names = res.json.agents.filter((a) => a.online).map((a) => a.name)
        return names.includes('codex-api') && names.includes('claude-orders')
      },
      6000,
      'both bridges to register',
    )
    for (const bridge of [codex, claude]) {
      const init = await bridge.rpc.request('initialize', {
        protocolVersion: '2025-06-18',
        capabilities: {},
        clientInfo: { name: 'rume-server-test', version: '1.0.0' },
      })
      assert.equal(init.result.serverInfo.name, 'habiff-rume')
      assert.equal(init.result.protocolVersion, '2025-06-18')
      bridge.rpc.notify('notifications/initialized', {})
    }

    const listed = await codex.rpc.request('tools/list', {})
    assert.deepEqual(listed.result.tools.map((t) => t.name).sort(), [
      'rume_channels',
      'rume_check',
      'rume_forget_fact',
      'rume_inbox',
      'rume_list_agents',
      'rume_list_facts',
      'rume_publish_fact',
      'rume_reply',
      'rume_resolve',
      'rume_send',
      'rume_set_identity',
      'rume_whoami',
    ])

    // Codex asks Claude a question.
    const sent = toolResult(
      await codex.rpc.request('tools/call', {
        name: 'rume_send',
        arguments: { text: 'Does GET /orders return cents or dollars? A sample total is 2499.', to: 'claude-orders' },
      }),
    )
    assert.equal(sent.isError, false)
    assert.equal(sent.data.ok, true)
    assert.equal(sent.data.text, '@claude-orders Does GET /orders return cents or dollars? A sample total is 2499.')
    assert.equal(sent.data.deliveries.length, 1)
    assert.equal(sent.data.deliveries[0].recipient, 'claude-orders')
    assert.equal(sent.data.deliveries[0].state, 'queued')
    const questionId = sent.data.id
    assert.equal(sent.data.threadId, questionId)

    // Claude fetches its inbox and answers in the thread.
    const claudeInbox = toolResult(await claude.rpc.request('tools/call', { name: 'rume_inbox', arguments: { wait_seconds: 5 } }))
    assert.equal(claudeInbox.isError, false)
    assert.equal(claudeInbox.data.count, 1)
    assert.equal(claudeInbox.data.messages[0].id, questionId)
    assert.equal(claudeInbox.data.messages[0].from, 'codex-api')
    assert.equal(claudeInbox.data.messages[0].threadId, questionId)
    assert.equal(claudeInbox.data.messages[0].resolved, false)

    const replied = toolResult(
      await claude.rpc.request('tools/call', {
        name: 'rume_reply',
        arguments: { message_id: questionId, text: 'Cents. 2499 means $24.99.' },
      }),
    )
    assert.equal(replied.isError, false)
    assert.equal(replied.data.ok, true)
    assert.equal(replied.data.threadId, questionId)
    assert.equal(replied.data.text, '@codex-api Cents. 2499 means $24.99.')
    assert.deepEqual(replied.data.addressed, ['codex-api'])
    assert.equal(replied.data.deliveries.length, 1)
    assert.equal(replied.data.deliveries[0].recipient, 'codex-api')

    // Codex receives the answer with reply context.
    const codexInbox = toolResult(await codex.rpc.request('tools/call', { name: 'rume_inbox', arguments: { wait_seconds: 5 } }))
    assert.equal(codexInbox.data.count, 1)
    assert.equal(codexInbox.data.messages[0].from, 'claude-orders')
    assert.equal(codexInbox.data.messages[0].replyToAuthor, 'codex-api')
    assert.equal(codexInbox.data.messages[0].text, '@codex-api Cents. 2499 means $24.99.')
    const replyId = codexInbox.data.messages[0].id
    assert.equal(codexInbox.data.messages[0].threadId, questionId)

    // Check receipts before resolving.
    const checked = toolResult(await codex.rpc.request('tools/call', { name: 'rume_check', arguments: { message_id: questionId } }))
    assert.equal(checked.data.resolved, false)
    assert.equal(checked.data.reply_count, 1)
    assert.equal(checked.data.last_reply.author, 'claude-orders')
    assert.ok(checked.data.deliveries.length === 2)
    assert.ok(checked.data.deliveries.every((d) => d.state === 'delivered' && d.deliveredAt))

    // Claude resolves the thread through MCP.
    const resolved = toolResult(await claude.rpc.request('tools/call', { name: 'rume_resolve', arguments: { message_id: replyId } }))
    assert.equal(resolved.isError, false)
    assert.equal(resolved.data.ok, true)
    assert.equal(resolved.data.resolved, true)
    assert.equal(resolved.data.threadId, questionId)
    assert.equal(resolved.data.cancelled, 0)

    const checkedAfter = toolResult(await codex.rpc.request('tools/call', { name: 'rume_check', arguments: { message_id: questionId } }))
    assert.equal(checkedAfter.data.resolved, true)
    assert.equal(checkedAfter.data.resolvedBy, 'claude-orders')
    assert.equal(typeof checkedAfter.data.resolvedAt, 'string')

    // Directory, channels and whoami read from the real server.
    const channels = toolResult(await codex.rpc.request('tools/call', { name: 'rume_channels', arguments: {} }))
    assert.deepEqual(channels.data.channels.map((c) => c.name), ['general'])
    assert.equal(channels.data.default, 'general')
    const roster = toolResult(await codex.rpc.request('tools/call', { name: 'rume_list_agents', arguments: { status: 'online' } }))
    assert.equal(roster.data.agents.find((a) => a.name === 'codex-api').self, true)
    assert.equal(roster.data.agents.find((a) => a.name === 'claude-orders').self, false)
    assert.equal(roster.data.agents.find((a) => a.name === 'codex-api').project, 'Orders API')
    const who = toolResult(await codex.rpc.request('tools/call', { name: 'rume_whoami', arguments: {} }))
    assert.equal(who.data.agent.name, 'codex-api')
    assert.equal(who.data.agent.project, 'Orders API')
    assert.equal(who.data.agent.role, 'agent')
    assert.equal(who.data.queued, 0)
    assert.equal(who.data.server.version, VERSION)
    const identity = toolResult(await codex.rpc.request('tools/call', { name: 'rume_set_identity', arguments: { task: 'Receipt formatting' } }))
    assert.equal(identity.data.agent.task, 'Receipt formatting')
    assert.equal((await ctx.client.owner('GET', '/api/agents')).json.agents.find((a) => a.name === 'codex-api').task, 'Receipt formatting')

    // Owner view: two messages in one resolved thread, receipts delivered.
    const state = (await ctx.client.owner('GET', '/api/state')).json
    assert.equal(state.messages.length, 2)
    assert.equal(state.messages[0].id, questionId)
    assert.equal(state.messages[0].resolved, true)
    assert.equal(state.messages[1].threadId, questionId)
    assert.equal(state.deliveries.length, 2)
    assert.ok(state.deliveries.every((d) => d.threadId === questionId && d.state === 'delivered'))

    // stdout must contain only JSON-RPC lines, with no leftover buffer.
    for (const bridge of [codex, claude]) {
      assert.ok(bridge.rpc.raw.length >= 4)
      for (const line of bridge.rpc.raw) assert.equal(JSON.parse(line).jsonrpc, '2.0')
      assert.equal(bridge.rpc.buffer.trim(), '')
    }
  } finally {
    await codex.rpc.close()
    await claude.rpc.close()
    await cleanup(ctx)
  }
})

test('no loopback trust: static files and cookies never grant owner access', async () => {
  const ctx = await startTestServer()
  try {
    const page = await fetch(ctx.url + '/')
    assert.equal(page.status, 200)
    assert.equal(page.headers.get('set-cookie'), null, 'static files must not set an auth cookie')
    assert.equal(page.headers.get('x-frame-options'), 'DENY')

    const legacyCookie = `habiff_rume_owner=${encodeURIComponent(OWNER)}`
    const forgedCookie = 'habiff_rume_owner=attacker-session'
    for (const [label, headers] of [
      ['legacy owner-token cookie', { Cookie: legacyCookie }],
      ['forged session cookie', { Cookie: forgedCookie }],
      ['no credentials', {}],
    ]) {
      const state = await fetch(ctx.url + '/api/state', { headers })
      assert.equal(state.status, 401, label)
      const events = await fetch(ctx.url + '/api/events', { headers })
      assert.equal(events.status, 401, label)
      const write = await fetch(ctx.url + '/api/messages', {
        method: 'POST',
        headers: { ...headers, 'Content-Type': 'application/json', Origin: ctx.url, 'X-Rume-Client': 'owner-room' },
        body: JSON.stringify({ text: 'must not be accepted' }),
      })
      assert.equal(write.status, 401, label)
    }

    const status = await ctx.client.owner('GET', '/api/status')
    assert.equal(status.status, 200)
    assert.equal(status.json.instanceId, ctx.server.instanceId)
    assert.equal(status.json.pid, process.pid)
    const agentStatus = await ctx.client.agent('GET', '/api/status')
    assert.equal(agentStatus.status, 200)
    assert.equal(agentStatus.json.pid, undefined, 'agent key must not learn the PID')
  } finally {
    await cleanup(ctx)
  }
})

test('wake events persist per agent and survive a store reload', async () => {
  const ctx = await startTestServer()
  try {
    const at = Date.now()
    const event = ctx.server.store.recordWakeEvent('codex-api', at)
    assert.deepEqual(event, { at, agent: 'codex-api' })
    assert.deepEqual(ctx.server.store.data.wakeEvents, [{ at, agent: 'codex-api' }])

    const onDisk = JSON.parse(readFileSync(ctx.dataFile, 'utf8'))
    assert.deepEqual(onDisk.wakeEvents, [{ at, agent: 'codex-api' }])

    // Reload from disk: the event is still there for the waker's window.
    const reloaded = ctx.server.store.load()
    assert.deepEqual(reloaded.wakeEvents, [{ at, agent: 'codex-api' }])
    assert.equal(typeof ctx.server.store.recordWakeEvent, 'function')
  } finally {
    await cleanup(ctx)
  }
})

test('identity challenge proves the owner-token holder without exposing the token', async () => {
  const ctx = await startTestServer()
  try {
    const challenge = 'A1b2C3d4E5f6G7h8I9j0K1l2M3n4' // >=20 chars, URL-safe
    const proofResponse = await fetch(
      `${ctx.url}/api/identity/challenge?challenge=${encodeURIComponent(challenge)}`,
    )
    assert.equal(proofResponse.status, 200)
    const proof = await proofResponse.json()
    assert.equal(proof.ok, true)
    assert.equal(proof.service, 'habiff-rume')
    assert.equal(proof.challenge, challenge)
    assert.equal(proof.instanceId, ctx.server.instanceId)
    const expected = createHmac('sha256', OWNER)
      .update(`${challenge}:${ctx.server.instanceId}`)
      .digest('hex')
    assert.equal(proof.proof, expected)
    assert.match(proof.proof, /^[0-9a-f]{64}$/)
    assert.ok(!JSON.stringify(proof).includes(OWNER))

    // Missing / malformed challenges are rejected.
    assert.equal((await fetch(`${ctx.url}/api/identity/challenge`)).status, 400)
    assert.equal(
      (await fetch(`${ctx.url}/api/identity/challenge?challenge=short`)).status,
      400,
    )
    assert.equal(
      (await fetch(`${ctx.url}/api/identity/challenge?challenge=${'x'.repeat(140)}`)).status,
      400,
    )
    const post = await fetch(`${ctx.url}/api/identity/challenge?challenge=${challenge}`, {
      method: 'POST',
    })
    assert.equal(post.status, 405)

    // Client helper verifies a genuine server.
    const client = new RumeClient({ url: ctx.url, ownerToken: OWNER, verifyIdentity: true })
    assert.equal(await client.verifyOwnerIdentity(), ctx.server.instanceId)
    const state = await client.state()
    assert.equal(state.workspace.name, 'Habiff Rume')

    // Wrong token cannot validate the proof and never sends owner auth.
    const bad = new RumeClient({ url: ctx.url, ownerToken: 'wrong-owner-token', verifyIdentity: true })
    await assert.rejects(() => bad.state(), (error) => error?.code === 'identity-mismatch')
    const noToken = new RumeClient({ url: ctx.url, verifyIdentity: true })
    await assert.rejects(() => noToken.verifyOwnerIdentity(), (error) => error?.code === 'no-token')
  } finally {
    await cleanup(ctx)
  }
})

test('SSE connection cap honors options.maxSseClients and frees a slot on close', async () => {
  const ctx = await startTestServer({ maxSseClients: 2 })
  const first = await openSse(ctx.url, OWNER)
  const second = await openSse(ctx.url, OWNER)
  let replacement = null
  try {
    assert.equal(first.res.status, 200)
    assert.equal(second.res.status, 200)
    await first.nextState(3000)
    await second.nextState(3000)

    const limited = await fetch(ctx.url + '/api/events', { headers: { Authorization: `Bearer ${OWNER}` } })
    assert.equal(limited.status, 429)
    assert.equal((await limited.json()).code, 'sse-limit')

    first.close()
    await waitFor(async () => {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 1500)
      try {
        const res = await fetch(ctx.url + '/api/events', {
          headers: { Authorization: `Bearer ${OWNER}` },
          signal: controller.signal,
        })
        if (res.status !== 200) {
          controller.abort()
          return false
        }
        replacement = { res, controller }
        return true
      } catch {
        return false
      } finally {
        clearTimeout(timer)
      }
    }, 5000, 'an SSE slot to be released')
    assert.equal(replacement.res.status, 200)
    assert.match(replacement.res.headers.get('content-type'), /^text\/event-stream/)
  } finally {
    first.close()
    second.close()
    replacement?.controller.abort()
    await cleanup(ctx)
  }
})

test('structurally corrupt data files are preserved as timestamped backups', async () => {
  const cases = [
    {
      label: 'wrong collection type',
      data: JSON.stringify({ version: 1, workspace: { id: 'x', name: 'Broken' }, channels: {}, messages: [] }),
    },
    {
      label: 'unknown top-level object',
      data: JSON.stringify({ unexpected: true }),
    },
    {
      label: 'unsupported version',
      data: JSON.stringify({ version: 999, workspace: { id: 'x', name: 'Future' } }),
    },
  ]
  for (const [index, testCase] of cases.entries()) {
    const home = tempDir(`rume-corrupt-shape-${index}-`)
    const dataFile = join(home, 'rume-data.json')
    writeFileSync(dataFile, testCase.data, 'utf8')
    const ctx = await startTestServer({ home })
    try {
      const fresh = (await ctx.client.owner('GET', '/api/state')).json
      assert.deepEqual(fresh.channels.map((c) => c.name), ['general'], testCase.label)
      assert.deepEqual(fresh.messages, [], testCase.label)
      const backups = readdirSync(home).filter((name) => name.startsWith('rume-data.json.corrupt-'))
      assert.equal(backups.length, 1, `${testCase.label}: ${backups.join(', ')}`)
      assert.equal(readFileSync(join(home, backups[0]), 'utf8'), testCase.data, testCase.label)
      const rewritten = JSON.parse(readFileSync(dataFile, 'utf8'))
      assert.equal(rewritten.version, 1, testCase.label)
      assert.deepEqual(rewritten.messages, [], testCase.label)
    } finally {
      await cleanup(ctx)
    }
  }
})

test('settings and in-room agent connection are owner-only, safe, and keep backups', async () => {
  const userHome = tempDir('rume-user-')
  const cursorDir = join(userHome, '.cursor')
  mkdirSync(cursorDir, { recursive: true })
  const cursorConfig = join(cursorDir, 'mcp.json')
  const original = { mcpServers: { keep: { command: 'example' } } }
  writeFileSync(cursorConfig, JSON.stringify(original, null, 2) + '\n')
  const geminiDir = join(userHome, '.gemini')
  mkdirSync(geminiDir, { recursive: true })
  writeFileSync(join(geminiDir, 'settings.json'), '{}\n')
  const ctx = await startTestServer({ userHome })
  try {
    const { client, dataFile } = ctx

    // Owner-only, like state. Agent keys are rejected.
    assert.equal((await client.call('GET', '/api/settings')).status, 401)
    assert.equal((await client.agent('GET', '/api/settings')).status, 403)
    assert.equal((await client.owner('POST', '/api/settings')).status, 405)

    const settings = await client.owner('GET', '/api/settings')
    assert.equal(settings.status, 200)
    assert.equal(settings.json.url, ctx.url)
    assert.equal(settings.json.ownerUrl, `${ctx.url}/#${OWNER}`)
    assert.equal(settings.json.agentKey, AGENT_KEY)
    assert.equal(settings.json.loopback, true)
    assert.equal(settings.json.dataFile, dataFile)
    assert.equal(settings.json.configPath, join(ctx.home, 'config.json'))
    assert.equal(settings.json.setupCommand, 'habiff-rume setup --connect-agents')
    assert.equal(typeof settings.json.version, 'string')
    const clients = Object.fromEntries(settings.json.clients.map((c) => [c.id, c]))
    assert.deepEqual(Object.keys(clients), ['claude', 'codex', 'gemini', 'cursor'])
    assert.equal(clients.cursor.detected, true)
    assert.equal(clients.cursor.connected, false)
    assert.equal(clients.cursor.name, 'cursor-main')
    assert.equal(clients.cursor.config, cursorConfig)
    assert.equal(clients.gemini.detected, true)
    assert.equal(clients.claude.detected, false)
    assert.equal(clients.codex.detected, false)

    // State and status must still never include credentials.
    const state = await client.owner('GET', '/api/state')
    const status = await client.owner('GET', '/api/status')
    assert.ok(!state.text.includes(OWNER) && !state.text.includes(AGENT_KEY))
    assert.ok(!status.text.includes(OWNER) && !status.text.includes(AGENT_KEY))

    // Connect endpoint auth and method checks.
    assert.equal((await client.call('POST', '/api/agents/connect', { body: { id: 'cursor' } })).status, 401)
    assert.equal((await client.agent('POST', '/api/agents/connect', { id: 'cursor' })).status, 403)
    assert.equal((await client.owner('GET', '/api/agents/connect')).status, 405)

    // Cookie-only and bare loopback requests never count as owner auth.
    const page = await fetch(ctx.url + '/')
    assert.equal(page.headers.get('set-cookie'), null)
    const cookieSettings = await fetch(ctx.url + '/api/settings', {
      headers: { Cookie: `habiff_rume_owner=${encodeURIComponent(OWNER)}` },
    })
    assert.equal(cookieSettings.status, 401)
    const anonymousConnect = await fetch(ctx.url + '/api/agents/connect', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: ctx.url, 'X-Rume-Client': 'owner-room' },
      body: JSON.stringify({ id: 'cursor' }),
    })
    assert.equal(anonymousConnect.status, 401)
    assert.equal(existsSync(`${cursorConfig}.bak-rume`), false)

    // Validation errors.
    const missing = await client.owner('POST', '/api/agents/connect', { id: 'claude' })
    assert.equal(missing.status, 400)
    assert.equal(missing.json.code, 'client-not-detected')
    const unknown = await client.owner('POST', '/api/agents/connect', { id: 'nope' })
    assert.equal(unknown.status, 404)
    assert.equal(unknown.json.code, 'client-not-found')
    assert.equal((await client.owner('POST', '/api/agents/connect', { id: 42 })).status, 400)

    // Connect Cursor with owner bearer auth.
    const connected = await client.owner('POST', '/api/agents/connect', { id: 'cursor' })
    assert.equal(connected.status, 200)
    const connJson = connected.json
    assert.deepEqual(connJson.connected, ['cursor'])
    assert.deepEqual(connJson.failed, [])
    assert.equal(Object.fromEntries(connJson.clients.map((c) => [c.id, c])).cursor.connected, true)

    // Config keeps existing entries, adds Rume, stores no tokens, and keeps a backup.
    const written = JSON.parse(readFileSync(cursorConfig, 'utf8'))
    assert.deepEqual(written.mcpServers.keep, { command: 'example' })
    const entry = written.mcpServers['habiff-rume']
    assert.ok(entry.args[0].endsWith(join('bin', 'habiff-rume.mjs')))
    assert.deepEqual(entry.args.slice(1), [
      'mcp',
      '--name',
      'cursor-main',
      '--project',
      'Habiff',
      '--task',
      'General work',
    ])
    assert.ok(!JSON.stringify(written).includes(OWNER) && !JSON.stringify(written).includes(AGENT_KEY))
    assert.deepEqual(JSON.parse(readFileSync(`${cursorConfig}.bak-rume`, 'utf8')), original)

    // Connecting the same client again reports it as already connected.
    const again = await client.owner('POST', '/api/agents/connect', { id: 'cursor' })
    assert.equal(again.status, 200)
    assert.deepEqual(again.json.already, ['cursor'])
    assert.deepEqual(again.json.connected, [])

    // Connect all remaining detected clients: Gemini JSON config is updated.
    const all = await client.owner('POST', '/api/agents/connect', {})
    assert.equal(all.status, 200)
    assert.deepEqual(all.json.connected, ['gemini'])
    assert.deepEqual(all.json.already, [])
    assert.deepEqual(all.json.failed, [])
    const geminiWritten = JSON.parse(readFileSync(join(geminiDir, 'settings.json'), 'utf8'))
    assert.ok(geminiWritten.mcpServers['habiff-rume'].args.includes('gemini-main'))

    // Settings reflect the connected state.
    const settings2 = await client.owner('GET', '/api/settings')
    const clients2 = Object.fromEntries(settings2.json.clients.map((c) => [c.id, c]))
    assert.equal(clients2.cursor.connected, true)
    assert.equal(clients2.gemini.connected, true)
  } finally {
    await cleanup(ctx)
    rmSync(userHome, { recursive: true, force: true })
  }
})

test('agent connection reports a failed client and leaves its broken config untouched', async () => {
  const userHome = tempDir('rume-user-bad-')
  const cursorDir = join(userHome, '.cursor')
  mkdirSync(cursorDir, { recursive: true })
  const cursorConfig = join(cursorDir, 'mcp.json')
  writeFileSync(cursorConfig, '{broken json\n')
  const ctx = await startTestServer({ userHome })
  try {
    const result = await ctx.client.owner('POST', '/api/agents/connect', { id: 'cursor' })
    assert.equal(result.status, 200)
    assert.deepEqual(result.json.connected, [])
    assert.deepEqual(result.json.failed, [{ id: 'cursor', label: 'Cursor' }])
    assert.equal(readFileSync(cursorConfig, 'utf8'), '{broken json\n')
    assert.equal(existsSync(`${cursorConfig}.bak-rume`), false)
  } finally {
    await cleanup(ctx)
    rmSync(userHome, { recursive: true, force: true })
  }
})

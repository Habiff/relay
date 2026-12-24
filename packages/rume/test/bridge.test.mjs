// Tests for the Rume CLI, config, and MCP stdio bridge.
// Run: node --test packages/rume/test/bridge.test.mjs
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { createHmac, randomUUID } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { __test } from '../src/cli.mjs'
import { createServer } from 'node:http'
import { createServer as createNetServer } from 'node:net'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import test from 'node:test'
import { ensureConfig, loadConfig, rumePaths } from '../src/config.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const ROOT = join(HERE, '..', '..', '..')
const BIN = join(ROOT, 'packages', 'rume', 'bin', 'habiff-rume.mjs')
const SERVE = join(ROOT, 'packages', 'rume', 'src', 'serve.mjs')
const PKG = JSON.parse(readFileSync(join(ROOT, 'packages', 'rume', 'package.json'), 'utf8'))

const OWNER = 'owner-test-token'
const AGENT_KEY = 'agent-test-key'

function cleanEnv(home, extra = {}) {
  const env = { ...process.env, NO_COLOR: '1', ...(home ? { HABIFF_RUME_HOME: home } : {}), ...extra }
  for (const key of [
    'HABIFF_RUME_URL',
    'HABIFF_RUME_KEY',
    'HABIFF_RUME_OWNER_TOKEN',
    'HABIFF_RUME_AGENT',
    'HABIFF_RUME_PROJECT',
    'HABIFF_RUME_TASK',
    'HABIFF_RUME_CHANNEL',
    'HABIFF_RUME_PRIVATE',
  ]) {
    if (!(key in extra)) delete env[key]
  }
  return env
}

function runCli(args, { home, env = {}, timeout = 20000 } = {}) {
  return spawnSync(process.execPath, [BIN, ...args], {
    encoding: 'utf8',
    env: cleanEnv(home, env),
    timeout,
  })
}

// Async variant for tests whose HTTP stub runs in this same process.
function runCliAsync(args, { home, env = {}, timeout = 20000 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [BIN, ...args], { env: cleanEnv(home, env), stdio: ['ignore', 'pipe', 'pipe'] })
    let stdout = ''
    let stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stdout.on('data', (chunk) => (stdout += chunk))
    child.stderr.on('data', (chunk) => (stderr += chunk))
    const timer = setTimeout(() => {
      child.kill('SIGKILL')
      reject(new Error(`CLI timed out: ${args.join(' ')}`))
    }, timeout)
    child.once('error', (error) => {
      clearTimeout(timer)
      reject(error)
    })
    child.once('close', (code) => {
      clearTimeout(timer)
      resolve({ status: code ?? 1, stdout, stderr })
    })
  })
}

function tempDir(prefix = 'rume-bridge-') {
  return mkdtempSync(join(tmpdir(), prefix))
}

function makeConfig(home, url) {
  const paths = rumePaths(home)
  const config = ensureConfig({ home })
  // ensureConfig creates the file with generated tokens; write explicit test tokens for deterministic checks.
  const testConfig = { ...config, url, ownerToken: OWNER, agentKey: AGENT_KEY, host: '127.0.0.1', port: 4177 }
  writeFileSync(paths.config, JSON.stringify(testConfig, null, 2) + '\n', { mode: 0o600 })
  chmodSync(paths.config, 0o600)
  return testConfig
}

// ---------------------------------------------------------------------------
// Lightweight in-memory Rume server stub, used to exercise the bridge in isolation.
// ---------------------------------------------------------------------------

async function readBody(req) {
  const chunks = []
  for await (const chunk of req) chunks.push(chunk)
  if (!chunks.length) return {}
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'))
  } catch {
    return {}
  }
}

function createStub() {
  const state = {
    agents: new Map(),
    channels: [{ name: 'general', topic: 'Team room', createdAt: new Date().toISOString() }],
    messages: [],
    deliveries: [],
    pairLog: [],
    paused: false,
    beats: 0,
    registers: [],
    requests: [],
  }
  const iso = () => new Date().toISOString()
  const pendingFor = (name) => state.deliveries.filter((d) => d.recipient === name && d.state === 'queued').length

  function seedAgent(name, project, task, online = true) {
    state.agents.set(name, {
      name,
      title: name,
      project,
      task,
      private: false,
      client: 'mcp',
      online,
      archived: false,
      pinned: false,
      lastSeen: iso(),
      registeredAt: iso(),
      updatedAt: iso(),
    })
  }
  seedAgent('claude-orders', 'Orders API', 'Answer order API questions', true)
  seedAgent('gemini-docs', 'Docs site', 'Update API reference', false)

  function pubAgent(agent, agentView = false) {
    return {
      ...agent,
      project: agentView && agent.private ? 'Private project' : agent.project,
      task: agentView && agent.private ? 'Private task' : agent.task,
      pending: pendingFor(agent.name),
    }
  }

  function addMessage({ author, authorRole, text, channel = 'general', replyTo = null, from = null }) {
    if (!state.channels.some((c) => c.name === channel)) {
      const error = new Error(`Channel #${channel} does not exist.`)
      error.status = 400
      throw error
    }
    const replyTarget = replyTo ? state.messages.find((m) => m.id === replyTo) : null
    if (replyTo && !replyTarget) {
      const error = new Error('Reply target was not found.')
      error.status = 404
      throw error
    }
    const root = replyTarget ? state.messages.find((m) => m.id === replyTarget.threadId) || replyTarget : null
    const id = randomUUID()
    const mentions = [...new Set([...text.matchAll(/(?:^|\s)@([a-z0-9][a-z0-9-]*)/gi)].map((m) => m[1].toLowerCase()))]
    const unknown = []
    const archived = []
    const recipients = new Set()
    for (const name of mentions) {
      if (name === 'team') {
        for (const a of state.agents.values()) {
          if (!a.archived && a.online && a.name !== from) recipients.add(a.name)
        }
        continue
      }
      const agent = state.agents.get(name)
      if (!agent) {
        unknown.push(name)
        continue
      }
      if (agent.archived) {
        archived.push(name)
        continue
      }
      if (name !== from) recipients.add(name)
    }
    if (replyTarget && authorRole === 'agent' && mentions.length === 0 && root?.authorRole === 'agent' && root.author !== from) {
      recipients.add(root.author)
    }
    const threadId = root ? root.id : id
    const message = {
      id,
      channel,
      author,
      authorRole,
      text,
      createdAt: iso(),
      replyTo,
      threadId,
      mentions,
      unknown,
      archived,
      resolved: false,
      paused: state.paused,
      loopBlocked: false,
    }
    const deliveries = []
    if (!state.paused) {
      for (const recipient of recipients) {
        deliveries.push({
          id: randomUUID(),
          messageId: id,
          threadId,
          from: author,
          recipient,
          state: 'queued',
          createdAt: iso(),
        })
      }
    }
    state.deliveries.push(...deliveries)
    state.messages.push(message)
    return { message, deliveries, threadId, blocked: [] }
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url, 'http://127.0.0.1')
    const path = url.pathname
    const method = req.method
    state.requests.push(`${method} ${path}${url.search}`)
    const auth = String(req.headers.authorization || '').replace(/^Bearer\s+/i, '')
    const isOwner = auth === OWNER
    const isAgent = auth === AGENT_KEY
    const send = (status, payload, raw = false) => {
      res.writeHead(status, { 'Content-Type': raw ? 'text/plain; charset=utf-8' : 'application/json' })
      res.end(raw ? payload : JSON.stringify(payload))
    }
    try {
      if (method === 'GET' && path === '/api/health') {
        return send(200, { ok: true, service: 'habiff-rume', version: PKG.version, instanceId: 'test-instance', startedAt: iso() })
      }
      if (method === 'GET' && path === '/api/identity/challenge') {
        const challenge = String(url.searchParams.get('challenge') || '')
        if (!/^[A-Za-z0-9_-]{20,128}$/.test(challenge)) return send(400, { error: 'A valid challenge is required.' })
        const proof = createHmac('sha256', OWNER).update(`${challenge}:test-instance`).digest('hex')
        return send(200, { ok: true, service: 'habiff-rume', version: PKG.version, instanceId: 'test-instance', startedAt: iso(), challenge, proof })
      }
      if (path === '/api/status') {
        if (!isOwner && !isAgent) return send(401, { error: 'Unauthorized' })
        const agents = [...state.agents.values()]
        return send(200, {
          ok: true,
          service: 'habiff-rume',
          version: PKG.version,
          paused: state.paused,
          channels: state.channels.length,
          agents: { total: agents.length, online: agents.filter((a) => a.online).length },
          messages: { total: state.messages.length, threads: state.messages.filter((m) => !m.replyTo).length },
          startedAt: iso(),
          instanceId: 'test-instance',
          ...(isOwner ? { pid: process.pid } : {}),
          uptimeSec: 1,
        })
      }
      if (method === 'GET' && path === '/api/agents') {
        if (!isOwner && !isAgent) return send(401, { error: 'Unauthorized' })
        return send(200, { agents: [...state.agents.values()].map((a) => pubAgent(a, isAgent)) })
      }
      if (method === 'POST' && path === '/api/agents/register') {
        if (!isAgent) return send(401, { error: 'Unauthorized' })
        const body = await readBody(req)
        if (!body.name) return send(400, { error: 'Agent name is required.' })
        const existing = state.agents.get(body.name) || {}
        const agent = {
          ...existing,
          name: body.name,
          title: existing.title || body.name,
          project: body.project ?? existing.project ?? '',
          task: body.task ?? existing.task ?? '',
          private: !!body.private,
          client: body.client || 'mcp',
          online: true,
          archived: false,
          pinned: false,
          lastSeen: iso(),
          registeredAt: existing.registeredAt || iso(),
          updatedAt: iso(),
        }
        state.agents.set(agent.name, agent)
        state.registers.push(agent.name)
        return send(200, { agent: pubAgent(agent, true) })
      }
      if (method === 'POST' && path === '/api/agents/heartbeat') {
        if (!isAgent) return send(401, { error: 'Unauthorized' })
        const body = await readBody(req)
        const agent = state.agents.get(body.name)
        if (!agent) return send(404, { error: 'Agent is not registered.' })
        agent.online = true
        agent.lastSeen = iso()
        state.beats += 1
        return send(200, { ok: true, online: true })
      }
      if (method === 'POST' && path === '/api/agents/identity') {
        if (!isAgent) return send(401, { error: 'Unauthorized' })
        const body = await readBody(req)
        const agent = state.agents.get(body.name)
        if (!agent) return send(404, { error: 'Agent is not registered.' })
        for (const key of ['project', 'task', 'client']) if (body[key] !== undefined) agent[key] = body[key]
        if (body.private !== undefined) agent.private = !!body.private
        agent.updatedAt = iso()
        return send(200, { agent: pubAgent(agent, true) })
      }
      if (method === 'GET' && path === '/api/channels') {
        if (!isOwner && !isAgent) return send(401, { error: 'Unauthorized' })
        return send(200, { channels: state.channels })
      }
      if (method === 'POST' && path === '/api/messages') {
        if (!isOwner && !isAgent) return send(401, { error: 'Unauthorized' })
        const body = await readBody(req)
        const author = isOwner ? 'owner' : body.from
        const authorRole = isOwner ? 'owner' : 'agent'
        if (!isOwner && !state.agents.has(author)) return send(400, { error: 'Agent must register first.' })
        if (state.agents.get(author)?.archived) return send(400, { error: 'Archived agents cannot send.' })
        if (!body.text?.trim()) return send(400, { error: 'Message text is required.' })
        if (isOwner) {
          const mentioned = [...body.text.matchAll(/(?:^|\s)@([a-z0-9][a-z0-9-]*)/gi)].map((m) => m[1].toLowerCase())
          if (mentioned.length) {
            state.pairLog = state.pairLog.filter((entry) => !mentioned.some((n) => entry.pair.split('|').includes(n)))
          } else {
            state.pairLog = []
          }
        }
        const result = addMessage({
          author,
          authorRole,
          text: body.text.trim(),
          channel: body.channel || 'general',
          replyTo: body.replyTo || null,
          from: isOwner ? null : author,
        })
        return send(200, result)
      }
      if (method === 'GET' && path === '/api/inbox') {
        if (!isAgent) return send(401, { error: 'Unauthorized' })
        const name = url.searchParams.get('agent') || ''
        const limit = Math.min(50, Math.max(1, Number(url.searchParams.get('limit') || 20)))
        const agent = state.agents.get(name)
        if (!agent) return send(400, { error: 'Agent is not registered.' })
        agent.online = true
        agent.lastSeen = iso()
        const queued = state.deliveries.filter((d) => d.recipient === name && d.state === 'queued').slice(0, limit)
        const messages = []
        for (const d of queued) {
          d.state = 'delivered'
          d.deliveredAt = iso()
          const m = state.messages.find((x) => x.id === d.messageId)
          if (!m) continue
          const parent = m.replyTo ? state.messages.find((x) => x.id === m.replyTo) : null
          messages.push({
            deliveryId: d.id,
            id: m.id,
            threadId: m.threadId,
            channel: m.channel,
            author: m.author,
            authorRole: m.authorRole,
            text: m.text,
            createdAt: m.createdAt,
            replyTo: m.replyTo,
            replyToAuthor: parent?.author || null,
            resolved: !!state.messages.find((x) => x.id === m.threadId)?.resolved,
          })
        }
        return send(200, { messages, count: messages.length })
      }
      if (method === 'GET' && path === '/api/messages/status') {
        if (!isOwner && !isAgent) return send(401, { error: 'Unauthorized' })
        const id = url.searchParams.get('id') || ''
        const found = state.messages.find((m) => m.id === id)
        if (!found) return send(404, { error: 'Message not found.' })
        const root = state.messages.find((m) => m.id === found.threadId) || found
        const replies = state.messages.filter((m) => m.threadId === root.id && m.id !== root.id)
        return send(200, {
          message: root,
          deliveries: state.deliveries.filter((d) => d.threadId === root.id),
          replies,
          resolved: !!root.resolved,
        })
      }
      if (method === 'POST' && path === '/api/threads/resolve') {
        if (!isOwner && !isAgent) return send(401, { error: 'Unauthorized' })
        const body = await readBody(req)
        const found = state.messages.find((m) => m.id === body.messageId)
        if (!found) return send(404, { error: 'Message not found.' })
        const root = state.messages.find((m) => m.id === found.threadId) || found
        let cancelled = 0
        for (const d of state.deliveries) {
          if (d.threadId === root.id && d.state === 'queued') {
            d.state = 'cancelled'
            d.reason = 'thread-resolved'
            cancelled += 1
          }
        }
        if (!root.resolved) {
          root.resolved = true
          root.resolvedAt = iso()
          root.resolvedBy = isOwner ? 'owner' : AGENT_KEY === auth ? body.from || 'agent' : 'agent'
        }
        return send(200, { threadId: root.id, cancelled, resolved: true })
      }
      if (method === 'POST' && path === '/api/control') {
        if (!isOwner) return send(401, { error: 'Unauthorized' })
        const body = await readBody(req)
        state.paused = !!body.paused
        return send(200, { paused: state.paused })
      }
      if (method === 'GET' && path === '/api/search') {
        if (!isOwner && !isAgent) return send(401, { error: 'Unauthorized' })
        const q = (url.searchParams.get('q') || '').toLowerCase()
        const channel = url.searchParams.get('channel')
        const limit = Math.min(100, Math.max(1, Number(url.searchParams.get('limit') || 20)))
        const results = state.messages
          .filter((m) => m.text.toLowerCase().includes(q) && (!channel || m.channel === channel))
          .slice()
          .reverse()
          .slice(0, limit)
          .map((m) => ({ id: m.id, threadId: m.threadId, channel: m.channel, author: m.author, authorRole: m.authorRole, text: m.text, createdAt: m.createdAt, resolved: !!m.resolved }))
        return send(200, { results })
      }
      if (method === 'GET' && path === '/api/export') {
        if (!isOwner) return send(401, { error: 'Unauthorized' })
        const format = url.searchParams.get('format') || 'md'
        if (format === 'json') {
          return send(200, JSON.stringify({ messages: state.messages, deliveries: state.deliveries }), true)
        }
        return send(200, `# Rume export\n\n${state.messages.map((m) => `- ${m.author}: ${m.text}`).join('\n')}\n`, true)
      }
      if (method === 'GET' && path === '/api/state') {
        if (!isOwner) return send(403, { error: 'Owner access is required.' })
        return send(200, { messages: state.messages, channels: state.channels, agents: [...state.agents.values()] })
      }
      return send(404, { error: `No route for ${method} ${path}.` })
    } catch (error) {
      return send(error.status || 500, { error: error.message || 'Stub error.' })
    }
  })

  return {
    state,
    addMessage,
    async start() {
      await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve))
      const { port } = server.address()
      return `http://127.0.0.1:${port}`
    },
    async close() {
      await new Promise((resolve) => server.close(resolve))
    },
  }
}

// ---------------------------------------------------------------------------
// MCP child process helper
// ---------------------------------------------------------------------------

class RpcClient {
  constructor(child, stderrRef) {
    this.child = child
    this.stderrRef = stderrRef
    this.nextId = 1
    this.pending = new Map()
    this.rawLines = []
    this.messages = []
    this.buffer = ''
    child.stdout.setEncoding('utf8')
    child.stdout.on('data', (chunk) => {
      this.buffer += chunk
      let index
      while ((index = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, index).replace(/\r$/, '')
        this.buffer = this.buffer.slice(index + 1)
        if (!line.trim()) continue
        this.rawLines.push(line)
        let message
        try {
          message = JSON.parse(line)
        } catch {
          this.messages.push({ parseError: line })
          continue
        }
        this.messages.push(message)
        if (message.id !== undefined && message.id !== null && this.pending.has(message.id)) {
          const { resolve, reject, timer } = this.pending.get(message.id)
          this.pending.delete(message.id)
          clearTimeout(timer)
          resolve(message)
        }
      }
    })
  }

  request(method, params) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id)
        reject(new Error(`Timed out waiting for ${method} (id ${id}). stderr: ${this.stderrRef.join('')}`))
      }, 8000)
      this.pending.set(id, { resolve, reject, timer })
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, ...(params !== undefined ? { params } : {}) }) + '\n')
    })
  }

  notify(method, params) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, ...(params !== undefined ? { params } : {}) }) + '\n')
  }

  async close() {
    this.child.stdin.end()
    await new Promise((resolve) => {
      const timer = setTimeout(() => {
        this.child.kill('SIGKILL')
        resolve()
      }, 3000)
      this.child.once('exit', () => {
        clearTimeout(timer)
        resolve()
      })
    })
  }
}

function toolJson(response) {
  assert.equal(response.error, undefined, `Unexpected JSON-RPC error: ${JSON.stringify(response.error)}`)
  const text = response.result?.content?.[0]?.text
  assert.equal(typeof text, 'string', 'Tool result must contain text content.')
  return { data: JSON.parse(text), isError: !!response.result?.isError, result: response.result }
}

async function waitFor(predicate, timeoutMs = 4000, label = 'condition') {
  const started = Date.now()
  while (Date.now() - started < timeoutMs) {
    if (predicate()) return
    await new Promise((r) => setTimeout(r, 25))
  }
  throw new Error(`Timed out waiting for ${label}.`)
}

// ---------------------------------------------------------------------------
// Tests
// ---------------------------------------------------------------------------

test('installed launchers use HABIFF_RUME_LAUNCHER for MCP and source installs fall back to Node', () => {
  const old = process.env.HABIFF_RUME_LAUNCHER
  const oldComSpec = process.env.ComSpec
  try {
    const launcher = process.execPath
    process.env.HABIFF_RUME_LAUNCHER = launcher
    assert.equal(__test.launcherPath(), launcher)
    assert.deepEqual(__test.commandInvocation(['mcp', '--name', 'x']), {
      command: launcher,
      args: ['mcp', '--name', 'x'],
    })
    assert.deepEqual(__test.mcpServerEntry(['mcp', '--name', 'x']), {
      command: launcher,
      args: ['mcp', '--name', 'x'],
    })

    process.env.HABIFF_RUME_LAUNCHER = join(tmpdir(), 'missing-rume-launcher')
    assert.deepEqual(__test.commandInvocation(['mcp', '--name', 'x']), {
      command: process.execPath,
      args: [BIN, 'mcp', '--name', 'x'],
    })
    assert.deepEqual(__test.mcpServerEntry(['mcp', '--name', 'x']), {
      command: process.execPath,
      args: [BIN, 'mcp', '--name', 'x'],
    })

    if (process.platform === 'win32') {
      const spaceDir = join(tmpdir(), 'rume launcher path with spaces')
      mkdirSync(spaceDir, { recursive: true })
      const cmd = join(spaceDir, 'Rume MCP.cmd')
      writeFileSync(cmd, '@echo off\r\necho OK:%*\r\n')
      process.env.HABIFF_RUME_LAUNCHER = cmd
      process.env.ComSpec = 'C:\\Windows\\System32\\cmd.exe'
      const invocation = __test.commandInvocation(['mcp', '--name', 'x'])
      assert.match(invocation.command, /cmd\.exe$/i)
      assert.deepEqual(invocation.args, ['/d', '/c', cmd, 'mcp', '--name', 'x'])
      const result = spawnSync(invocation.command, invocation.args, { encoding: 'utf8' })
      assert.equal(result.status, 0, result.stderr)
      assert.match(result.stdout, /OK:mcp --name x/)
      assert.deepEqual(__test.mcpServerEntry(['mcp', '--name', 'x']), {
        command: invocation.command,
        args: ['/d', '/c', cmd, 'mcp', '--name', 'x'],
      })
      const spec = __test.windowsShortcutSpec({ launcher: cmd, invocation: __test.commandInvocation(['open']), workingDirectory: tmpdir() })
      assert.match(spec.target, /cmd\.exe$/i)
      assert.deepEqual(spec.arguments, ['/d', '/c', cmd, 'open'])

      delete process.env.ComSpec
      const fallback = __test.commandInvocation(['mcp'])
      assert.equal(fallback.command, 'cmd.exe')
      assert.deepEqual(fallback.args, ['/d', '/c', cmd, 'mcp'])
    }
  } finally {
    if (old === undefined) delete process.env.HABIFF_RUME_LAUNCHER
    else process.env.HABIFF_RUME_LAUNCHER = old
    if (oldComSpec === undefined) delete process.env.ComSpec
    else process.env.ComSpec = oldComSpec
  }
})

test('CLI --help and --version work and unknown commands fail clearly', () => {
  const help = runCli(['--help'])
  assert.equal(help.status, 0, help.stderr)
  assert.match(help.stdout, /Usage:/)
  for (const command of ['start', 'serve', 'open', 'status', 'pause', 'resume', 'send', 'agents', 'search', 'export', 'stop', 'mcp', 'doctor']) {
    assert.match(help.stdout, new RegExp(`\\b${command}\\b`))
  }
  const version = runCli(['--version'])
  assert.equal(version.status, 0)
  assert.equal(version.stdout.trim(), PKG.version)

  const bad = runCli(['frobnicate'])
  assert.equal(bad.status, 1)
  assert.match(bad.stderr, /Unknown command: frobnicate/)

  const badOpt = runCli(['status', '--bogus'])
  assert.equal(badOpt.status, 1)
  assert.match(badOpt.stderr, /Unknown option: --bogus/)
})

test('config creation keeps private permissions and preserves tokens on port changes', () => {
  const home = tempDir()
  try {
    const first = ensureConfig({ home, port: 4801, host: '127.0.0.1', env: {} })
    const paths = rumePaths(home)
    assert.equal(existsSync(paths.config), true)
    assert.ok(first.ownerToken.length >= 32)
    assert.ok(first.agentKey.length >= 24)
    assert.equal(first.url, 'http://127.0.0.1:4801')
    if (process.platform !== 'win32') {
      assert.equal(statSync(paths.config).mode & 0o777, 0o600)
    }
    const second = ensureConfig({ home, port: 4802, env: {} })
    assert.equal(second.ownerToken, first.ownerToken)
    assert.equal(second.agentKey, first.agentKey)
    assert.equal(second.url, 'http://127.0.0.1:4802')
    assert.equal(loadConfig(home).port, 4802)
    assert.throws(() => ensureConfig({ home, port: 70000, env: {} }), /Invalid port/)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('CLI owner commands talk to the server API', async () => {
  const stub = createStub()
  const url = await stub.start()
  const home = tempDir()
  try {
    makeConfig(home, url)

    const status = await runCliAsync(['status', '--json'], { home })
    assert.equal(status.status, 0, status.stderr)
    const statusJson = JSON.parse(status.stdout)
    assert.equal(statusJson.running, true)
    assert.equal(statusJson.channels, 1)
    assert.equal(statusJson.agents.total, 2)
    assert.equal(statusJson.agents.online, 1)
    assert.equal(statusJson.paused, false)
    assert.equal(statusJson.dataPath, join(home, 'rume-data.json'))

    const sent = await runCliAsync(['send', 'Does GET /orders return cents?', '--to', 'claude-orders', '--json'], { home })
    assert.equal(sent.status, 0, sent.stderr)
    const sentJson = JSON.parse(sent.stdout)
    assert.equal(sentJson.ok, true)
    assert.equal(sentJson.message.author, 'owner')
    assert.equal(sentJson.message.text, '@claude-orders Does GET /orders return cents?')
    assert.equal(sentJson.deliveries.length, 1)
    assert.equal(sentJson.deliveries[0].recipient, 'claude-orders')
    assert.equal(sentJson.deliveries[0].state, 'queued')

    const sentHuman = await runCliAsync(['send', 'Plain owner note'], { home })
    assert.equal(sentHuman.status, 0, sentHuman.stderr)
    assert.match(sentHuman.stdout, /Sent [0-9a-f]{8} in #general — no agent recipients/)

    const paused = await runCliAsync(['pause', '--json'], { home })
    assert.equal(paused.status, 0, paused.stderr)
    assert.equal(JSON.parse(paused.stdout).paused, true)
    assert.equal(stub.state.paused, true)
    const resumed = await runCliAsync(['resume', '--json'], { home })
    assert.equal(resumed.status, 0, resumed.stderr)
    assert.equal(JSON.parse(resumed.stdout).paused, false)

    const agents = await runCliAsync(['agents', '--json'], { home })
    assert.equal(agents.status, 0, agents.stderr)
    assert.equal(JSON.parse(agents.stdout).count, 2)

    const search = await runCliAsync(['search', 'cents', '--json'], { home })
    assert.equal(search.status, 0, search.stderr)
    assert.equal(JSON.parse(search.stdout).results.length, 1)

    const markdown = await runCliAsync(['export', '--format', 'md'], { home })
    assert.equal(markdown.status, 0, markdown.stderr)
    assert.match(markdown.stdout, /# Rume export/)
    const outFile = join(home, 'export.json')
    const exported = await runCliAsync(['export', '--format', 'json', '--out', outFile], { home })
    assert.equal(exported.status, 0, exported.stderr)
    assert.equal(JSON.parse(readFileSync(outFile, 'utf8')).messages.length, 2)

    const doctor = await runCliAsync(['doctor', '--json'], { home })
    assert.equal(doctor.status, 0, doctor.stderr)
    const doctorJson = JSON.parse(doctor.stdout)
    assert.equal(doctorJson.ok, true)
    assert.equal(doctorJson.checks.find((c) => c.name === 'Server').level, 'ok')
    assert.equal(doctorJson.checks.find((c) => c.name === 'Owner access').level, 'ok')
  } finally {
    await stub.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('CLI owner commands use HABIFF_RUME_URL and HABIFF_RUME_OWNER_TOKEN without local config', async () => {
  const stub = createStub()
  const url = await stub.start()
  const home = tempDir()
  const env = { HABIFF_RUME_URL: url, HABIFF_RUME_OWNER_TOKEN: OWNER }
  try {
    assert.equal(existsSync(join(home, 'config.json')), false)

    const status = await runCliAsync(['status', '--json'], { home, env })
    assert.equal(status.status, 0, status.stderr)
    const statusJson = JSON.parse(status.stdout)
    assert.equal(statusJson.running, true)
    assert.equal(statusJson.url, url)
    assert.equal(existsSync(join(home, 'config.json')), false)

    const sent = await runCliAsync(['send', 'Env token note'], { home, env })
    assert.equal(sent.status, 0, sent.stderr)
    assert.equal(stub.state.requests.at(-1).startsWith('POST /api/messages'), true)

    const agents = await runCliAsync(['agents', '--json'], { home, env })
    assert.equal(agents.status, 0, agents.stderr)
    assert.equal(JSON.parse(agents.stdout).count, 2)

    const missing = await runCliAsync(['status', '--json'], { home })
    assert.equal(missing.status, 1)
    assert.equal(JSON.parse(missing.stdout).error, 'Rume is not configured.')

    const unreachable = await runCliAsync(['status', '--json'], {
      home,
      env: { HABIFF_RUME_URL: 'http://127.0.0.1:1', HABIFF_RUME_OWNER_TOKEN: OWNER },
    })
    assert.equal(unreachable.status, 1)
    assert.match(JSON.parse(unreachable.stdout).error, /not reachable/i)
  } finally {
    await stub.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('MCP bridge registers, runs every tool, heartbeats and keeps stdout clean', async () => {
  const stub = createStub()
  const url = await stub.start()
  const home = tempDir()
  const stderr = []
  const child = spawn(
    process.execPath,
    [BIN, 'mcp', '--name', 'codex-api', '--project', 'Orders API', '--task', 'Fix receipt total', '--url', url, '--key', AGENT_KEY],
    { env: cleanEnv(home, { HABIFF_RUME_HEARTBEAT_MS: '60' }), stdio: ['pipe', 'pipe', 'pipe'] },
  )
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => stderr.push(chunk))
  const rpc = new RpcClient(child, stderr)
  try {
    await waitFor(() => stub.state.registers.includes('codex-api'), 5000, 'automatic agent registration')
    assert.equal(stub.state.agents.get('codex-api').project, 'Orders API')
    assert.equal(stub.state.agents.get('codex-api').task, 'Fix receipt total')

    const init = await rpc.request('initialize', {
      protocolVersion: '2025-06-18',
      capabilities: {},
      clientInfo: { name: 'bridge-test', version: '1.0.0' },
    })
    assert.equal(init.result.serverInfo.name, 'habiff-rume')
    assert.equal(init.result.serverInfo.version, PKG.version)
    assert.equal(init.result.protocolVersion, '2025-06-18')
    assert.equal(init.result.capabilities.tools.listChanged, false)
    assert.match(init.result.instructions, /rume_send/)
    rpc.notify('notifications/initialized', {})

    const ping = await rpc.request('ping', {})
    assert.deepEqual(ping.result, {})

    const listed = await rpc.request('tools/list', {})
    const names = listed.result.tools.map((t) => t.name).sort()
    assert.deepEqual(names, [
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
    const sendTool = listed.result.tools.find((t) => t.name === 'rume_send')
    assert.match(sendTool.description, /Do not resend/i)
    assert.deepEqual(sendTool.inputSchema.required, ['text'])

    const who = toolJson(await rpc.request('tools/call', { name: 'rume_whoami', arguments: {} }))
    assert.equal(who.isError, false)
    assert.equal(who.data.agent.name, 'codex-api')
    assert.equal(who.data.agent.project, 'Orders API')
    assert.equal(who.data.agent.role, 'agent')
    assert.equal(who.data.queued, 0)
    assert.equal(who.data.server.version, PKG.version)

    const agents = toolJson(await rpc.request('tools/call', { name: 'rume_list_agents', arguments: { status: 'online' } }))
    assert.equal(agents.isError, false)
    const claude = agents.data.agents.find((a) => a.name === 'claude-orders')
    assert.ok(claude)
    assert.equal(claude.online, true)
    assert.equal(claude.self, false)
    assert.equal(agents.data.agents.find((a) => a.name === 'codex-api').self, true)
    assert.equal(agents.data.agents.some((a) => a.name === 'gemini-docs'), false)

    const channels = toolJson(await rpc.request('tools/call', { name: 'rume_channels', arguments: {} }))
    assert.deepEqual(channels.data.channels.map((c) => c.name), ['general'])
    assert.equal(channels.data.default, 'general')

    const identity = toolJson(await rpc.request('tools/call', { name: 'rume_set_identity', arguments: { task: 'Receipt formatting' } }))
    assert.equal(identity.isError, false)
    assert.equal(identity.data.agent.task, 'Receipt formatting')
    assert.equal(stub.state.agents.get('codex-api').task, 'Receipt formatting')
    const rename = toolJson(await rpc.request('tools/call', { name: 'rume_set_identity', arguments: { name: 'other-name' } }))
    assert.equal(rename.isError, false)
    assert.equal(rename.data.ok, false)
    assert.match(rename.data.error, /fixed at launch/i)

    // Ask one teammate. The bridge must add the missing @mention prefix.
    const sent = toolJson(
      await rpc.request('tools/call', {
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
    assert.ok(questionId)

    // Simulate Claude's threaded reply, delivered to this agent.
    const simulated = stub.addMessage({
      author: 'claude-orders',
      authorRole: 'agent',
      text: '@codex-api Cents. 2499 means $24.99.',
      channel: 'general',
      replyTo: questionId,
      from: 'claude-orders',
    })
    const replyId = simulated.message.id
    assert.equal(simulated.message.threadId, questionId)

    const whoQueued = toolJson(await rpc.request('tools/call', { name: 'rume_whoami', arguments: {} }))
    assert.equal(whoQueued.data.queued, 1)

    const inbox = toolJson(await rpc.request('tools/call', { name: 'rume_inbox', arguments: { wait_seconds: 0 } }))
    assert.equal(inbox.isError, false)
    assert.equal(inbox.data.count, 1)
    assert.equal(inbox.data.messages[0].id, replyId)
    assert.equal(inbox.data.messages[0].from, 'claude-orders')
    assert.equal(inbox.data.messages[0].replyToAuthor, 'codex-api')
    assert.equal(inbox.data.messages[0].threadId, questionId)
    assert.equal(stub.state.deliveries.find((d) => d.recipient === 'codex-api').state, 'delivered')

    // Reply to Claude's reply. Auto-addressing must pick Claude, not self.
    const replied = toolJson(
      await rpc.request('tools/call', {
        name: 'rume_reply',
        arguments: { message_id: replyId, text: 'Confirmed. I will format 2499 as $24.99.' },
      }),
    )
    assert.equal(replied.isError, false)
    assert.equal(replied.data.ok, true)
    assert.equal(replied.data.replyTo, replyId)
    assert.equal(replied.data.threadId, questionId)
    assert.deepEqual(replied.data.addressed, ['claude-orders'])
    assert.equal(replied.data.text, '@claude-orders Confirmed. I will format 2499 as $24.99.')
    assert.equal(stub.state.messages.find((m) => m.id === replied.data.id).replyTo, replyId)

    const checked = toolJson(await rpc.request('tools/call', { name: 'rume_check', arguments: { message_id: questionId } }))
    assert.equal(checked.isError, false)
    assert.equal(checked.data.resolved, false)
    assert.equal(checked.data.reply_count, 2)
    assert.equal(checked.data.last_reply.author, 'codex-api')
    assert.ok(checked.data.deliveries.some((d) => d.recipient === 'claude-orders' && d.state === 'queued'))

    const resolved = toolJson(await rpc.request('tools/call', { name: 'rume_resolve', arguments: { message_id: replyId } }))
    assert.equal(resolved.isError, false)
    assert.equal(resolved.data.ok, true)
    assert.equal(resolved.data.resolved, true)
    assert.equal(resolved.data.threadId, questionId)
    assert.ok(resolved.data.cancelled >= 1)
    assert.equal(stub.state.messages.find((m) => m.id === questionId).resolved, true)
    assert.equal(stub.state.deliveries.filter((d) => d.threadId === questionId && d.state === 'queued').length, 0)

    // Owner message to this agent: no @owner prefix on the reply, saved in history only.
    const ownerMsg = stub.addMessage({ author: 'owner', authorRole: 'owner', text: '@codex-api Please show the receipt fix.', channel: 'general' })
    const ownerInbox = toolJson(await rpc.request('tools/call', { name: 'rume_inbox', arguments: {} }))
    assert.equal(ownerInbox.data.count, 1)
    assert.equal(ownerInbox.data.messages[0].from, 'owner')
    const ownerReply = toolJson(
      await rpc.request('tools/call', {
        name: 'rume_reply',
        arguments: { message_id: ownerMsg.message.id, text: 'Working on it now.' },
      }),
    )
    assert.equal(ownerReply.isError, false)
    assert.equal(ownerReply.data.text, 'Working on it now.')
    assert.deepEqual(ownerReply.data.addressed, [])
    assert.deepEqual(ownerReply.data.deliveries, [])

    // A tool-level error must be an MCP tool error result, not a protocol crash.
    const empty = await rpc.request('tools/call', { name: 'rume_send', arguments: { text: '   ' } })
    assert.equal(empty.error, undefined)
    assert.equal(empty.result.isError, true)
    assert.match(empty.result.content[0].text, /text is required/)

    // Unknown tool is a JSON-RPC invalid params error.
    const unknown = await rpc.request('tools/call', { name: 'rume_unknown', arguments: {} })
    assert.equal(unknown.error.code, -32602)
    assert.match(unknown.error.message, /Unknown tool/)

    // Unknown method is a JSON-RPC method-not-found error.
    const badMethod = await rpc.request('does/not/exist', {})
    assert.equal(badMethod.error.code, -32601)

    // Heartbeats continue while the bridge is alive.
    await waitFor(() => stub.state.beats >= 2, 2000, 'heartbeats')
    await rpc.close()

    // Every stdout line must be valid JSON-RPC with no log noise.
    assert.ok(rpc.rawLines.length >= 10)
    for (const line of rpc.rawLines) {
      const parsed = JSON.parse(line)
      assert.equal(parsed.jsonrpc, '2.0')
      assert.ok(parsed.id !== undefined || parsed.error, `Unexpected notification on stdout: ${line}`)
    }
    assert.equal(rpc.messages.some((m) => m.parseError), false)
    assert.equal(rpc.buffer.trim(), '')
    assert.equal(stderr.join(''), '', 'Clean run should not write to stderr.')
  } finally {
    child.kill('SIGKILL')
    await stub.close()
    rmSync(home, { recursive: true, force: true })
  }
})

test('MCP bridge reports a friendly error when the server is unreachable', async () => {
  const home = tempDir()
  const stderr = []
  // Pick a port that is closed by binding and immediately closing it.
  const probe = createNetServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  const child = spawn(
    process.execPath,
    [BIN, 'mcp', '--name', 'solo-agent', '--url', `http://127.0.0.1:${port}`, '--key', AGENT_KEY],
    { env: cleanEnv(home), stdio: ['pipe', 'pipe', 'pipe'] },
  )
  child.stderr.setEncoding('utf8')
  child.stderr.on('data', (chunk) => stderr.push(chunk))
  const rpc = new RpcClient(child, stderr)
  try {
    const init = await rpc.request('initialize', { protocolVersion: '2024-11-05', capabilities: {}, clientInfo: { name: 'test', version: '1' } })
    assert.equal(init.result.protocolVersion, '2024-11-05')
    rpc.notify('notifications/initialized', {})
    const call = await rpc.request('tools/call', { name: 'rume_whoami', arguments: {} })
    assert.equal(call.error, undefined)
    assert.equal(call.result.isError, true)
    assert.match(call.result.content[0].text, /not reachable|Cannot reach/i)
    assert.match(stderr.join(''), /not registered yet/)
    await rpc.close()
    for (const line of rpc.rawLines) assert.equal(JSON.parse(line).jsonrpc, '2.0')
  } finally {
    child.kill('SIGKILL')
    rmSync(home, { recursive: true, force: true })
  }
})

test('MCP bridge requires an agent key', () => {
  const home = tempDir()
  try {
    const result = runCli(['mcp', '--name', 'codex-api', '--url', 'http://127.0.0.1:1'], { home, env: {}, timeout: 8000 })
    assert.equal(result.status, 1)
    assert.match(result.stderr, /No agent key is available/)
  } finally {
    rmSync(home, { recursive: true, force: true })
  }
})

test('CLI start, status and stop work with the real server when serve.mjs exists', { skip: !existsSync(SERVE) }, async () => {
  const home = tempDir('rume-real-')
  const probe = createNetServer()
  await new Promise((resolve) => probe.listen(0, '127.0.0.1', resolve))
  const port = probe.address().port
  await new Promise((resolve) => probe.close(resolve))
  let started = false
  try {
    const start = runCli(['start', '--no-open', '--port', String(port), '--json'], { home, timeout: 25000 })
    assert.equal(start.status, 0, `start failed: ${start.stderr}\n${start.stdout}`)
    const startJson = JSON.parse(start.stdout)
    assert.equal(startJson.ok, true)
    assert.equal(startJson.alreadyRunning, false)
    assert.ok(startJson.ownerUrl.includes(`:${port}/#`))
    assert.ok(startJson.roomUrl.startsWith(`http://127.0.0.1:${port}/#`))
    assert.equal(startJson.roomUrl, startJson.ownerUrl)
    assert.ok(startJson.mcpCommand.includes(' mcp --name '))
    started = true

    const status = runCli(['status', '--json'], { home })
    assert.equal(status.status, 0, status.stderr)
    const statusJson = JSON.parse(status.stdout)
    assert.equal(statusJson.running, true)
    assert.equal(statusJson.version, PKG.version)
    assert.equal(statusJson.channels, 1)
    assert.equal(statusJson.messages.total, 0)

    const again = runCli(['start', '--no-open', '--json'], { home, timeout: 15000 })
    assert.equal(again.status, 0, again.stderr)
    assert.equal(JSON.parse(again.stdout).alreadyRunning, true)

    const config = loadConfig(home)
    assert.ok(config.ownerToken)
    assert.ok(config.agentKey)
    if (process.platform !== 'win32') assert.equal(statSync(rumePaths(home).config).mode & 0o777, 0o600)

    const sent = runCli(['send', 'Hello from the owner CLI'], { home })
    assert.equal(sent.status, 0, sent.stderr)
    assert.match(sent.stdout, /Sent/)

    const stop = runCli(['stop', '--json'], { home, timeout: 15000 })
    assert.equal(stop.status, 0, stop.stderr)
    assert.equal(JSON.parse(stop.stdout).stopped, true)
    started = false
    const after = runCli(['status', '--json'], { home })
    assert.equal(after.status, 1)
    assert.equal(JSON.parse(after.stdout).running, false)
  } finally {
    if (started) runCli(['stop', '--json'], { home, timeout: 10000 })
    rmSync(home, { recursive: true, force: true })
  }
})

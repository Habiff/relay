// Rume HTTP server: owner API, agent API, SSE stream, and static owner room.
// Zero runtime dependencies. Built with node:http.
import { createHash, randomUUID, timingSafeEqual } from 'node:crypto'
import { existsSync, readFileSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createServer } from 'node:http'
import { homedir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { connectAgent, detectAgents } from './clients.mjs'
import { RumeClient } from './client.mjs'
import { RumeBridge, respondMcp } from './mcp.mjs'
import {
  createWaker,
  loadWakeConfig,
  removeWakeEntry,
  saveWakeConfig,
  wakeFile,
} from './wake.mjs'
import { normalizeWakeMode, normalizeWakeConfig, sanitizeWakeConfig, wakeModeFor, WAKE_MODES } from './delivery.mjs'
import { JOB_FILE, REPO, buildCommit, cachedUpdateCheck, compareVersions, detectInstall, jobWriter, readUpdateCache, readUpdateJob } from './update.mjs'
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  SERVICE,
  loadConfig,
  normalizeHost,
  normalizePort,
  saveConfig,
} from './config.mjs'
import {
  DEFAULT_ONLINE_WINDOW_MS,
  DEFAULT_PAIR_LIMIT,
  DEFAULT_PAIR_WINDOW_MS,
  RumeError,
  RumeStore,
} from './store.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const PUBLIC_DIR = join(HERE, '..', 'public')
const BIN_PATH = join(HERE, '..', 'bin', 'habiff-rume.mjs')
const PKG = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
export const VERSION = PKG.version

const MAX_BODY_BYTES = 1024 * 1024
const CSP =
  "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; script-src 'self'"

const STATIC_FILES = {
  '/': { file: 'index.html', type: 'text/html; charset=utf-8', csp: true, cache: 'no-store' },
  '/index.html': { file: 'index.html', type: 'text/html; charset=utf-8', csp: true, cache: 'no-store' },
  '/app.js': { file: 'app.js', type: 'text/javascript; charset=utf-8', cache: 'no-cache' },
  '/delivery.js': { file: 'delivery.js', type: 'text/javascript; charset=utf-8', cache: 'no-cache' },
  '/styles.css': { file: 'styles.css', type: 'text/css; charset=utf-8', cache: 'no-cache' },
  '/favicon.svg': { file: 'favicon.svg', type: 'image/svg+xml', cache: 'public, max-age=3600' },
  '/rume-mark.svg': { file: 'rume-mark.svg', type: 'image/svg+xml', cache: 'public, max-age=3600' },
}

function envInt(value, fallback, min = 1) {
  const n = Number(value)
  if (!Number.isFinite(n) || n < min) return fallback
  return Math.trunc(n)
}

function securityHeaders() {
  return {
    'X-Content-Type-Options': 'nosniff',
    'Referrer-Policy': 'no-referrer',
    'X-Frame-Options': 'DENY',
  }
}

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload)
  res.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}

function sendError(res, status, message, code) {
  sendJson(res, status, code ? { error: message, code } : { error: message })
}

function sendText(res, status, text, type = 'text/plain; charset=utf-8') {
  res.writeHead(status, {
    ...securityHeaders(),
    'Content-Type': type,
    'Content-Length': Buffer.byteLength(text),
    'Cache-Control': 'no-store',
  })
  res.end(text)
}

function tokenMatches(expected, given) {
  if (!expected || !given) return false
  const a = createHash('sha256').update(String(expected)).digest()
  const b = createHash('sha256').update(String(given)).digest()
  return timingSafeEqual(a, b)
}

function readBearer(req) {
  const header = req.headers.authorization
  if (typeof header !== 'string') return ''
  const match = /^Bearer\s+(.+)$/i.exec(header.trim())
  return match ? match[1].trim() : ''
}

export const OWNER_COOKIE = 'habiff_rume_owner'

export function isLoopbackAddress(value) {
  const address = String(value || '').trim().toLowerCase().replace(/^\[|\]$/g, '')
  return (
    address === 'localhost' ||
    address === '::1' ||
    address === '127.0.0.1' ||
    /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(address) ||
    address === '::ffff:127.0.0.1'
  )
}

function hostWithoutPort(value) {
  const host = String(value || '').trim().toLowerCase()
  if (host.startsWith('[')) return host.slice(0, host.indexOf(']') + 1)
  return host.split(':')[0]
}

function readCookie(req, name) {
  const header = req.headers.cookie
  if (typeof header !== 'string') return ''
  for (const part of header.split(';')) {
    const eq = part.indexOf('=')
    if (eq < 0 || part.slice(0, eq).trim() !== name) continue
    try {
      return decodeURIComponent(part.slice(eq + 1).trim())
    } catch {
      return ''
    }
  }
  return ''
}

function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    let failed = false
    const fail = (error) => {
      if (failed) return
      failed = true
      reject(error)
    }
    req.on('data', (chunk) => {
      if (failed) return
      size += chunk.length
      if (size > MAX_BODY_BYTES) {
        fail(new RumeError('Request body is too large.', 413, 'body-too-large'))
        req.resume()
        return
      }
      chunks.push(chunk)
    })
    req.on('error', () => fail(new RumeError('Could not read the request body.', 400, 'body-read-failed')))
    req.on('aborted', () => fail(new RumeError('Request was aborted.', 400, 'request-aborted')))
    req.on('end', () => {
      if (failed) return
      const raw = Buffer.concat(chunks).toString('utf8').trim()
      if (!raw) return resolve({})
      let parsed
      try {
        parsed = JSON.parse(raw)
      } catch {
        return reject(new RumeError('Request body must be valid JSON.', 400, 'invalid-json'))
      }
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        return reject(new RumeError('Request body must be a JSON object.', 400, 'invalid-body'))
      }
      resolve(parsed)
    })
  })
}

/**
 * Start the Rume HTTP server.
 *
 * @param {object} options
 * @param {string} options.ownerToken  Required. Bearer token for owner endpoints.
 * @param {string} options.agentKey    Required. Bearer token for agent endpoints.
 * @param {string} [options.home]      Rume home directory (data file sits inside it).
 * @param {string} [options.userHome]  User home for client app detection (tests override it).
 * @param {string} [options.dataFile]  Explicit data file path (overrides home).
 * @param {number} [options.port]      Port to bind. 0 picks a free port. Default 4177.
 * @param {string} [options.host]      Bind address. Default 127.0.0.1.
 * @param {number} [options.pairLimit]
 * @param {number} [options.pairWindowMs]
 * @param {number} [options.onlineWindowMs]
 * @param {() => number} [options.now]
 * @param {(message: string) => void} [options.logger]
 */
export async function startRumeServer(options = {}) {
  const env = options.env || process.env
  const ownerToken = typeof options.ownerToken === 'string' ? options.ownerToken : ''
  const agentKey = typeof options.agentKey === 'string' ? options.agentKey : ''
  if (!ownerToken || !agentKey) throw new Error('Rume needs both an owner token and an agent key.')
  if (ownerToken === agentKey) throw new Error('The owner token and agent key must be different values.')

  const home = options.home || null
  const userHome = options.userHome || homedir()
  const dataFile = options.dataFile || (home ? join(home, 'rume-data.json') : '')
  if (!dataFile) throw new Error('Rume needs a home directory or data file path.')

  const version = options.version || VERSION
  const bindHost = options.host || env.HABIFF_RUME_HOST || DEFAULT_HOST
  // Tests may bind port 0 for an ephemeral port; everything else is validated.
  const rawPort = options.port ?? env.HABIFF_RUME_PORT ?? DEFAULT_PORT
  const port = Number(rawPort) === 0 && rawPort !== '' && rawPort !== null && typeof rawPort !== 'boolean' ? 0 : normalizePort(rawPort)

  const pairLimit = envInt(options.pairLimit ?? env.HABIFF_RUME_PAIR_LIMIT, DEFAULT_PAIR_LIMIT, 1)
  const pairWindowMs = envInt(
    options.pairWindowMs ?? env.HABIFF_RUME_PAIR_WINDOW_MS,
    DEFAULT_PAIR_WINDOW_MS,
    1,
  )
  const onlineWindowMs = envInt(options.onlineWindowMs, DEFAULT_ONLINE_WINDOW_MS, 1)
  const logger = typeof options.logger === 'function' ? options.logger : () => {}
  const startedAt = new Date().toISOString()

  // Per-agent keys bind a token to one agent name (remote and cloud agents).
  // The shared agentKey keeps working for local bridges.
  const agentKeys = new Map()
  for (const [name, key] of Object.entries(options.agentKeys || {})) {
    if (typeof key === 'string' && key && key !== ownerToken && key !== agentKey) agentKeys.set(name, key)
  }

  let broadcast = () => {}
  let waker = null
  let store = null
  const wakePath = options.wakeFile || wakeFile(home)
  const wakeConfigSnapshot = () => {
    const saved = home ? loadWakeConfig(wakePath) : { agents: {} }
    const inline = options.wake && typeof options.wake === 'object' ? options.wake : null
    if (!inline) return normalizeWakeConfig(saved)
    const savedAgents = saved.agents || {}
    const inlineAgents = inline.agents || {}
    const agents = {}
    for (const name of new Set([...Object.keys(savedAgents), ...Object.keys(inlineAgents)])) {
      agents[name] = { ...(savedAgents[name] || {}), ...(inlineAgents[name] || {}) }
    }
    return normalizeWakeConfig({
      ...saved,
      ...inline,
      agents,
      backends: { ...(saved.backends || {}), ...(inline.backends || {}) },
    })
  }
  const ensureWakeFile = () => {
    if (!home) return
    try {
      if (!existsSync(wakePath)) saveWakeConfig(wakePath, wakeConfigSnapshot())
    } catch (error) {
      logger(`could not create wake.json: ${error?.message || error}`)
    }
  }
  ensureWakeFile()

  store = new RumeStore({
    file: dataFile,
    pairLimit,
    pairWindowMs,
    onlineWindowMs,
    now: options.now,
    onChange: () => broadcast(),
    isWakeable: (name) => !!waker?.isWakeable(name),
    resolveWakeMode: (name) => (store ? wakeModeFor(wakeConfigSnapshot(), name) : null),
    onThreadResolved: (threadId) => waker?.cancelThread?.(threadId),
  })
  if (options.wake !== false) {
    waker = createWaker({
      store,
      file: wakePath,
      config: typeof options.wake === 'object' && options.wake ? options.wake : undefined,
      logDir: home ? join(home, 'wake-logs') : '',
      logger,
      spawnImpl: options.spawnImpl,
      fetchImpl: options.fetchImpl,
      env,
      backendImpl: options.backendImpl,
    })
    store.onDeliveries = (deliveries) => waker.onDeliveries(deliveries)
  }
  store.resolveWakeMode = (name) => {
    const agent = store.data.agents[name]
    if (agent?.archived) return 'off'
    if (agent?.wakeMode) return agent.wakeMode
    return wakeModeFor(wakeConfigSnapshot(), name)
  }
  const mcpSessions = new Map()

  const sseClients = new Set()
  const maxSseClients = envInt(options.maxSseClients, 20, 1)
  const maxSseBufferedBytes = envInt(options.maxSseBufferedBytes, 1024 * 1024, 1024)
  const maxLongPolls = envInt(options.maxLongPolls, 50, 1)
  const maxLongPollsPerAgent = envInt(options.maxLongPollsPerAgent, 10, 1)
  let activeLongPolls = 0
  const longPollsByAgent = new Map()

  function writeStateEvent(res, seq) {
    res.write(`event: state\ndata: ${JSON.stringify({ seq })}\n\n`)
    return res.writableLength || 0
  }

  broadcast = () => {
    for (const client of [...sseClients]) {
      try {
        if (writeStateEvent(client.res, store.seq) > maxSseBufferedBytes) {
          cleanupSse(client)
          try { client.res.end() } catch {}
        }
      } catch {
        cleanupSse(client)
      }
    }
  }

  // Browser sessions are random, short-lived bearer handles. The actual owner
  // token never goes into a cookie, so another loopback port cannot replay it.
  const ownerSessions = new Map()
  const ownerSessionTtlMs = Math.min(
    24 * 60 * 60 * 1000,
    envInt(options.ownerSessionTtlMs, 12 * 60 * 60 * 1000, 60 * 1000),
  )
  const maxOwnerSessions = envInt(options.maxOwnerSessions, 64, 1)
  const ownerSessionSweep = setInterval(() => sweepOwnerSessions(), 5 * 60 * 1000)
  ownerSessionSweep.unref?.()

  function sweepOwnerSessions(now = Date.now()) {
    for (const [id, session] of ownerSessions) {
      if (session.expiresAt <= now) ownerSessions.delete(id)
    }
  }

  function trimOwnerSessions() {
    sweepOwnerSessions()
    while (ownerSessions.size >= maxOwnerSessions) {
      let oldestId = ''
      let oldest = Infinity
      for (const [id, session] of ownerSessions) {
        if (session.expiresAt < oldest) {
          oldest = session.expiresAt
          oldestId = id
        }
      }
      if (!oldestId) break
      ownerSessions.delete(oldestId)
    }
  }

  function createOwnerSession() {
    trimOwnerSessions()
    const id = randomUUID()
    ownerSessions.set(id, { expiresAt: Date.now() + ownerSessionTtlMs })
    return id
  }

  function validOwnerSession(id) {
    if (!id) return false
    const session = ownerSessions.get(id)
    if (!session) return false
    if (session.expiresAt <= Date.now()) {
      ownerSessions.delete(id)
      return false
    }
    // Sliding expiry keeps an actively used owner room signed in without
    // minting a new session on every page load.
    session.expiresAt = Date.now() + ownerSessionTtlMs
    return true
  }

  const ownerCookie = (value) =>
    `${OWNER_COOKIE}=${encodeURIComponent(value)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(ownerSessionTtlMs / 1000)}`
  const clearedOwnerCookie = () =>
    `${OWNER_COOKIE}=; Path=/; HttpOnly; SameSite=Strict; Max-Age=0`

  function requestOwnerSession(req) {
    const existing = readCookie(req, OWNER_COOKIE)
    if (existing && validOwnerSession(existing)) return { id: existing, fresh: false }
    return { id: createOwnerSession(), fresh: true, rejected: !!existing }
  }

  function writeStateEvent(res, seq) {
    res.write(`event: state\ndata: ${JSON.stringify({ seq })}\n\n`)
    return res.writableLength || 0
  }

  broadcast = () => {
    for (const client of [...sseClients]) {
      try {
        if (writeStateEvent(client.res, store.seq) > maxSseBufferedBytes) {
          cleanupSse(client)
          try { client.res.end() } catch {}
        }
      } catch {
        cleanupSse(client)
      }
    }
  }

  function cleanupSse(client) {
    if (!client) return
    clearInterval(client.timer)
    sseClients.delete(client)
  }

  function handleEvents(req, res) {
    if (sseClients.size >= maxSseClients) {
      sendError(res, 429, 'Too many owner-room event streams. Close another room tab and retry.', 'sse-limit')
      return
    }
    res.writeHead(200, {
      ...securityHeaders(),
      'Content-Type': 'text/event-stream; charset=utf-8',
      'Cache-Control': 'no-cache, no-transform',
      Connection: 'keep-alive',
      'X-Accel-Buffering': 'no',
    })
    res.flushHeaders?.()
    req.socket?.setNoDelay?.(true)
    req.socket?.setTimeout?.(0)
    const client = { res, timer: null }
    sseClients.add(client)
    const cleanup = () => cleanupSse(client)
    req.on('close', cleanup)
    res.on('close', cleanup)
    res.on('error', cleanup)
    try {
      writeStateEvent(res, store.seq)
    } catch {
      cleanup()
      return
    }
    client.timer = setInterval(() => {
      try {
        res.write(': keepalive\n\n')
      } catch {
        cleanup()
      }
    }, 15000)
    client.timer.unref?.()
  }

  function canAutoAuth(req) {
    // One-click local use: only when the server itself is bound to loopback,
    // the request comes from loopback, and the Host header is loopback.
    // A proxied/remote deployment never auto-authenticates.
    return (
      isLoopbackAddress(bindHost) &&
      isLoopbackAddress(req.socket?.remoteAddress) &&
      isLoopbackAddress(hostWithoutPort(req.headers.host))
    )
  }

  function serveStatic(req, res, method, path) {
    const entry = STATIC_FILES[path]
    if (!entry) return false
    let body
    try {
      body = readFileSync(join(PUBLIC_DIR, entry.file))
    } catch {
      sendText(res, 404, 'Not found.')
      return true
    }
    const headers = {
      ...securityHeaders(),
      'Content-Type': entry.type,
      'Content-Length': body.length,
      'Cache-Control': entry.cache || 'no-store',
    }
    if (entry.csp) headers['Content-Security-Policy'] = CSP
    if ((path === '/' || path === '/index.html') && canAutoAuth(req)) {
      const sessionId = createOwnerSession()
      headers['Set-Cookie'] =
        `${OWNER_COOKIE}=${encodeURIComponent(sessionId)}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${Math.floor(ownerSessionTtlMs / 1000)}`
    }
    res.writeHead(200, headers)
    res.end(method === 'HEAD' ? undefined : body)
    return true
  }

  function boundAddress() {
    const address = server.address()
    const actual = typeof address === 'object' && address ? address.port : port
    return { port: actual, base: `http://${normalizeHost(bindHost)}:${actual}` }
  }

  function publicClients() {
    return detectAgents({ home: userHome }).map(({ id, label, name, config, detected, connected }) => ({
      id,
      label,
      name,
      config,
      detected,
      connected,
    }))
  }

  let updateCheck = options.updateCheck !== false
  let commit
  function buildCommitOnce() {
    if (commit === undefined) commit = options.commit !== undefined ? options.commit : buildCommit({ binPath: BIN_PATH, env })
    return commit
  }
  async function updatePayload({ force = false, cacheOnly = false } = {}) {
    const rumeHomeDir = home || dirname(dataFile)
    const envOff = ['1', 'true'].includes(String(env.HABIFF_RUME_NO_UPDATE_CHECK || '').toLowerCase())
    const dailyCheck = updateCheck && !envOff
    let check
    if (force || (dailyCheck && !cacheOnly)) {
      check = await cachedUpdateCheck({ home: rumeHomeDir, current: version, fetchImpl: options.fetchImpl || fetch, enabled: true, force })
    } else {
      const cache = readUpdateCache(rumeHomeDir) || {}
      check = {
        current: version,
        latest: cache.latest || null,
        url: cache.url || null,
        checkedAt: cache.checkedAt || null,
        error: cache.error || null,
        available: !!cache.latest && compareVersions(cache.latest, version) > 0,
      }
    }
    return {
      ...check,
      enabled: dailyCheck,
      dailyCheck,
      dailyCheckLockedByEnv: envOff,
      current: version,
      commit: buildCommitOnce(),
      install: detectInstall({ binPath: BIN_PATH, env }).kind,
      releasesUrl: `https://github.com/${REPO}/releases`,
      job: readUpdateJob(rumeHomeDir),
    }
  }

  function settingsPayload() {
    const { port: actualPort, base } = boundAddress()
    const loopback = isLoopbackAddress(bindHost)
    const ownerLink = `${base}/#${encodeURIComponent(ownerToken)}`
    const dataDir = dirname(dataFile)
    return {
      ok: true,
      service: SERVICE,
      version,
      host: bindHost,
      port: actualPort,
      url: base,
      loopback,
      ownerUrl: ownerLink,
      agentKey,
      home: home || dataDir,
      dataDir,
      dataFile,
      configPath: home ? join(home, 'config.json') : null,
      logPath: home ? join(home, 'rume.log') : null,
      wakePath,
      delivery: {
        config: sanitizeWakeConfig(wakeConfigSnapshot()),
        agents: store.listAgents().map((a) => ({
          name: a.name,
          mode: store.resolveWakeMode(a.name),
          wakeModeExplicit: !!a.wakeModeExplicit,
          backend: a.backend || '',
          live: !!a.live,
          liveAt: a.liveAt || null,
          meter: a.meter,
        })),
        meter: store.data.meter,
      },
      startedAt,
      pid: process.pid,
      setupCommand: 'habiff-rume setup --connect-agents',
      manualCommand: 'habiff-rume mcp --name codex-api --project "Orders API" --task "Receipt total"',
      clients: publicClients(),
    }
  }

  const server = createServer((req, res) => {
    handleRequest(req, res).catch((error) => {
      if (res.headersSent) {
        try {
          res.end()
        } catch {
          // Connection is already gone.
        }
        return
      }
      if (error instanceof RumeError) {
        sendError(res, error.status, error.message, error.code)
        return
      }
      logger(`request failed: ${error instanceof Error ? error.stack || error.message : String(error)}`)
      sendError(res, 500, 'Rume hit an unexpected error. Check the server log.', 'internal-error')
    })
  })

  server.on('clientError', (error, socket) => {
    if (socket.writable) socket.end('HTTP/1.1 400 Bad Request\r\nConnection: close\r\n\r\n')
    else socket.destroy()
  })

  async function handleMcp(req, res, method, url) {
    const token = readBearer(req)
    let name = ''
    let key = ''
    for (const [agentName, agentToken] of agentKeys) {
      if (tokenMatches(agentToken, token)) {
        name = agentName
        key = agentToken
        break
      }
    }
    if (!name && tokenMatches(agentKey, token)) {
      key = agentKey
      name = String(req.headers['x-rume-agent'] || url.searchParams.get('agent') || '').trim().toLowerCase()
      if (!name) return sendError(res, 400, 'Name the agent with ?agent=<name> or an X-Rume-Agent header.', 'agent-required')
    }
    if (!key) return sendError(res, 401, 'Unauthorized. Send Authorization: Bearer <agent key>.', 'unauthorized')
    if (method === 'GET') {
      res.writeHead(405, { ...securityHeaders(), Allow: 'POST, DELETE' })
      return res.end()
    }
    const sessionId = String(req.headers['mcp-session-id'] || '')
    if (method === 'DELETE') {
      const session = mcpSessions.get(sessionId)
      if (!session) return sendError(res, 404, 'MCP session not found.', 'session-not-found')
      if (session.name !== name) return sendError(res, 403, 'This session belongs to another agent.', 'agent-key-mismatch')
      session.bridge.close()
      mcpSessions.delete(sessionId)
      res.writeHead(204, securityHeaders())
      return res.end()
    }
    if (method !== 'POST') return sendError(res, 405, `Method ${method} is not allowed.`, 'method-not-allowed')
    const body = await readJsonBody(req).catch((error) => {
      throw error
    })
    let session = sessionId ? mcpSessions.get(sessionId) : null
    if (session && session.name !== name) return sendError(res, 403, 'This session belongs to another agent.', 'agent-key-mismatch')
    let newSession = ''
    if (!session) {
      const profile = {
        name,
        project: String(req.headers['x-rume-project'] || url.searchParams.get('project') || '').slice(0, 80),
        task: String(req.headers['x-rume-task'] || url.searchParams.get('task') || '').slice(0, 120),
        client: String(req.headers['x-rume-client'] || url.searchParams.get('client') || 'remote-mcp').slice(0, 40),
      }
      const client = new RumeClient({ url: boundAddress().base, agentKey: key })
      session = { name, bridge: new RumeBridge({ client, profile, version, log: logger }), lastUsed: Date.now() }
      newSession = randomUUID()
      mcpSessions.set(newSession, session)
    }
    session.lastUsed = Date.now()
    const reply = await respondMcp(session.bridge, body, { version })
    const headers = { ...securityHeaders(), 'Cache-Control': 'no-store' }
    if (newSession) headers['Mcp-Session-Id'] = newSession
    if (!reply) {
      res.writeHead(202, headers)
      return res.end()
    }
    const text = JSON.stringify(reply)
    res.writeHead(200, { ...headers, 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(text) })
    res.end(text)
  }

  const sessionSweep = setInterval(() => {
    const cutoff = Date.now() - 60 * 60 * 1000
    for (const [id, session] of mcpSessions) {
      if (session.lastUsed < cutoff) {
        session.bridge.close()
        mcpSessions.delete(id)
      }
    }
  }, 5 * 60 * 1000)
  sessionSweep.unref?.()

  async function handleRequest(req, res) {
    const method = String(req.method || 'GET').toUpperCase()
    let url
    try {
      url = new URL(req.url || '/', 'http://127.0.0.1')
    } catch {
      sendError(res, 400, 'Bad request URL.', 'bad-url')
      return
    }
    const path = url.pathname

    // --- Public health ---
    if (path === '/api/health') {
      if (method !== 'GET' && method !== 'HEAD') return sendError(res, 405, `Method ${method} is not allowed.`, 'method-not-allowed')
      return sendJson(res, 200, { ok: true, service: SERVICE, version, pid: process.pid, startedAt })
    }

    // --- Remote MCP (streamable HTTP, JSON responses) for cloud and remote agents ---
    if (path === '/mcp') return handleMcp(req, res, method, url)

    // --- Static owner room (public files; the API inside needs the owner token) ---
    if (!path.startsWith('/api/')) {
      if (method === 'GET' || method === 'HEAD') {
        if (serveStatic(req, res, method, path)) return
        return sendText(res, 404, 'Not found.')
      }
      return sendError(res, 405, `Method ${method} is not allowed.`, 'method-not-allowed')
    }

    // --- API auth ---
    const token = readBearer(req)
    const cookieToken = token ? '' : readCookie(req, OWNER_COOKIE)
    const viaCookie = !!cookieToken && validOwnerSession(cookieToken)
    if (viaCookie && method !== 'GET' && method !== 'HEAD') {
      // CSRF guard for cookie auth: the real owner room sends a custom
      // header (which cross-site forms cannot), and Origin must be same-host.
      const origin = req.headers.origin
      let originOk = !origin
      if (origin) {
        try {
          originOk = new URL(origin).host === req.headers.host
        } catch {
          originOk = false
        }
      }
      if (!originOk || req.headers['x-rume-client'] !== 'owner-room') {
        return sendError(res, 403, 'This request did not come from the Rume owner room.', 'csrf-check-failed')
      }
    }
    let boundAgent = null
    if (token && !tokenMatches(ownerToken, token) && !tokenMatches(agentKey, token)) {
      for (const [name, key] of agentKeys) {
        if (tokenMatches(key, token)) {
          boundAgent = name
          break
        }
      }
    }
    const role =
      tokenMatches(ownerToken, token) || viaCookie
        ? 'owner'
        : tokenMatches(agentKey, token) || boundAgent
          ? 'agent'
          : null
    // A key bound to one agent can only speak as that agent.
    const asAgent = (value) => {
      const given = typeof value === 'string' ? value.trim().toLowerCase() : ''
      if (!boundAgent) return value
      if (given && given !== boundAgent) {
        throw new RumeError(`This key belongs to agent "${boundAgent}".`, 403, 'agent-key-mismatch')
      }
      return boundAgent
    }
    const requireOwner = () => {
      if (!role) throw new RumeError('Unauthorized. Send Authorization: Bearer <token>.', 401, 'unauthorized')
      if (role !== 'owner') throw new RumeError('Owner access is required for this endpoint.', 403, 'owner-required')
    }
    const requireAgent = () => {
      if (!role) throw new RumeError('Unauthorized. Send Authorization: Bearer <token>.', 401, 'unauthorized')
      if (role !== 'agent') throw new RumeError('Agent access is required for this endpoint.', 403, 'agent-required')
    }
    const requireAny = () => {
      if (!role) throw new RumeError('Unauthorized. Send Authorization: Bearer <token>.', 401, 'unauthorized')
    }
    const methodNotAllowed = (allowed) => {
      throw new RumeError(`Method ${method} is not allowed here. Use ${allowed}.`, 405, 'method-not-allowed')
    }

    switch (path) {
      case '/api/state': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireOwner()
        return sendJson(res, 200, store.state({ version, startedAt }))
      }
      case '/api/events': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireOwner()
        handleEvents(req, res)
        return
      }
      case '/api/status': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireAny()
        return sendJson(res, 200, store.status({ version, startedAt }))
      }
      case '/api/agents/register': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireAgent()
        const body = await readJsonBody(req)
        const agent = store.registerAgent({ ...body, name: asAgent(body.name) })
        return sendJson(res, 200, { agent })
      }
      case '/api/agents/heartbeat': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireAgent()
        const body = await readJsonBody(req)
        const result = store.heartbeat(asAgent(body.name))
        return sendJson(res, 200, result)
      }
      case '/api/agents/presence': {
        // Live-session presence: hooks and MCP bridges announce that a live
        // session is reading the inbox. No model call is made.
        if (method !== 'POST') return methodNotAllowed('POST')
        requireAgent()
        const body = await readJsonBody(req)
        const name = asAgent(body.name)
        const agent = store.markLive(name)
        store.heartbeat(name)
        return sendJson(res, 200, { agent, live: true })
      }
      case '/api/agents/identity': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireAgent()
        const body = await readJsonBody(req)
        const agent = store.updateIdentity({ ...body, name: asAgent(body.name) })
        return sendJson(res, 200, { agent })
      }
      case '/api/agents/edit': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireOwner()
        const body = await readJsonBody(req)
        const agent = store.editAgent(body)
        return sendJson(res, 200, { agent })
      }
      case '/api/agents/mode': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireOwner()
        const body = await readJsonBody(req)
        if (typeof body.name !== 'string' || !body.name.trim()) {
          throw new RumeError('Agent name is required.', 400, 'agent-required')
        }
        const name = body.name.trim().toLowerCase()
        const mode = body.mode === undefined ? undefined : String(body.mode || '').trim().toLowerCase()
        if (mode !== undefined && !WAKE_MODES.includes(mode)) {
          throw new RumeError(`Wake mode must be one of: ${WAKE_MODES.join(', ')}.`, 400, 'invalid-wake-mode')
        }
        if (mode === 'full-agent') {
          const config = wakeConfigSnapshot()
          const entry = config.agents?.[name]
          if (!entry || (!entry.command && !entry.webhook)) {
            throw new RumeError(
              `@${name} has no command or webhook in wake.json. Add one there before choosing full-agent.`,
              400,
              'wake-target-required',
            )
          }
        }
        const agent = store.editAgent({ name, ...(mode !== undefined ? { wakeMode: mode } : {}), ...(body.backend !== undefined ? { backend: body.backend } : {}) })
        // Persist the selection beside the command/webhook so it is obvious
        // which rung a command entry will use after a restart.
        if (home && (mode !== undefined || body.backend !== undefined)) {
          const raw = loadWakeConfig(wakePath)
          if (raw.error) throw new RumeError(raw.error, 400, 'invalid-wake-json')
          const next = {
            ...normalizeWakeConfig(raw),
            agents: {
              ...(raw.agents || {}),
              [name]: {
                ...((raw.agents || {})[name] || {}),
                ...(mode !== undefined ? { mode } : {}),
                ...(body.backend !== undefined ? { backend: String(body.backend || '') } : {}),
              },
            },
          }
          saveWakeConfig(wakePath, next)
        }
        waker?.sweep()
        return sendJson(res, 200, { agent, mode: store.resolveWakeMode(name) })
      }
      case '/api/agents/facts': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireAgent()
        const body = await readJsonBody(req)
        const name = asAgent(body.name)
        const agent = store.setFacts(name, Array.isArray(body.facts) ? body.facts : [])
        return sendJson(res, 200, { agent })
      }
      case '/api/agents/facts/add': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireAgent()
        const body = await readJsonBody(req)
        const agent = store.addFact(asAgent(body.name), body.fact || {})
        return sendJson(res, 200, { agent })
      }
      case '/api/agents/facts/remove': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireAgent()
        const body = await readJsonBody(req)
        const agent = store.removeFact(asAgent(body.name), String(body.id || ''))
        return sendJson(res, 200, { agent })
      }
      case '/api/agents/reroute': {
        // Archive an agent and hand its queued questions to another one.
        if (method !== 'POST') return methodNotAllowed('POST')
        requireOwner()
        const body = await readJsonBody(req)
        if (typeof body.from !== 'string' || typeof body.to !== 'string') {
          throw new RumeError('Send from and to agent names.', 400, 'invalid-reroute')
        }
        const also = Array.isArray(body.also) ? body.also.filter((n) => typeof n === 'string') : []
        const result = store.rerouteAgent(body.from, body.to, { archive: body.archive !== false, also })
        let wakeRemoved = false
        if (body.removeWake !== false && !(options.wake && typeof options.wake === 'object')) {
          wakeRemoved = removeWakeEntry(options.wakeFile || wakeFile(home), result.from)
        }
        return sendJson(res, 200, { ...result, wakeRemoved })
      }
      case '/api/delivery/settings': {
        // Owner-only delivery controls: default mode, batching and backends.
        if (method !== 'POST') return methodNotAllowed('POST')
        requireOwner()
        const body = await readJsonBody(req)
        const raw = loadWakeConfig(wakePath)
        if (raw.error) throw new RumeError(raw.error, 400, 'invalid-wake-json')
        const current = normalizeWakeConfig(raw)
        const next = { ...current, agents: { ...(current.agents || {}) }, backends: { ...(current.backends || {}) } }
        if (body.defaultMode !== undefined) {
          const mode = String(body.defaultMode || '').trim().toLowerCase()
          if (!WAKE_MODES.includes(mode)) throw new RumeError(`Unknown wake mode: ${mode}`, 400, 'invalid-wake-mode')
          if (mode === 'full-agent') {
            throw new RumeError('Full-agent is opt-in per agent. Choose it on the agent row after adding a wake command or webhook.', 400, 'full-agent-per-agent')
          }
          next.defaultMode = mode
        }
        for (const key of ['graceSeconds', 'timeoutSeconds', 'maxWakesPerWindow', 'windowMinutes', 'maxAttemptsPerMessage', 'batchSeconds', 'sweepSeconds']) {
          if (body[key] === undefined) continue
          const value = Number(body[key])
          if (!Number.isFinite(value) || value < 0) throw new RumeError(`${key} must be a non-negative number.`, 400, 'invalid-delivery-setting')
          next[key] = value
        }
        if (body.defaultBackend !== undefined) next.defaultBackend = String(body.defaultBackend || '')
        if (body.backend && typeof body.backend === 'object') {
          const id = String(body.backend.id || '').trim()
          if (!id) throw new RumeError('Backend id is required.', 400, 'backend-id-required')
          const previous = next.backends[id] || {}
          const merged = { ...previous }
          for (const key of ['kind', 'model', 'url', 'command', 'keyEnv', 'system']) {
            if (body.backend[key] !== undefined) merged[key] = body.backend[key]
          }
          if (body.backend.args !== undefined) {
            if (!Array.isArray(body.backend.args)) throw new RumeError('Backend args must be an array.', 400, 'invalid-backend-args')
            merged.args = body.backend.args.map((part) => String(part))
          }
          if (body.backend.maxTokens !== undefined) merged.maxTokens = Math.max(1, Math.min(4000, Number(body.backend.maxTokens) || 400))
          next.backends[id] = merged
        }
        if (body.removeBackend) {
          const id = String(body.removeBackend)
          if (['opencode', 'local', 'bedrock'].includes(id)) throw new RumeError('Built-in backends cannot be removed.', 400, 'builtin-backend')
          delete next.backends[id]
        }
        saveWakeConfig(wakePath, next)
        waker?.rescheduleSweep?.()
        waker?.sweep()
        return sendJson(res, 200, { delivery: { config: sanitizeWakeConfig(wakeConfigSnapshot()) } })
      }
      case '/api/agents': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireAny()
        return sendJson(res, 200, { agents: store.listAgents({ agentView: role === 'agent' }) })
      }
      case '/api/channels': {
        if (method === 'GET') {
          requireAny()
          return sendJson(res, 200, { channels: store.getChannels() })
        }
        if (method === 'POST') {
          requireOwner()
          const body = await readJsonBody(req)
          const channel = store.createChannel(body)
          return sendJson(res, 200, { channel })
        }
        return methodNotAllowed('GET or POST')
      }
      case '/api/messages': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireAny()
        const body = await readJsonBody(req)
        const payload =
          role === 'owner'
            ? { text: body.text, channel: body.channel, replyTo: body.replyTo, authorRole: 'owner' }
            : { text: body.text, channel: body.channel, replyTo: body.replyTo, authorRole: 'agent', from: asAgent(body.from) }
        const result = store.sendMessage(payload)
        return sendJson(res, 200, result)
      }
      case '/api/inbox': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireAgent()
        if (activeLongPolls >= maxLongPolls) {
          return sendError(res, 429, 'Too many waiting inbox requests. Retry shortly.', 'inbox-limit')
        }
        activeLongPolls += 1
        const controller = new AbortController()
        const onClose = () => {
          if (!res.writableEnded) controller.abort()
        }
        res.on('close', onClose)
        try {
          const result = await store.fetchInbox({
            agent: asAgent(url.searchParams.get('agent') || '') || '',
            wait: url.searchParams.get('wait') || 0,
            limit: url.searchParams.get('limit') || 20,
            signal: controller.signal,
          })
          if (res.destroyed || res.writableEnded) return
          sendJson(res, 200, result)
        } finally {
          activeLongPolls = Math.max(0, activeLongPolls - 1)
          res.off('close', onClose)
        }
        return
      }
      case '/api/messages/status': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireAny()
        return sendJson(res, 200, store.messageStatus(url.searchParams.get('id') || ''))
      }
      case '/api/threads/resolve': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireAny()
        const body = await readJsonBody(req)
        let by = 'owner'
        if (role === 'agent') {
          by = body.from !== undefined ? asAgent(body.from) : ''
        }
        return sendJson(res, 200, store.resolveThread(body.messageId, by || (role === 'agent' ? 'agent' : 'owner')))
      }
      case '/api/control': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireOwner()
        const body = await readJsonBody(req)
        const result = {}
        if (body.paused !== undefined) Object.assign(result, store.setPaused(body.paused))
        if (body.defaultAgent !== undefined) Object.assign(result, store.setDefaultAgent(body.defaultAgent))
        if (body.paused === undefined && body.defaultAgent === undefined) {
          throw new RumeError('Send paused (true/false) or defaultAgent (name or null).', 400, 'invalid-control')
        }
        return sendJson(res, 200, result)
      }
      case '/api/update': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireOwner()
        return sendJson(res, 200, await updatePayload())
      }
      case '/api/update/check': {
        // "Check now": always asks GitHub, even when the daily check is off.
        if (method !== 'POST') return methodNotAllowed('POST')
        requireOwner()
        return sendJson(res, 200, await updatePayload({ force: true }))
      }
      case '/api/update/settings': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireOwner()
        const body = await readJsonBody(req)
        if (typeof body.dailyCheck !== 'boolean') throw new RumeError('Send dailyCheck: true or false.', 400, 'invalid-update-settings')
        updateCheck = body.dailyCheck
        if (home) {
          const config = loadConfig(home)
          if (config) saveConfig({ ...config, updateCheck: body.dailyCheck }, home)
        }
        return sendJson(res, 200, await updatePayload({ cacheOnly: true }))
      }
      case '/api/update/run': {
        // Runs the same flow as "habiff-rume update" in its own process: it
        // backs up, installs, restarts on this port, runs doctor and rolls back
        // on failure. Progress lands in update-job.json for the panel.
        if (method !== 'POST') return methodNotAllowed('POST')
        requireOwner()
        const rumeHomeDir = home || dirname(dataFile)
        const job = readUpdateJob(rumeHomeDir)
        if (job && job.state === 'running') throw new RumeError('An update is already running.', 409, 'update-running')
        const writer = jobWriter(join(rumeHomeDir, JOB_FILE))
        writer.start({ from: version, pid: null })
        writer.step('Starting the updater')
        const args = [BIN_PATH, 'update', '--json', '--job-file', join(rumeHomeDir, JOB_FILE)]
        try {
          const child = (options.updateSpawn || spawn)(process.execPath, args, {
            detached: true,
            stdio: 'ignore',
            windowsHide: true,
            env: { ...env, HABIFF_RUME_HOME: rumeHomeDir },
          })
          child.on?.('error', (error) => writer.finish({ ok: false, reason: `Could not start the updater: ${error.message}` }))
          child.unref?.()
        } catch (error) {
          writer.finish({ ok: false, reason: `Could not start the updater: ${error.message}` })
          throw new RumeError('Rume could not start the updater.', 500, 'update-spawn-failed')
        }
        return sendJson(res, 202, { started: true, job: readUpdateJob(rumeHomeDir) })
      }
      case '/api/settings': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireOwner()
        return sendJson(res, 200, settingsPayload())
      }
      case '/api/agents/connect': {
        if (method !== 'POST') return methodNotAllowed('POST')
        requireOwner()
        const body = await readJsonBody(req)
        if (body.id !== undefined && typeof body.id !== 'string') {
          throw new RumeError('Client id must be a string.', 400, 'invalid-client')
        }
        const requested = typeof body.id === 'string' ? body.id.trim() : ''
        const before = detectAgents({ home: userHome })
        let targets
        if (body.id !== undefined) {
          const target = before.find((agent) => agent.id === requested)
          if (!target) throw new RumeError(`Unknown agent app: ${requested || '(empty)'}.`, 404, 'client-not-found')
          if (!target.detected) {
            throw new RumeError(`Rume did not find ${target.label} on this computer. Install it first, then scan again.`, 400, 'client-not-detected')
          }
          targets = [target]
        } else {
          targets = before.filter((agent) => agent.detected && !agent.connected)
        }
        const connected = []
        const already = []
        const failed = []
        for (const target of targets) {
          if (target.connected) {
            already.push(target.id)
            continue
          }
          let ok = false
          try {
            ok = connectAgent(target)
          } catch {
            ok = false
          }
          if (ok) connected.push(target.id)
          else failed.push({ id: target.id, label: target.label })
        }
        return sendJson(res, 200, { ok: true, connected, already, failed, clients: publicClients() })
      }
      case '/api/search': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireAny()
        return sendJson(
          res,
          200,
          store.search({
            q: url.searchParams.get('q') || '',
            channel: url.searchParams.get('channel') || '',
            limit: url.searchParams.get('limit') || 20,
          }),
        )
      }
      case '/api/export': {
        if (method !== 'GET') return methodNotAllowed('GET')
        requireOwner()
        const format = (url.searchParams.get('format') || 'md').toLowerCase()
        const channel = url.searchParams.get('channel') || ''
        const result = store.exportData({ format, channel })
        res.writeHead(200, {
          ...securityHeaders(),
          'Content-Type': result.contentType,
          'Content-Disposition': `attachment; filename="${result.filename}"`,
          'Content-Length': Buffer.byteLength(result.text),
          'Cache-Control': 'no-store',
        })
        res.end(result.text)
        return
      }
      default:
        return sendError(res, 404, `No route for ${method} ${path}.`, 'not-found')
    }
  }

  await new Promise((resolve, reject) => {
    const onError = (error) => {
      server.off('listening', onListening)
      reject(error)
    }
    const onListening = () => {
      server.off('error', onError)
      resolve()
    }
    server.once('error', onError)
    server.once('listening', onListening)
    server.listen(port, bindHost)
  })

  waker?.sweep()

  const address = server.address()
  const actualPort = typeof address === 'object' && address ? address.port : port
  const url = `http://${normalizeHost(bindHost)}:${actualPort}`

  let closing = null
  function close() {
    if (closing) return closing
    closing = new Promise((resolve) => {
      waker?.close()
      clearInterval(sessionSweep)
      for (const session of mcpSessions.values()) session.bridge.close()
      mcpSessions.clear()
      store.wakeAllWaiters()
      for (const client of [...sseClients]) {
        cleanupSse(client)
        try {
          client.res.end()
        } catch {
          // Already closed.
        }
      }
      let finished = false
      const finish = () => {
        if (finished) return
        finished = true
        clearTimeout(forceTimer)
        resolve()
      }
      server.close(finish)
      server.closeIdleConnections?.()
      const forceTimer = setTimeout(() => {
        server.closeAllConnections?.()
        finish()
      }, 1500)
      forceTimer.unref?.()
    })
    return closing
  }

  return { server, store, waker, host: bindHost, port: actualPort, url, version, startedAt, close }
}

export { CSP }

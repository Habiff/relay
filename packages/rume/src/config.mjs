// Configuration and local paths for Rume.
// One directory per OS user keeps config, the data file, logs and the pid together.
import { randomBytes } from 'node:crypto'
import { chmodSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'

export const DEFAULT_PORT = 4177
export const DEFAULT_HOST = '127.0.0.1'
export const SERVICE = 'habiff-rume'
export const CONFIG_VERSION = 1

export function rumeHome(env = process.env) {
  const raw = env.HABIFF_RUME_HOME || env.RUME_HOME
  return raw ? resolve(raw) : join(homedir(), '.habiff-rume')
}

export function rumePaths(home = rumeHome()) {
  return {
    home,
    config: join(home, 'config.json'),
    data: join(home, 'rume-data.json'),
    pid: join(home, 'rume.pid'),
    log: join(home, 'rume.log'),
  }
}

export function newToken(bytes = 32) {
  return randomBytes(bytes).toString('base64url')
}

export function normalizeHost(host) {
  const value = String(host || DEFAULT_HOST).trim()
  if (!value) return DEFAULT_HOST
  if (value === '0.0.0.0') return '127.0.0.1'
  if (value === '::' || value === '[::]') return '[::1]'
  if (value.includes(':') && !value.startsWith('[')) return `[${value}]`
  return value
}

export function buildUrl(host = DEFAULT_HOST, port = DEFAULT_PORT) {
  return `http://${normalizeHost(host)}:${Number(port)}`
}

export function normalizePort(port, fallback = DEFAULT_PORT) {
  const n = Number(port ?? fallback)
  if (!Number.isInteger(n) || n < 1 || n > 65535) {
    throw new Error(`Invalid port: ${port}. Use a number from 1 to 65535.`)
  }
  return n
}

export function parseBoolean(value, fallback = false) {
  if (value === undefined || value === null || value === '') return fallback
  if (typeof value === 'boolean') return value
  return ['1', 'true', 'yes', 'on'].includes(String(value).toLowerCase())
}

/** Read config.json. Returns null when it is missing or unreadable. */
export function loadConfig(home = rumeHome()) {
  const { config: file } = rumePaths(home)
  if (!existsSync(file)) return null
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8'))
    if (!raw || typeof raw !== 'object') return null
    return raw
  } catch {
    return null
  }
}

/** Write config.json atomically with owner-only permissions. */
export function saveConfig(config, home = rumeHome()) {
  const { home: dir, config: file } = rumePaths(home)
  mkdirSync(dir, { recursive: true, mode: 0o700 })
  const next = {
    version: CONFIG_VERSION,
    host: config.host || DEFAULT_HOST,
    port: normalizePort(config.port),
    url: config.url || buildUrl(config.host || DEFAULT_HOST, config.port || DEFAULT_PORT),
    ownerToken: config.ownerToken || newToken(32),
    agentKey: config.agentKey || newToken(24),
    dataDir: config.dataDir || dir,
    ...(config.agentKeys && typeof config.agentKeys === 'object' && Object.keys(config.agentKeys).length
      ? { agentKeys: { ...config.agentKeys } }
      : {}),
    ...(config.updateCheck === false ? { updateCheck: false } : {}),
    createdAt: config.createdAt || new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  }
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 })
  try {
    chmodSync(tmp, 0o600)
  } catch {
    // Windows does not use POSIX mode bits.
  }
  renameSync(tmp, file)
  return next
}

/**
 * Ensure a usable local config. Existing tokens are kept unless explicit
 * overrides are supplied. Port/host changes rebuild the URL.
 */
export function ensureConfig({ home = rumeHome(), port, host, env = process.env } = {}) {
  const existing = loadConfig(home) || {}
  const nextPort =
    port !== undefined ? normalizePort(port) : normalizePort(existing.port ?? env.HABIFF_RUME_PORT ?? DEFAULT_PORT)
  const nextHost = host || existing.host || env.HABIFF_RUME_HOST || DEFAULT_HOST
  const sameAddress = existing.url && existing.port === nextPort && existing.host === nextHost
  const dataDir = existing.dataDir || home
  return saveConfig(
    {
      ...existing,
      host: nextHost,
      port: nextPort,
      url: sameAddress && existing.url ? existing.url : buildUrl(nextHost, nextPort),
      ownerToken: existing.ownerToken || env.HABIFF_RUME_OWNER_TOKEN || newToken(32),
      agentKey: existing.agentKey || env.HABIFF_RUME_AGENT_KEY || newToken(24),
      dataDir,
      createdAt: existing.createdAt || new Date().toISOString(),
    },
    home,
  )
}

/** Config fields safe to show in diagnostics. Never includes tokens. */
export function publicConfig(config, home = rumeHome()) {
  const paths = rumePaths(home)
  if (!config) return { exists: false, configPath: paths.config, dataPath: paths.data }
  return {
    exists: true,
    version: config.version || CONFIG_VERSION,
    host: config.host,
    port: config.port,
    url: config.url,
    dataDir: config.dataDir || home,
    configPath: paths.config,
    dataPath: existingPath(config, paths),
  }
}

export function existingPath(config, paths) {
  return config?.dataDir ? join(config.dataDir, 'rume-data.json') : paths.data
}

export function ownerUrl(config) {
  return `${config.url.replace(/\/$/, '')}/#${encodeURIComponent(config.ownerToken)}`
}

export function isLoopbackHost(host) {
  const value = String(host || '').trim().toLowerCase().replace(/^\[|\]$/g, '')
  return value === 'localhost' || value === '::1' || /^127\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(value)
}

/**
 * The address a person should open. On this computer (loopback) that is the
 * plain address — the server signs the browser in automatically, so nobody
 * pastes a token. Remote/tunnel use still needs the private owner link.
 */
export function roomUrl(config) {
  return isLoopbackHost(config.host) ? `${config.url.replace(/\/$/, '')}/` : ownerUrl(config)
}

/** Resolve connection settings for the MCP bridge and CLI owner calls. */
export function resolveConnection({ home = rumeHome(), env = process.env, flags = {} } = {}) {
  const config = loadConfig(home) || {}
  const url = (flags.url || env.HABIFF_RUME_URL || config.url || buildUrl(DEFAULT_HOST, DEFAULT_PORT)).replace(
    /\/+$/,
    '',
  )
  const ownerToken = flags.ownerToken || env.HABIFF_RUME_OWNER_TOKEN || config.ownerToken || ''
  const agentKey = flags.key || env.HABIFF_RUME_KEY || config.agentKey || ''
  return { url, ownerToken, agentKey, config, home }
}

export const NAME_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/
export const RESERVED_NAMES = new Set(['owner', 'team', 'all', 'null', 'undefined', 'none', 'nan'])

export function validateAgentName(name) {
  if (typeof name !== 'string' || !name) throw new Error('Agent name is required. Use --name <slug>.')
  if (name.length > 40) throw new Error('Agent name must be 40 characters or fewer.')
  if (!NAME_PATTERN.test(name)) {
    throw new Error('Agent name must use lowercase letters, numbers and single hyphens. Example: codex-api.')
  }
  if (RESERVED_NAMES.has(name)) throw new Error(`The name "${name}" is reserved. Choose another --name.`)
  return name
}

export function validateChannelName(name) {
  if (typeof name !== 'string' || !name) throw new Error('Channel name is required.')
  if (name.length > 40) throw new Error('Channel name must be 40 characters or fewer.')
  if (!NAME_PATTERN.test(name)) {
    throw new Error('Channel name must use lowercase letters, numbers and single hyphens.')
  }
  return name
}

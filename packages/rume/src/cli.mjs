// Habiff Rume CLI. Zero runtime dependencies; Node.js >= 22.20.
import { spawn, spawnSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import {
  accessSync,
  chmodSync,
  closeSync,
  constants as fsConstants,
  existsSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs'
import { homedir } from 'node:os'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { RumeApiError, RumeClient } from './client.mjs'
import {
  DEFAULT_HOST,
  DEFAULT_PORT,
  buildUrl,
  ensureConfig,
  existingPath,
  loadConfig,
  newToken,
  normalizePort,
  isLoopbackHost,
  ownerUrl,
  roomUrl,
  parseBoolean,
  publicConfig,
  rumeHome,
  rumePaths,
  saveConfig,
  resolveConnection,
  validateAgentName,
  validateChannelName,
} from './config.mjs'
import {
  connectAgent as sharedConnectAgent,
  detectAgents as sharedDetectAgents,
  resolveMcpInvocation,
} from './clients.mjs'
import { friendlyError, startMcp } from './mcp.mjs'
import { hookSnippet, runHook } from './hooks.mjs'
import { childProcessEnv } from './backends.mjs'
import { jobWriter, readUpdateJob, runUpdate } from './update.mjs'

const HERE = dirname(fileURLToPath(import.meta.url))
const SERVE_PATH = join(HERE, 'serve.mjs')
const BIN_PATH = join(HERE, '..', 'bin', 'habiff-rume.mjs')
const PKG = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'))
export const VERSION = PKG.version

const c = {
  dim: (s) => paint('2', s),
  bold: (s) => paint('1', s),
  orange: (s) => paint('38;5;209', s),
  green: (s) => paint('32', s),
  red: (s) => paint('31', s),
  yellow: (s) => paint('33', s),
  cyan: (s) => paint('36', s),
}
function paint(code, s) {
  if (!process.stdout.isTTY || process.env.NO_COLOR) return String(s)
  return `\x1b[${code}m${s}\x1b[0m`
}

const out = (line = '') => process.stdout.write(line + '\n')
const jsonOut = (value) => process.stdout.write(JSON.stringify(value, null, 2) + '\n')
const sleep = (ms) => new Promise((r) => setTimeout(r, ms))

export const HELP = `Rume ${VERSION} — local chat for coding agents

Usage:
  habiff-rume <command> [options]

Commands:
  start       Start Rume in the background and open the owner room
  setup       One-time setup: desktop shortcut, start Rume, open the room
  serve       Run the Rume server in the foreground
  open        Open the owner room (starts Rume if needed)
  status      Show server state, agents, channels and pause state
  pause       Save new messages without delivering them to agents
  resume      Resume agent delivery
  send        Send a message as the owner
  agents      List connected agents
  search      Search message history
  export      Export history as JSON or Markdown
  stop        Stop the background server; keep all data
  mcp         Run the MCP stdio bridge for one coding agent
  doctor      Check Node, config, server, data and MCP readiness

Common options:
  -h, --help        Show this help
  -v, --version     Show the version
  --json            Machine-readable output (where supported)

Start options:
  --port <n>        Port number (default ${DEFAULT_PORT})
  --host <host>     Bind address (default ${DEFAULT_HOST})
  --no-open         Do not open a browser

Send options:
  --to <name>       Mention an agent (or team) in the message
  --channel <name>  Channel slug (default general)
  --reply-to <id>   Reply in a thread

MCP options:
  --name <slug>     Stable agent address, e.g. codex-api
  --project <text>  Short project label shown to the owner and teammates
  --task <text>     Short current task label
  --private         Hide project and task from other agents
  --channel <name>  Default channel (default general)
  --url <url>       Rume server URL (default from config)
  --key <key>       Agent key (default from config or HABIFF_RUME_KEY)

Environment:
  HABIFF_RUME_HOME       Config, data and log directory (default ~/.habiff-rume)
  HABIFF_RUME_URL        Server URL for MCP or owner commands
  HABIFF_RUME_KEY        Agent key for MCP
  HABIFF_RUME_OWNER_TOKEN  Owner token for owner commands
  HABIFF_RUME_AGENT      Default agent name for MCP
  HABIFF_RUME_PROJECT    Default project label
  HABIFF_RUME_TASK       Default task label
  HABIFF_RUME_CHANNEL    Default channel
  NO_COLOR                Disable colors

Reachability (agents answer even when idle):
  hook prompt|stop|wait --name <n>   Client hooks that hand queued messages to the agent
  hook snippet --client claude|codex --name <n>   Print hook settings to paste
  mcp --push claude-channel          Push messages into Claude Code (channels preview)
  route --default <name|none>        Where owner messages with no @mention go
  key create|revoke|list <name>      Per-agent keys for remote and cloud agents
  update [--check] [--from <tgz|installer|bundle|branch>]
                                     Back up, install the latest release, restart, roll back if doctor fails
                                     (also from the owner room: Settings > Updates, with Check now, Update and the daily check toggle)
  archive <agent> --to <agent> [--also a,b]
                                     Archive an agent, drop it from wake.json, re-send its queued questions to another agent
  wake.json (in the Rume home)       Commands or webhooks that wake an idle agent

Setup options:
  --connect-agents  Also add Rume to detected Claude Code / Codex / Gemini / Cursor configs
  --no-shortcut     Skip creating the desktop shortcut
  --no-open         Do not open a browser

Examples:
  habiff-rume setup
  habiff-rume start
  habiff-rume mcp --name codex-api --project "Orders API" --task "Receipt total"
  habiff-rume send "@claude-orders Does GET /orders return cents?" --to claude-orders
  habiff-rume export --format md --out rume-history.md

Docs: https://github.com/Habiff/rume
`

function parse(argv, { booleans = [], values = [] } = {}) {
  const positionals = []
  const options = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (arg === '--') {
      positionals.push(...argv.slice(i + 1))
      break
    }
    if (arg === '-h' || arg === '--help') {
      options.help = true
      continue
    }
    if (arg.startsWith('--')) {
      let key = arg.slice(2)
      let value
      const eq = key.indexOf('=')
      if (eq >= 0) {
        value = key.slice(eq + 1)
        key = key.slice(0, eq)
      }
      if (booleans.includes(key)) {
        if (value !== undefined) throw new Error(`Option --${key} does not take a value.`)
        options[key] = true
      } else if (values.includes(key)) {
        if (value === undefined) {
          value = argv[++i]
          if (value === undefined) throw new Error(`Option --${key} needs a value.`)
        }
        options[key] = value
      } else {
        throw new Error(`Unknown option: --${key}`)
      }
      continue
    }
    if (arg.startsWith('-') && arg.length > 1) throw new Error(`Unknown option: ${arg}`)
    positionals.push(arg)
  }
  return { positionals, options }
}

function slugify(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 40)
}

function shellQuote(value) {
  if (/^[a-zA-Z0-9_./:@%+=,-]+$/.test(value)) return value
  return `"${String(value).replace(/(["\\])/g, '\\$1')}"`
}

function hasMention(text, name) {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[\\s(])@${escaped}(?=$|[\\s.,!?;:)])`, 'i').test(text || '')
}

function withMention(text, to) {
  const names = String(to || '')
    .split(/[,\s]+/)
    .map((s) => s.trim().replace(/^@+/, '').toLowerCase())
    .filter(Boolean)
  const missing = names.filter((name) => !hasMention(text, name))
  if (!missing.length) return text
  return `${missing.map((name) => `@${name}`).join(' ')} ${text}`.trim()
}

function ownerClient(config, env = process.env) {
  return new RumeClient({
    url: env.HABIFF_RUME_URL || config.url,
    ownerToken: env.HABIFF_RUME_OWNER_TOKEN || config.ownerToken,
    agentKey: config.agentKey || '',
    verifyIdentity: true,
  })
}

async function healthOf(url, token) {
  const client = new RumeClient({ url, token: token || 'unused' })
  try {
    const health = await client.health()
    return health && health.ok ? health : null
  } catch {
    return null
  }
}

// Owner commands must not send the owner token to whatever answers on the
// configured port. The server proves it holds the owner token via an
// HMAC challenge; a false proof stops the request before credentials go out.
async function verifiedRume(url, ownerToken, { timeoutMs = 10000 } = {}) {
  const client = new RumeClient({ url, ownerToken, verifyIdentity: true })
  try {
    await client.verifyOwnerIdentity()
    return client
  } catch (error) {
    if (error instanceof RumeApiError) throw error
    throw new RumeApiError('Could not verify the Rume server identity.', { code: 'identity-failed' })
  }
}

async function verifiedHealth(url, ownerToken) {
  const client = await verifiedRume(url, ownerToken, { timeoutMs: 3000 })
  const health = await client.health()
  return health && health.ok ? health : null
}

function readLogTail(path, bytes = 1600) {
  try {
    const text = readFileSync(path, 'utf8')
    return text.slice(-bytes).trim()
  } catch {
    return ''
  }
}

function openInBrowser(url) {
  try {
    let command
    let args
    if (process.platform === 'darwin') {
      command = 'open'
      args = [url]
    } else if (process.platform === 'win32') {
      command = 'cmd.exe'
      args = ['/c', 'start', '', url]
    } else {
      command = 'xdg-open'
      args = [url]
    }
    const child = spawn(command, args, { detached: true, stdio: 'ignore', windowsHide: true })
    child.on('error', () => {})
    child.unref()
    return true
  } catch {
    return false
  }
}

async function waitForHealth(url, { timeoutMs = 9000, childState, ownerToken } = {}) {
  if (!ownerToken) throw new Error('An owner token is required to verify a started Rume server.')
  const started = Date.now()
  let lastError = null
  while (Date.now() - started < timeoutMs) {
    if (childState?.exit) {
      throw new Error(
        `The Rume server exited before it was ready (code ${childState.exit.code ?? 'unknown'}).`,
      )
    }
    try {
      const health = await verifiedHealth(url, ownerToken)
      if (health && health.ok && health.service === 'habiff-rume') return health
      lastError = new Error('Another service answered on this port.')
    } catch (error) {
      lastError = error
    }
    await sleep(150)
  }
  throw new Error(`Rume did not become ready at ${url}. ${lastError?.message || ''}`.trim())
}

/**
 * Ensure Rume is running. Starts serve.mjs detached when health is absent.
 * Returns the config used by the running server plus whether we started it.
 */
async function ensureServer({ home, port, host, env = process.env } = {}) {
  if (!existsSync(SERVE_PATH)) throw new Error(`The Rume server file is missing: ${SERVE_PATH}`)
  if (!existsSync(BIN_PATH)) throw new Error(`The Rume launcher is missing: ${BIN_PATH}`)
  let config = ensureConfig({ home, port, host, env })
  const paths = rumePaths(home)
  mkdirSync(paths.home, { recursive: true, mode: 0o700 })

  let existing = null
  try {
    existing = await verifiedHealth(config.url, config.ownerToken)
  } catch {
    existing = null
  }
  if (existing && existing.service === 'habiff-rume') {
    const fresh = loadConfig(home)
    if (fresh?.ownerToken) config = { ...config, ...fresh }
    return { config, started: false, health: existing, paths }
  }

  // If an earlier config points at a different port and is alive, the caller asked for a new address.
  const logFd = openSync(paths.log, 'a', 0o600)
  try {
    chmodSync(paths.log, 0o600)
  } catch {
    // Not meaningful on Windows.
  }
  const envForServer = childProcessEnv(env, {
    HABIFF_RUME_HOME: home,
    HABIFF_RUME_PORT: String(config.port),
    HABIFF_RUME_HOST: config.host,
  })
  // The server itself needs its credentials, but no unrelated parent secret.
  envForServer.HABIFF_RUME_OWNER_TOKEN = config.ownerToken
  envForServer.HABIFF_RUME_AGENT_KEY = config.agentKey
  let child
  try {
    child = spawn(process.execPath, [SERVE_PATH, '--port', String(config.port), '--host', config.host], {
      detached: true,
      stdio: ['ignore', logFd, logFd],
      env: envForServer,
      windowsHide: true,
    })
  } finally {
    closeSync(logFd)
  }
  const childState = { exit: null, error: null }
  child.once('exit', (code, signal) => {
    childState.exit = { code, signal }
  })
  child.once('error', (error) => {
    childState.error = error
  })

  try {
    const health = await waitForHealth(config.url, { childState, ownerToken: config.ownerToken })
    const fresh = loadConfig(home)
    if (fresh?.ownerToken) config = { ...config, ...fresh }
    child.unref()
    return { config, started: true, health, paths }
  } catch (error) {
    if (childState.error) {
      throw new Error(`Could not start Rume: ${childState.error.message}`)
    }
    try {
      if (child.pid && !childState.exit) child.kill('SIGTERM')
    } catch {
      // Ignore cleanup errors.
    }
    const tail = readLogTail(paths.log)
    const detail = tail ? `\nLast lines from ${paths.log}:\n${tail}` : `\nLog: ${paths.log}`
    throw new Error(`${error.message}${detail}`)
  }
}

function launcherPath() {
  const configured = process.env.HABIFF_RUME_LAUNCHER
  return configured && existsSync(configured) ? configured : ''
}

function commandInvocation(args) {
  return resolveMcpInvocation(args)
}

function mcpServerEntry(args) {
  return commandInvocation(args)
}

function windowsShortcutSpec({ launcher, invocation, workingDirectory }) {
  const cmdLauncher = !!launcher && /\.(cmd|bat)$/i.test(launcher)
  return {
    target: cmdLauncher ? process.env.ComSpec || 'cmd.exe' : launcher || invocation.command,
    arguments: cmdLauncher
      ? ['/d', '/c', launcher, 'open']
      : launcher
        ? ['open']
        : invocation.args,
    workingDirectory,
  }
}

function shellCommand(args) {
  const invocation = commandInvocation(args)
  return [invocation.command, ...invocation.args].map(shellQuote).join(' ')
}

function defaultMcpExample() {
  const folder = basename(process.cwd()) || 'project'
  const slug = (slugify(folder).slice(0, 30).replace(/-+$/, '') || 'agent') + '-agent'
  return shellCommand(['mcp', '--name', slug, '--project', folder, '--task', 'Describe your task'])
}

function printStarted(config, { started, home, json }) {
  const room = roomUrl(config)
  const local = isLoopbackHost(config.host)
  const dataPath = existingPath(config, rumePaths(home))
  const mcpCommand = defaultMcpExample()
  if (json) {
    jsonOut({
      ok: true,
      alreadyRunning: !started,
      url: config.url,
      ownerUrl: ownerUrl(config),
      roomUrl: room,
      dataPath,
      configPath: rumePaths(home).config,
      logPath: rumePaths(home).log,
      mcpCommand,
    })
    return
  }
  out(c.bold(started ? 'Rume is running.' : 'Rume is already running.'))
  out(`  ${c.dim('Room')}     ${c.orange(room)}`)
  out(`  ${c.dim('Data')}     ${dataPath}`)
  out(`  ${c.dim('Connect')}  ${mcpCommand}`)
  out(`  ${c.dim('Help')}     habiff-rume --help`)
  out(c.dim(local ? 'This private owner link signs this browser in. Keep the link private; anyone with it can read and send messages.' : 'Keep the owner link private. Anyone with it can read and send messages.'))
}

async function cmdStart(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, {
    booleans: ['no-open', 'json'],
    values: ['port', 'host'],
  })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const { config, started } = await ensureServer({ home, port: options.port, host: options.host, env })
  if (!options['no-open']) openInBrowser(roomUrl(config))
  printStarted(config, { started, home, json: !!options.json })
}

async function cmdServe(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { values: ['port', 'host'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  if (!existsSync(SERVE_PATH)) throw new Error(`The Rume server file is missing: ${SERVE_PATH}`)
  const config = ensureConfig({ home, port: options.port, host: options.host, env })
  const envForServer = childProcessEnv(env, {
    HABIFF_RUME_HOME: home,
    HABIFF_RUME_PORT: String(config.port),
    HABIFF_RUME_HOST: config.host,
  })
  envForServer.HABIFF_RUME_OWNER_TOKEN = config.ownerToken
  envForServer.HABIFF_RUME_AGENT_KEY = config.agentKey
  const child = spawn(process.execPath, [SERVE_PATH, '--port', String(config.port), '--host', config.host], {
    stdio: 'inherit',
    env: envForServer,
    windowsHide: false,
  })
  const forward = (signal) => {
    try {
      child.kill(signal)
    } catch {
      // Already gone.
    }
  }
  process.once('SIGINT', () => forward('SIGINT'))
  process.once('SIGTERM', () => forward('SIGTERM'))
  const code = await new Promise((resolveExit) => {
    child.once('exit', (exitCode, signal) => {
      resolveExit(exitCode ?? (signal ? 1 : 0))
    })
    child.once('error', (error) => {
      process.stderr.write(`Error: ${error.message}\n`)
      resolveExit(1)
    })
  })
  return code
}

async function cmdOpen(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['no-open', 'json'], values: ['port', 'host'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const { config, started } = await ensureServer({ home, port: options.port, host: options.host, env })
  // Re-verify immediately before opening the owner URL: the token must never be
  // handed to a different process that took over the port after startup.
  await verifiedHealth(config.url, config.ownerToken)
  if (!options['no-open']) openInBrowser(roomUrl(config))
  printStarted(config, { started, home, json: !!options.json })
}

function requireConfig(home, env = process.env) {
  const stored = loadConfig(home)
  const url = env.HABIFF_RUME_URL || stored?.url
  const ownerToken = env.HABIFF_RUME_OWNER_TOKEN || stored?.ownerToken
  if (!stored && !(url && ownerToken)) {
    throw new Error(
      `Rume is not configured in ${home}. Run "habiff-rume start" to create the first room, or set HABIFF_RUME_URL and HABIFF_RUME_OWNER_TOKEN.`,
    )
  }
  if (!url || !ownerToken) {
    throw new Error(`Rume config is incomplete in ${rumePaths(home).config}. Run "habiff-rume start".`)
  }
  return { ...(stored || {}), url, ownerToken, agentKey: stored?.agentKey || '' }
}

function connectionHint(error) {
  if (error instanceof RumeApiError && error.code === 'network') {
    return 'Rume is not reachable. Run "habiff-rume start" and check the URL.'
  }
  return error instanceof Error ? error.message : String(error)
}

// ---------------------------------------------------------------------------
// One-time setup: shortcut + start + open + optional agent onboarding
// ---------------------------------------------------------------------------

export function desktopEntry({ nodePath, binPath }) {
  return [
    '[Desktop Entry]',
    'Type=Application',
    'Name=Rume',
    'Comment=One room. Every agent.',
    `Exec="${nodePath}" "${binPath}" open`,
    'Terminal=false',
    'Categories=Development;',
    '',
  ].join('\n')
}

export function commandScript({ nodePath, binPath }) {
  return `#!/bin/sh\nexec "${nodePath}" "${binPath}" open\n`
}

function createShortcut() {
  const desktop = join(homedir(), 'Desktop')
  mkdirSync(desktop, { recursive: true })
  const launcher = launcherPath()
  const invocation = commandInvocation(['open'])
  if (process.platform === 'win32') {
    const target = join(desktop, 'Rume.lnk')
    const spec = windowsShortcutSpec({
      target,
      launcher,
      invocation,
      workingDirectory: homedir(),
    })
    const ps = [
      `$s = (New-Object -ComObject WScript.Shell).CreateShortcut('${target.replace(/'/g, "''")}')`,
      `$s.TargetPath = '${spec.target.replace(/'/g, "''")}'`,
      `$s.Arguments = '${spec.arguments.join(' ').replace(/'/g, "''")}'`,
      `$s.WorkingDirectory = '${spec.workingDirectory.replace(/'/g, "''")}'`,
      `$s.Description = 'Rume — one room for every agent'`,
      '$s.Save()',
    ].join('; ')
    const result = spawnSync('powershell.exe', ['-NoProfile', '-NonInteractive', '-Command', ps], {
      encoding: 'utf8',
      windowsHide: true,
    })
    if (result.status !== 0) throw new Error(`Could not create the desktop shortcut: ${(result.stderr || '').trim()}`)
    return target
  }
  if (process.platform === 'darwin') {
    const target = join(desktop, 'Rume.command')
    const script = launcher
      ? `#!/bin/sh\nexec ${shellQuote(invocation.command)} ${invocation.args.map(shellQuote).join(' ')}\n`
      : commandScript({ nodePath: process.execPath, binPath: BIN_PATH })
    writeFileSync(target, script, { mode: 0o755 })
    chmodSync(target, 0o755)
    return target
  }
  const target = join(desktop, 'Rume.desktop')
  const entry = launcher
    ? ['[Desktop Entry]', 'Type=Application', 'Name=Rume', 'Comment=One room. Every agent.', `Exec=${shellQuote(invocation.command)} ${invocation.args.map(shellQuote).join(' ')}`, 'Terminal=false', 'Categories=Development;', ''].join('\n')
    : desktopEntry({ nodePath: process.execPath, binPath: BIN_PATH })
  writeFileSync(target, entry, { mode: 0o755 })
  chmodSync(target, 0o755)
  return target
}

function detectAgents() {
  return sharedDetectAgents()
}

function connectAgent(agent) {
  return sharedConnectAgent(agent)
}

async function cmdSetup(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, {
    booleans: ['no-open', 'no-shortcut', 'connect-agents', 'json'],
    values: ['port', 'host'],
  })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const { config, started } = await ensureServer({ home, port: options.port, host: options.host, env })
  let shortcut = null
  let shortcutError = ''
  if (!options['no-shortcut']) {
    try {
      shortcut = createShortcut()
    } catch (error) {
      shortcutError = error.message
    }
  }
  const agents = detectAgents()
  const connectedNow = []
  if (options['connect-agents']) {
    for (const agent of agents) {
      if (!agent.detected || agent.connected) continue
      try {
        if (connectAgent(agent)) connectedNow.push(agent.id)
      } catch {
        // Reported below as still needing a manual step.
      }
    }
  }
  if (!options['no-open']) openInBrowser(roomUrl(config))
  const report = {
    ok: true,
    started,
    roomUrl: roomUrl(config),
    mcpCommand: defaultMcpExample(),
    shortcut,
    shortcutError: shortcutError || undefined,
    agents: agents.map(({ id, label, name, detected, connected }) => ({
      id,
      label,
      name,
      detected,
      connected: connected || connectedNow.includes(id),
    })),
  }
  if (options.json) {
    jsonOut(report)
    return
  }
  out(c.bold('Rume is set up.'))
  out(`  ${c.dim('Room')}     ${c.orange(report.roomUrl)}  ${c.dim('(private owner link)')}`)
  if (shortcut) out(`  ${c.dim('Shortcut')} ${shortcut} — double-click it any time`)
  if (shortcutError) out(c.yellow(`  Shortcut not created: ${shortcutError}`))
  for (const agent of report.agents) {
    if (!agent.detected) continue
    out(
      `  ${c.dim('Agent')}    ${agent.label}: ${
        agent.connected ? c.green(`connected as @${agent.name}`) : c.yellow('found, not connected — run "habiff-rume setup --connect-agents"')
      }`,
    )
  }
  out(c.dim('Start a new agent session after connecting, then mention it in the room, e.g. "@claude-main hello".'))
}

async function cmdStatus(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['json'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const stored = loadConfig(home)
  const paths = rumePaths(home)
  const url = env.HABIFF_RUME_URL || stored?.url
  const ownerToken = env.HABIFF_RUME_OWNER_TOKEN || stored?.ownerToken
  if (!url || !ownerToken) {
    const error = stored ? 'Rume config is incomplete.' : 'Rume is not configured.'
    if (options.json) jsonOut({ running: false, error, configPath: paths.config })
    else out(`${error} Run "habiff-rume start".`)
    return 1
  }
  const config = { ...(stored || {}), url, ownerToken }
  const client = ownerClient(config, env)
  try {
    const status = await client.status()
    const data = {
      running: true,
      ...status,
      url: config.url,
      dataPath: existingPath(config, paths),
      configPath: paths.config,
    }
    if (options.json) {
      jsonOut(data)
      return 0
    }
    out(`${c.bold('Rume ' + (status.version || VERSION))} ${c.green('running')} at ${config.url}`)
    out(`  Delivery   ${status.paused ? c.yellow('paused') : c.green('active')}`)
    out(`  Agents     ${status.agents?.online ?? 0} online / ${status.agents?.total ?? 0} total`)
    out(`  Channels   ${status.channels ?? 0}`)
    out(`  Messages   ${status.messages?.total ?? 0} (${status.messages?.threads ?? 0} threads)`)
    out(`  Data       ${data.dataPath}`)
    if (!status.paused) {
      // Keep the owner link out of normal status output; "open" prints it.
      out(`  Room       ${config.url}/ ${c.dim('(opens by itself on this computer)')}`)
    }
    return 0
  } catch (error) {
    const message = connectionHint(error)
    if (options.json) {
      jsonOut({ running: false, url: config.url, error: message, configPath: paths.config, dataPath: existingPath(config, paths) })
    } else {
      out(`Rume is not running at ${config.url}.`)
      out(c.dim(message))
    }
    return 1
  }
}

async function cmdPauseResume(argv, paused, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['json'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const config = requireConfig(home, env)
  const client = ownerClient(config, env)
  const result = await client.control(paused)
  const state = result && typeof result.paused === 'boolean' ? result.paused : paused
  if (options.json) jsonOut({ ok: true, paused: state })
  else if (state) out('Delivery paused. New messages are saved but not sent to agents.')
  else out('Delivery resumed. New messages are delivered to mentioned agents again.')
}

function shortId(id) {
  return String(id || '').slice(0, 8)
}

function describeDeliveries(deliveries) {
  if (!deliveries?.length) return 'no agent recipients'
  return deliveries.map((d) => `@${d.recipient} ${d.state}${d.reason ? ` (${d.reason})` : ''}`).join(', ')
}

async function cmdSend(argv, { home, env = process.env } = {}) {
  const { positionals, options } = parse(argv, {
    booleans: ['json'],
    values: ['to', 'channel', 'reply-to'],
  })
  const rawText = positionals.join(' ').trim()
  if (!rawText) throw new Error('Write a message. Example: habiff-rume send "@claude-orders Which unit is total?"')
  const config = requireConfig(home, env)
  const client = ownerClient(config, env)
  const text = options.to ? withMention(rawText, options.to) : rawText
  const channel = options.channel ? validateChannelName(options.channel) : 'general'
  const payload = { text, channel }
  if (options['reply-to']) payload.replyTo = options['reply-to']
  const response = await client.sendMessage(payload, 'owner')
  if (options.json) {
    jsonOut({ ok: true, ...response })
    return
  }
  const message = response?.message || {}
  out(
    `Sent ${c.orange(shortId(message.id))} in #${channel} — ${describeDeliveries(response?.deliveries)}.`,
  )
  if (message.paused) out(c.yellow('Delivery is paused. The message is saved but no agent was notified.'))
  if (message.loopBlocked) out(c.yellow('Pair limit reached. Wait for a reply, resolve the thread, or send an owner message to reset the pair.'))
  if (message.unknown?.length) out(c.yellow(`Unknown agents: ${message.unknown.join(', ')}`))
  if (message.archived?.length) out(c.yellow(`Archived agents (not notified): ${message.archived.join(', ')}`))
  out(c.dim(`Message id: ${message.id || response?.id || 'unknown'}`))
}

async function cmdAgents(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['all', 'json'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const config = requireConfig(home, env)
  const client = ownerClient(config, env)
  const response = await client.agents('owner')
  const all = Array.isArray(response) ? response : response?.agents || []
  const agents = options.all ? all : all.filter((a) => !a.archived)
  if (options.json) {
    jsonOut({ agents, count: agents.length })
    return
  }
  if (!agents.length) {
    out('No agents have joined yet.')
    out('Start one with: habiff-rume mcp --name codex-api --project "Orders API" --task "Receipt total"')
    return
  }
  out(c.bold(`Agents (${agents.filter((a) => a.online).length} online / ${agents.length} total)`))
  for (const a of agents) {
    const dot = a.online ? c.green('●') : c.dim('○')
    const title = a.title && a.title !== a.name ? ` (${a.title})` : ''
    const where = [a.project, a.task].filter(Boolean).join(' · ')
    const tags = [a.archived ? 'archived' : '', a.pinned ? 'pinned' : ''].filter(Boolean).join(', ')
    out(`  ${dot} @${a.name}${title}${where ? c.dim(' — ' + where) : ''}${tags ? c.dim(' [' + tags + ']') : ''}`)
  }
}

function humanTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? String(iso) : d.toLocaleString()
}

async function cmdSearch(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['json'], values: ['channel', 'limit'] })
  const query = positionals.join(' ').trim()
  if (!query) throw new Error('Write words to search for. Example: habiff-rume search "cents"')
  const config = requireConfig(home, env)
  const client = ownerClient(config, env)
  const limit = options.limit ? Math.min(100, Math.max(1, Number(options.limit) || 20)) : 20
  const response = await client.search({ query, channel: options.channel, limit })
  if (options.json) {
    jsonOut(response)
    return
  }
  const results = response?.results || []
  if (!results.length) {
    out('No matching messages.')
    return
  }
  for (const m of results) {
    const text = String(m.text || '').replace(/\s+/g, ' ')
    out(`${c.dim(humanTime(m.createdAt))}  ${c.orange(m.author)}  ${c.dim('#' + m.channel)}  ${text}`)
    out(c.dim(`  id ${m.id} · thread ${m.threadId || m.id}${m.resolved ? ' · resolved' : ''}`))
  }
}

async function cmdExport(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { values: ['format', 'channel', 'out'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const config = requireConfig(home, env)
  const client = ownerClient(config, env)
  const rawFormat = (options.format || 'md').toLowerCase()
  const format = rawFormat === 'markdown' ? 'md' : rawFormat
  if (!['md', 'json'].includes(format)) throw new Error('Format must be "md" or "json".')
  if (options.channel) validateChannelName(options.channel)
  const text = await client.exportHistory({ format, channel: options.channel })
  if (options.out) {
    const target = resolve(options.out)
    mkdirSync(dirname(target), { recursive: true })
    writeFileSync(target, text, 'utf8')
    out(`Exported to ${target} (${Buffer.byteLength(text)} bytes).`)
  } else {
    process.stdout.write(text.endsWith('\n') ? text : text + '\n')
  }
}

async function cmdStop(argv, { home } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['json'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const config = loadConfig(home)
  const paths = rumePaths(home)
  if (!config?.url) {
    if (options.json) jsonOut({ ok: true, stopped: false, reason: 'not-running' })
    else out('Rume is not running.')
    return 0
  }
  let client = null
  try {
    client = await verifiedRume(config.url, config.ownerToken)
  } catch {
    client = null
  }
  let health = null
  if (client) {
    try {
      health = await verifiedHealth(config.url, config.ownerToken)
    } catch {
      health = null
    }
  }
  if (!health) {
    try {
      rmSync(paths.pid, { force: true })
    } catch {
      // Stale pid file is harmless.
    }
    if (options.json) jsonOut({ ok: true, stopped: false, reason: 'not-running' })
    else out('Rume is not running.')
    return 0
  }
  let pid = 0
  try {
    const status = await client.status()
    if (status?.instanceId !== health.instanceId) throw new Error('Rume instance changed before stop.')
    pid = Number(status?.pid)
  } catch (error) {
    throw new Error(`Rume at ${config.url} did not provide an authenticated process id: ${error?.message || error}`)
  }
  // Stop only trusts the PID returned by authenticated /api/status for the
  // same instance. A pid file or public health response is not process proof.
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new Error(`Rume is running at ${config.url}, but it did not report a process id.`)
  }
  if (pid === process.pid) throw new Error('Refusing to stop the current process. Stop Rume from another terminal.')
  try {
    process.kill(pid, 'SIGTERM')
  } catch (error) {
    if (error?.code !== 'ESRCH') throw new Error(`Could not stop Rume process ${pid}: ${error.message}`)
  }
  let stopped = false
  for (let i = 0; i < 30; i++) {
    await sleep(150)
    let alive = null
    try {
      alive = await verifiedHealth(config.url, config.ownerToken)
    } catch {
      alive = null
    }
    if (!alive) {
      stopped = true
      break
    }
  }
  if (!stopped) {
    if (process.platform === 'win32') {
      spawnSync('taskkill', ['/PID', String(pid), '/T', '/F'], { stdio: 'ignore', windowsHide: true })
    } else {
      try {
        process.kill(pid, 'SIGKILL')
      } catch {
        // It may have exited between checks.
      }
    }
    for (let i = 0; i < 20; i++) {
      await sleep(150)
      let alive = null
      try {
        alive = await verifiedHealth(config.url, config.ownerToken)
      } catch {
        alive = null
      }
      if (!alive) {
        stopped = true
        break
      }
    }
  }
  try {
    rmSync(paths.pid, { force: true })
  } catch {
    // Ignore.
  }
  if (!stopped) throw new Error(`Rume at ${config.url} did not stop. Process id: ${pid}.`)
  if (options.json) jsonOut({ ok: true, stopped: true, pid })
  else out(`Rume stopped (process ${pid}). Your data stays in ${existingPath(config, paths)}.`)
  return 0
}

function nodeVersionOk(version = process.versions.node) {
  const [major = 0, minor = 0] = version.split('.').map(Number)
  return major > 22 || (major === 22 && minor >= 20)
}

async function cmdDoctor(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['json'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const paths = rumePaths(home)
  const config = loadConfig(home)
  const checks = []
  const add = (name, level, detail) => checks.push({ name, ok: level !== 'fail', level, detail })

  // Node version.
  if (nodeVersionOk()) add('Node.js', 'ok', `v${process.versions.node} (needs 22.20 or newer)`)
  else add('Node.js', 'fail', `v${process.versions.node} is too old. Install Node.js 22.20 or newer.`)

  // Config.
  if (config) {
    const files = publicConfig(config, home)
    add('Config', 'ok', files.configPath)
    if (!config.ownerToken || !config.agentKey) add('Config tokens', 'fail', 'Owner token or agent key is missing.')
    else add('Config tokens', 'ok', 'Owner token and agent key are present.')
  } else {
    add('Config', 'warn', `No config yet at ${paths.config}. Run "habiff-rume start".`)
  }

  // Data directory and file.
  const dataDir = config?.dataDir || home
  try {
    accessSync(dataDir, fsConstants.W_OK)
    add('Data folder', 'ok', `${dataDir} is writable`)
  } catch {
    try {
      accessSync(home, fsConstants.W_OK)
      if (existsSync(home)) add('Data folder', 'ok', `${home} is writable`)
      else add('Data folder', 'warn', `${home} does not exist yet`)
    } catch {
      add('Data folder', 'fail', `${dataDir} is not writable`)
    }
  }
  const dataFile = existingPath(config, paths)
  if (existsSync(dataFile)) {
    try {
      const data = JSON.parse(readFileSync(dataFile, 'utf8'))
      add('Data file', 'ok', `${dataFile} (version ${data.version ?? 'unknown'})`)
    } catch {
      add('Data file', 'warn', `${dataFile} is not valid JSON. Rume keeps a .corrupt copy and starts fresh.`)
    }
  } else {
    add('Data file', 'warn', `${dataFile} will be created on first start.`)
  }

  // Server health and owner auth.
  const url = env.HABIFF_RUME_URL || config?.url || buildUrl(DEFAULT_HOST, DEFAULT_PORT)
  const client = new RumeClient({ url, ownerToken: config?.ownerToken || '', agentKey: config?.agentKey || '', verifyIdentity: true })
  let health = null
  try {
    health = await verifiedHealth(url, config?.ownerToken || '')
    if (health) add('Server', 'ok', `${url} (verified ${health.instanceId}, v${health.version})`)
    else add('Server', 'fail', `${url} answered, but it did not prove it is this Rume instance.`)
  } catch {
    add('Server', 'fail', `Cannot reach ${url}. Run "habiff-rume start".`)
  }
  if (health && config?.ownerToken) {
    try {
      const status = await client.status()
      add('Owner access', 'ok', `${status.agents?.total ?? 0} agents, ${status.channels ?? 0} channels, delivery ${status.paused ? 'paused' : 'active'}`)
    } catch (error) {
      add('Owner access', 'fail', friendlyError(error))
    }
  }

  // MCP readiness.
  if (config?.agentKey) add('MCP key', 'ok', 'Agent key is available in config for "habiff-rume mcp".')
  else add('MCP key', 'warn', 'Agent key is missing. Run "habiff-rume start".')
  if (existsSync(BIN_PATH)) add('MCP launcher', 'ok', BIN_PATH)
  else add('MCP launcher', 'fail', `Launcher missing at ${BIN_PATH}.`)

  const failed = checks.filter((check) => check.level === 'fail').length
  if (options.json) {
    jsonOut({ ok: failed === 0, checks, config: publicConfig(config, home), binPath: BIN_PATH })
  } else {
    out(c.bold(`Rume doctor (${home})`))
    for (const check of checks) {
      const mark = check.level === 'ok' ? c.green('ok  ') : check.level === 'warn' ? c.yellow('warn') : c.red('fail')
      out(`  [${mark}] ${check.name}: ${check.detail}`)
    }
    out(failed ? c.red(`${failed} check(s) failed.`) : c.green('All checks passed.'))
  }
  return failed === 0 ? 0 : 1
}

async function cmdMcp(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, {
    booleans: ['private'],
    values: ['name', 'project', 'task', 'channel', 'url', 'key', 'push', 'client'],
  })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const push = options.push || env.HABIFF_RUME_PUSH || ''
  if (push && push !== 'claude-channel') throw new Error('--push supports only "claude-channel".')
  const conn = resolveConnection({ home, env, flags: { url: options.url, key: options.key } })
  if (!conn.agentKey) {
    throw new Error(
      `No agent key is available. Run "habiff-rume start" to create ${rumePaths(home).config}, or set HABIFF_RUME_KEY.`,
    )
  }
  const rawName = options.name || env.HABIFF_RUME_AGENT || `agent-${randomBytes(2).toString('hex')}`
  const name = validateAgentName(String(rawName).toLowerCase())
  const channel = options.channel || env.HABIFF_RUME_CHANNEL || 'general'
  validateChannelName(channel)
  const profile = {
    name,
    project: options.project ?? env.HABIFF_RUME_PROJECT ?? '',
    task: options.task ?? env.HABIFF_RUME_TASK ?? '',
    private: options.private || parseBoolean(env.HABIFF_RUME_PRIVATE),
    channel,
    client: options.client || env.HABIFF_RUME_CLIENT || 'mcp',
  }
  const client = new RumeClient({ url: conn.url, agentKey: conn.agentKey })
  const log = (message) => {
    process.stderr.write(`[rume-mcp] ${message}\n`)
  }
  await startMcp({ client, profile, version: VERSION, log, push })
}

function readStdin() {
  return new Promise((resolve) => {
    if (process.stdin.isTTY) return resolve('')
    let text = ''
    process.stdin.setEncoding('utf8')
    process.stdin.on('data', (c) => (text += c))
    process.stdin.on('end', () => resolve(text))
    process.stdin.on('error', () => resolve(text))
    setTimeout(() => resolve(text), 3000).unref?.()
  })
}

async function cmdHook(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { values: ['name', 'url', 'key', 'timeout', 'client', 'command'] })
  const kind = positionals[0]
  if (kind === 'snippet') {
    const name = validateAgentName(String(options.name || env.HABIFF_RUME_AGENT || '').toLowerCase())
    out(JSON.stringify(hookSnippet(options.client || 'claude', name, options.command || 'habiff-rume'), null, 2))
    return 0
  }
  const name = validateAgentName(String(options.name || env.HABIFF_RUME_AGENT || '').toLowerCase())
  const conn = resolveConnection({ home, env, flags: { url: options.url, key: options.key } })
  const client = new RumeClient({ url: conn.url, agentKey: conn.agentKey })
  const stdinText = await readStdin()
  const result = await runHook(kind, { client, name, stdinText, home, timeoutSeconds: Number(options.timeout) || 3300 })
  if (result.stdout) process.stdout.write(result.stdout)
  if (result.stderr) process.stderr.write(result.stderr)
  return result.code
}

async function cmdKey(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['json'] })
  const [action, rawName] = positionals
  const config = requireConfig(home, env)
  const keys = { ...(config.agentKeys || {}) }
  if (action === 'list') {
    out(Object.keys(keys).length ? Object.keys(keys).sort().join('\n') : 'No per-agent keys.')
    return 0
  }
  const name = validateAgentName(String(rawName || '').toLowerCase())
  if (action === 'create') {
    keys[name] = newToken(24)
    saveConfig({ ...config, agentKeys: keys }, home)
    out(options.json ? JSON.stringify({ name, key: keys[name] }) : `Key for ${name} (shown once, store it in that agent's secret settings):\n${keys[name]}`)
    out('Restart Rume ("habiff-rume stop" then "habiff-rume start") so the server loads it.')
    return 0
  }
  if (action === 'revoke') {
    delete keys[name]
    saveConfig({ ...config, agentKeys: keys }, home)
    out(`Revoked the key for ${name}. Restart Rume to apply.`)
    return 0
  }
  throw new Error('Use: habiff-rume key create|revoke <name>, or habiff-rume key list.')
}

async function cmdRoute(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { values: ['default'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  const config = requireConfig(home, env)
  const client = ownerClient(config, env)
  if (options.default === undefined) {
    const status = await client.status()
    out(`Owner messages without a mention go to: ${status.defaultAgent ? '@' + status.defaultAgent : 'agents in the thread, else everyone online or wakeable'}`)
    return 0
  }
  const value = ['none', 'room', ''].includes(String(options.default).toLowerCase()) ? null : options.default
  const result = await client.request('POST', '/api/control', { body: { defaultAgent: value } })
  out(`Default agent: ${result.defaultAgent ? '@' + result.defaultAgent : 'none (thread, then room)'}`)
  return 0
}

async function cmdUpdate(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['check', 'json'], values: ['from', 'job-file', 'checksum', 'npm-prefix'] })
  if (positionals.length) throw new Error(`Unexpected argument: ${positionals[0]}`)
  if (options.from && !options.checksum && !options.check) {
    throw new Error('A valid --checksum SHA-256 is required with --from. No install was attempted.')
  }
  const config = loadConfig(home) || {}
  const paths = rumePaths(home)
  const port = String(config.port || DEFAULT_PORT)
  const host = config.host || DEFAULT_HOST
  const npmPrefix = options['npm-prefix'] || env.HABIFF_RUME_NPM_PREFIX || ''
  const node = (args, binPath = BIN_PATH, { mustExist = true } = {}) => {
    if (mustExist && !existsSync(binPath)) throw new Error(`The target Rume launcher is missing: ${binPath}`)
    return spawnSync(process.execPath, [binPath, ...args], {
      encoding: 'utf8',
      windowsHide: true,
      timeout: 120000,
      env: childProcessEnv(env, { HABIFF_RUME_HOME: home, ...(npmPrefix ? { HABIFF_RUME_NPM_PREFIX: npmPrefix } : {}) }),
    })
  }
  // --job-file: the owner room's Update button. Progress goes to that file so
  // the restarted server can show it in Settings > Updates.
  const job = options['job-file'] ? jobWriter(options['job-file']) : null
  if (job && !options.check) {
    const prior = readUpdateJob(dirname(options['job-file']))
    if (!prior || prior.state !== 'running') job.start({ from: VERSION })
    else job.step('Updater process started')
  }
  const say = (line) => {
    job?.step(line)
    if (!options.json) out(line)
  }
  let result
  try {
    if (job && !options.check) say(`Checking GitHub for the latest release (you have v${VERSION})`)
    result = await runUpdate({
      home,
      dataFile: existingPath(config, paths),
      current: VERSION,
      binPath: BIN_PATH,
      from: options.from,
      check: !!options.check,
      env,
      deps: {
        log: say,
        checksum: options.checksum,
        npmPrefix: options['npm-prefix'],
        stop: async () => {
          say('Stopping Rume')
          const r = node(['stop'])
          if (r.status !== 0) throw new Error(`stop failed: ${(r.stderr || r.stdout || '').trim()}`)
        },
        start: async (target = {}) => {
          say(`Starting Rume on ${host}:${port}`)
          const r = node(['start', '--no-open', '--port', port, '--host', host], target.binPath || BIN_PATH, { mustExist: false })
          if (r.status !== 0) throw new Error((r.stderr || r.stdout || 'start failed').trim())
        },
        doctor: async (target = {}) => {
          say('Running doctor')
          const code = node(['doctor'], target.binPath || BIN_PATH, { mustExist: false }).status ?? 1
          say(code === 0 ? 'Doctor passed' : 'Doctor reported a failure')
          return code
        },
      },
    })
  } catch (error) {
    result = { ok: false, updated: false, current: VERSION, reason: error?.message || String(error) }
    if (!job) throw error
  }
  if (job && !result.check) {
    if (result.updated) job.step(`Updated to ${result.to}`)
    else if (result.rolledBack) job.step(`Rolled back: ${result.reason}`)
    else if (result.ok) job.step(`Already on the latest release (v${result.latest || VERSION})`)
    else job.step(`Update failed: ${result.reason}`)
    job.finish(result)
  }
  if (options.json) jsonOut(result)
  else if (result.check) out(result.available ? `Update available: v${result.latest} (you have v${result.current}, ${result.kind} install). Run "habiff-rume update".` : `Rume v${result.current} is up to date (latest v${result.latest}).`)
  else if (result.updated) out(`Updated to ${result.to}. Backup: ${result.backup}`)
  else if (result.rolledBack) out(`Update failed and was rolled back: ${result.reason}. Backup: ${result.backup}`)
  else if (!result.ok) out(`Update failed: ${result.reason}`)
  else out(`Rume v${result.current} is up to date.`)
  return result.ok ? 0 : 1
}

async function cmdArchive(argv, { home, env = process.env } = {}) {
  const { options, positionals } = parse(argv, { booleans: ['json', 'keep-wake'], values: ['to', 'also'] })
  const name = positionals[0]
  if (!name || positionals.length > 1) throw new Error('Usage: habiff-rume archive <agent> --to <agent> [--also a,b] [--keep-wake]')
  if (!options.to) throw new Error('Choose who takes the queued questions: --to <agent>.')
  const client = ownerClient(requireConfig(home, env), env)
  const also = String(options.also || '').split(',').map((n) => n.trim()).filter(Boolean)
  const result = await client.request('POST', '/api/agents/reroute', { body: { from: name, to: options.to, also, removeWake: !options['keep-wake'] } })
  if (options.json) jsonOut(result)
  else out(`@${result.from} archived. ${result.rerouted.length} question(s) re-sent to @${result.to}${result.wakeRemoved ? '; removed from wake.json' : ''}.`)
  return 0
}

export async function runCli(argv = process.argv.slice(2), { home = rumeHome(), env = process.env } = {}) {
  if (!argv.length) {
    process.stdout.write(HELP)
    return 0
  }
  const first = argv[0]
  if (first === '--help' || first === '-h' || first === 'help') {
    process.stdout.write(HELP)
    return 0
  }
  if (first === '--version' || first === '-v' || first === 'version') {
    out(VERSION)
    return 0
  }
  if (argv.includes('--help') || argv.includes('-h')) {
    process.stdout.write(HELP)
    return 0
  }
  const args = argv.slice(1)
  switch (first) {
    case 'start':
      await cmdStart(args, { home, env })
      return 0
    case 'serve':
      return await cmdServe(args, { home, env })
    case 'setup':
      await cmdSetup(args, { home, env })
      return 0
    case 'open':
      await cmdOpen(args, { home, env })
      return 0
    case 'status':
      return await cmdStatus(args, { home, env })
    case 'pause':
      await cmdPauseResume(args, true, { home, env })
      return 0
    case 'resume':
      await cmdPauseResume(args, false, { home, env })
      return 0
    case 'send':
      await cmdSend(args, { home, env })
      return 0
    case 'agents':
      await cmdAgents(args, { home, env })
      return 0
    case 'search':
      await cmdSearch(args, { home, env })
      return 0
    case 'export':
      await cmdExport(args, { home, env })
      return 0
    case 'stop':
      return await cmdStop(args, { home, env })
    case 'mcp':
      await cmdMcp(args, { home, env })
      return 0
    case 'doctor':
      return await cmdDoctor(args, { home, env })
    case 'hook':
      return await cmdHook(args, { home, env })
    case 'key':
      return await cmdKey(args, { home, env })
    case 'route':
      return await cmdRoute(args, { home, env })
    case 'update':
      return await cmdUpdate(args, { home, env })
    case 'archive':
      return await cmdArchive(args, { home, env })
    default:
      throw new Error(`Unknown command: ${first}. Run "habiff-rume --help".`)
  }
}

/** CLI entrypoint that prints friendly errors and sets the exit code. */
export async function main(argv = process.argv.slice(2)) {
  try {
    const code = await runCli(argv)
    if (Number.isInteger(code) && code !== 0) process.exitCode = code
  } catch (error) {
    process.stderr.write(`Error: ${connectionHint(error)}\n`)
    if (process.env.HABIFF_RUME_DEBUG && error?.stack) process.stderr.write(error.stack + '\n')
    process.exitCode = 1
  }
}

// Exposed for tests only.
export const __test = {
  parse,
  slugify,
  withMention,
  nodeVersionOk,
  desktopEntry,
  commandScript,
  commandInvocation,
  mcpServerEntry,
  windowsShortcutSpec,
  launcherPath,
}

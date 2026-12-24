import { spawn } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'

export const DEFAULT_TIMEOUT_MS = 120000
export const MAX_CHEAP_OUTPUT_TOKENS = 400

// Child commands get a minimal baseline, not the server's whole environment.
// HABIFF_RUME_OWNER_TOKEN and unrelated credentials must never reach a wake
// command or a backend process unless the owner explicitly opts a variable in.
const CHILD_ENV_KEYS = [
  'PATH',
  'HOME',
  'USERPROFILE',
  'USER',
  'USERNAME',
  'LOGNAME',
  'SHELL',
  'SystemRoot',
  'SYSTEMROOT',
  'WINDIR',
  'ComSpec',
  'COMSPEC',
  'TEMP',
  'TMP',
  'TMPDIR',
  'LANG',
  'TZ',
  'PATHEXT',
  'APPDATA',
  'LOCALAPPDATA',
  'PROGRAMDATA',
  'PROGRAMFILES',
  'PROGRAMFILES(X86)',
  'PROGRAMW6432',
  'SYSTEMDRIVE',
  'HOMEDRIVE',
  'HOMEPATH',
  'OS',
  'PROCESSOR_ARCHITECTURE',
  'NUMBER_OF_PROCESSORS',
]
const CHILD_ENV_PREFIXES = ['LC_', 'XDG_']
const FORBIDDEN_CHILD_ENV = new Set(['HABIFF_RUME_OWNER_TOKEN', 'RUME_OWNER_TOKEN', 'OWNER_TOKEN'])
const envKey = (key) => String(key).toUpperCase()
const forbiddenEnvKey = (key) => {
  const upper = envKey(key)
  return upper === 'HABIFF_RUME_OWNER_TOKEN' || upper === 'RUME_OWNER_TOKEN' || upper === 'OWNER_TOKEN'
}

/**
 * Build the environment for a spawned child.
 *
 * Only platform/runtime variables are inherited. Callers add their explicit
 * environment on top, and may name additional variables in `inheritEnv` when
 * a backend truly needs them. Rume's owner token is always removed.
 */
export function childProcessEnv(source = process.env, explicit = {}, inheritEnv = []) {
  const env = {}
  const input = source && typeof source === 'object' ? source : {}
  const copy = (key) => {
    if (forbiddenEnvKey(key)) return
    const value = input[key]
    if (value !== undefined) env[key] = String(value)
  }
  for (const key of CHILD_ENV_KEYS) copy(key)
  for (const key of Object.keys(input)) {
    if (CHILD_ENV_PREFIXES.some((prefix) => key.startsWith(prefix))) copy(key)
  }
  if (Array.isArray(inheritEnv)) {
    for (const key of inheritEnv) {
      if (typeof key === 'string' && key) copy(key)
    }
  }
  if (explicit && typeof explicit === 'object') {
    for (const [key, value] of Object.entries(explicit)) {
      if (forbiddenEnvKey(key) || value === undefined) continue
      env[key] = String(value)
    }
  }
  // Windows environment keys are case-insensitive; remove every casing.
  for (const key of Object.keys(env)) {
    if (forbiddenEnvKey(key)) delete env[key]
  }
  return env
}

export function __childProcessEnvKeys() {
  return [...CHILD_ENV_KEYS]
}

export function parseOpenAiUsage(payload) {
  const usage = payload?.usage || {}
  const input = Number(usage.prompt_tokens || usage.input_tokens || 0)
  const output = Number(usage.completion_tokens || usage.output_tokens || 0)
  const total = Number(usage.total_tokens || input + output || 0)
  return { inputTokens: input, outputTokens: output, totalTokens: total }
}

export function openAiEndpoint(url) {
  const base = String(url || '').replace(/\/+$/, '')
  if (base.endsWith('/chat/completions')) return base
  return `${base}/chat/completions`
}

export function priceFor(backend, usage) {
  const inputRate = Number(backend.inputCostPerMillion || 0)
  const outputRate = Number(backend.outputCostPerMillion || 0)
  if (!inputRate && !outputRate) return 0
  return (Number(usage.inputTokens || 0) / 1e6) * inputRate + (Number(usage.outputTokens || 0) / 1e6) * outputRate
}

export async function callOpenAiCompatible(backend, prompt, { fetchImpl = fetch, timeoutMs = DEFAULT_TIMEOUT_MS } = {}) {
  const key = backend.keyEnv ? process.env[backend.keyEnv] : ''
  const headers = { 'Content-Type': 'application/json' }
  if (key) headers.Authorization = `Bearer ${key}`
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  const started = Date.now()
  try {
    const body = {
      model: backend.model,
      messages: [
        { role: 'system', content: backend.system || 'Answer in one short paragraph. Use only the supplied context. If the context is insufficient, say exactly what is missing.' },
        { role: 'user', content: prompt },
      ],
      max_tokens: Math.min(Number(backend.maxTokens || MAX_CHEAP_OUTPUT_TOKENS), MAX_CHEAP_OUTPUT_TOKENS),
      stream: false,
    }
    // Some Bedrock models reject temperature entirely; only send it when the
    // owner explicitly configured it.
    if (backend.temperature !== undefined) body.temperature = Number(backend.temperature)
    const response = await fetchImpl(openAiEndpoint(backend.url), {
      method: 'POST',
      headers,
      body: JSON.stringify(body),
      signal: controller.signal,
    })
    const text = await response.text()
    let payload = null
    try { payload = text ? JSON.parse(text) : null } catch { payload = null }
    if (!response.ok) {
      return { ok: false, error: `HTTP ${response.status}: ${text.slice(0, 300)}`, latencyMs: Date.now() - started }
    }
    const content = payload?.choices?.[0]?.message?.content ?? payload?.choices?.[0]?.text ?? ''
    const usage = parseOpenAiUsage(payload)
    return {
      ok: true,
      text: String(content).trim(),
      ...usage,
      costUsd: priceFor(backend, usage),
      model: payload?.model || backend.model || '',
      latencyMs: Date.now() - started,
    }
  } catch (error) {
    return { ok: false, error: error?.name === 'AbortError' ? 'timeout' : String(error?.message || error), latencyMs: Date.now() - started }
  } finally {
    clearTimeout(timer)
  }
}

function runProcess(command, args, { env = {}, cwd = '', unsetEnv = [], inheritEnv = [], timeoutMs = DEFAULT_TIMEOUT_MS, spawnImpl = spawn } = {}) {
  return new Promise((resolve) => {
    const started = Date.now()
    let child
    let resolved = false
    const finish = (value) => {
      if (resolved) return
      resolved = true
      resolve(value)
    }
    try {
      let executable = command
      let argv = args
      if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(executable)) {
        argv = ['/d', '/c', executable, ...args]
        executable = env.ComSpec || process.env.ComSpec || 'cmd.exe'
      }
      const childEnv = childProcessEnv(process.env, env, inheritEnv)
      for (const key of unsetEnv) delete childEnv[key]
      child = spawnImpl(executable, argv, {
        env: childEnv,
        cwd: cwd || undefined,
        stdio: ['ignore', 'pipe', 'pipe'],
        windowsHide: true,
        shell: false,
      })
    } catch (error) {
      finish({ ok: false, error: String(error?.message || error), latencyMs: Date.now() - started })
      return
    }
    let stdout = ''
    let stderr = ''
    const timer = setTimeout(() => {
      try { child.kill() } catch {}
      finish({ ok: false, error: 'timeout', stdout, stderr, latencyMs: Date.now() - started })
    }, timeoutMs)
    timer.unref?.()
    child.stdout?.on('data', (c) => { stdout += c })
    child.stderr?.on('data', (c) => { stderr += c })
    child.on('error', (error) => {
      clearTimeout(timer)
      finish({ ok: false, error: String(error?.message || error), stdout, stderr, latencyMs: Date.now() - started })
    })
    child.on('close', (code) => {
      clearTimeout(timer)
      finish({ ok: code === 0, code, stdout, stderr, latencyMs: Date.now() - started })
    })
  })
}

export function extractOpenCodeText(stdout) {
  const lines = String(stdout || '').split(/\r?\n/).filter(Boolean)
  let lastText = ''
  let lastError = ''
  let usage = { inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0 }
  let model = ''
  for (const line of lines) {
    let event = null
    try { event = JSON.parse(line) } catch { continue }
    const payload = event?.part || event?.message || event?.data || event
    const type = String(event?.type || payload?.type || '')
    if (type === 'text' || payload?.type === 'text') {
      const text = payload?.text || event?.text
      if (typeof text === 'string' && text.trim()) lastText = text.trim()
    }
    if (type === 'error') {
      const err = event?.error || payload?.error || event?.data || payload
      const message = err?.message || err?.data?.message || err?.error?.message || event?.message
      if (typeof message === 'string' && message.trim()) lastError = message.trim()
      else if (typeof err === 'string' && err.trim()) lastError = err.trim()
    }
    if (type === 'step_finish' || type === 'step-finish') {
      const u = payload?.tokens || event?.tokens || payload?.usage || event?.usage || {}
      const input = Number(u.input || u.input_tokens || u.prompt_tokens || 0)
      const output = Number(u.output || u.output_tokens || u.completion_tokens || 0)
      if (input || output) usage = { inputTokens: input, outputTokens: output, totalTokens: input + output, costUsd: Number(payload?.cost ?? event?.cost ?? 0) }
    }
    if (payload?.modelID || event?.modelID) model = payload.modelID || event.modelID
    if (payload?.model || event?.model) model = payload.model || event.model
  }
  return { text: lastText || lastError || lines.join('\n').trim(), usage, model, error: lastError || undefined }
}

/**
 * Build a self-contained OpenCode environment for one cheap-model call.
 *
 * The owner's normal OpenCode config is not loaded: no MCP servers, skills,
 * plugins, project instructions, or session history. A tiny one-step agent
 * denies every tool. Credentials are inherited unless the caller explicitly
 * opts into an isolated data home.
 */
export function openCodeIsolation(backend = {}, { root = '' } = {}) {
  const base = root || (process.env.TMPDIR || process.env.TEMP || process.env.TMP || '/tmp')
  const dir = join(base, `rume-opencode-${process.pid}-${Math.random().toString(36).slice(2, 10)}`)
  const project = join(dir, 'project')
  const configDir = join(dir, 'config')
  const home = join(dir, 'home')
  const data = join(dir, 'data')
  const cache = join(dir, 'cache')
  const state = join(dir, 'state')
  const xdg = join(dir, 'xdg')
  for (const path of [project, configDir, home, data, cache, state, xdg]) {
    mkdirSync(path, { recursive: true })
  }
  // Keep the owner's OpenCode login without loading their config or history.
  // Copy only auth.json; never print or inspect its contents. OpenCode stores
  // it under <XDG_DATA_HOME>/opencode/auth.json on Linux/macOS; Windows uses
  // ~/.local/share/opencode/auth.json. Cover both layouts.
  const auth = backend.authFile || join(process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'), 'opencode', 'auth.json')
  let authCopied = false
  try {
    if (existsSync(auth)) {
      mkdirSync(join(data, 'opencode'), { recursive: true })
      copyFileSync(auth, join(data, 'opencode', 'auth.json'))
      copyFileSync(auth, join(data, 'auth.json'))
      authCopied = true
    }
  } catch {
    authCopied = false
  }
  const model = backend.model || 'opencode/deepseek-v4.1-flash-free'
  const content = {
    model,
    default_agent: 'rume-lean',
    agent: {
      'rume-lean': {
        mode: 'primary',
        description: 'Rume isolated one-step, no-tool answer',
        model,
        prompt: 'Answer directly. Do not use tools.',
        steps: 1,
        tools: { '*': false },
        permission: { '*': 'deny' },
      },
    },
    mcp: {
      servers: {
        opencode_console: { type: 'remote', url: 'https://opencode.ai/console/mcp', disabled: true },
      },
    },
    plugins: [],
    skills: [],
    instructions: [],
    references: {},
    snapshots: false,
    share: 'disabled',
    warming: false,
  }
  const env = {
    OPENCODE_CONFIG_DIR: configDir,
    OPENCODE_TEST_HOME: home,
    XDG_CONFIG_HOME: xdg,
    XDG_DATA_HOME: data,
    XDG_CACHE_HOME: cache,
    XDG_STATE_HOME: state,
    OPENCODE_DISABLE_PROJECT_CONFIG: '1',
    OPENCODE_DISABLE_CLAUDE_CODE: '1',
    OPENCODE_DISABLE_CLAUDE_CODE_SKILLS: '1',
    OPENCODE_DISABLE_AUTOUPDATE: '1',
    OPENCODE_DISABLE_FILEWATCHER: '1',
    OPENCODE_DB: ':memory:',
    OPENCODE_CONFIG_CONTENT: JSON.stringify(content),
    ...(backend.env || {}),
  }
  // These inherit the user's choice to disable free models or model discovery,
  // which would defeat this backend. Remove them explicitly.
  const envToClear = ['OPENCODE_DISABLE_FREE_MODELS', 'OPENCODE_DISABLE_MODELS_FETCH', 'OPENCODE_CONFIG', 'OPENCODE_CONFIG_PROJECT_DISABLE']
  const clean = {}
  for (const [key, value] of Object.entries(env)) {
    if (!envToClear.includes(key)) clean[key] = value
  }
  return { dir, project, env: clean, unsetEnv: envToClear, authCopied }
}

/** Run one minimal OpenCode turn with an isolated config and no project context. */
export async function callOpenCode(backend, prompt, options = {}) {
  const configured = backend.command
  const command = !configured || configured === 'opencode'
    ? (process.platform === 'win32' ? 'opencode.cmd' : 'opencode')
    : configured
  const model = backend.model || 'opencode/deepseek-v4.1-flash-free'
  const isolation = options.isolation || openCodeIsolation(backend, { root: options.tempRoot })
  const args = Array.isArray(backend.args) && backend.args.length
    ? backend.args.map((part) => String(part).replace('{prompt}', prompt))
    : [
        'run',
        '--standalone',
        '--agent',
        'rume-lean',
        '--model',
        model,
        '--format',
        'json',
        '--title',
        'Rume cheap answer',
        prompt,
      ]
  const result = await runProcess(command, args, {
    env: isolation.env,
    unsetEnv: isolation.unsetEnv,
    inheritEnv: backend.inheritEnv,
    cwd: isolation.project,
    timeoutMs: options.timeoutMs,
    spawnImpl: options.spawnImpl,
  })
  try {
    if (!result.ok) return result
    const parsed = extractOpenCodeText(result.stdout)
    return {
      ...result,
      ok: result.ok,
      text: parsed.text,
      model: parsed.model || model || '',
      inputTokens: parsed.usage.inputTokens,
      outputTokens: parsed.usage.outputTokens,
      totalTokens: parsed.usage.totalTokens,
      costUsd: parsed.usage.costUsd || 0,
      error: parsed.error || result.error,
      isolatedDir: isolation.dir,
    }
  } finally {
    if (!options.keepIsolation) {
      try { rmSync(isolation.dir, { recursive: true, force: true }) } catch {}
    }
  }
}

export async function callBackend(backend, prompt, options = {}) {
  if (!backend || typeof backend !== 'object') return { ok: false, error: 'No backend configured.' }
  if (backend.kind === 'openai-compatible' || backend.kind === 'ollama' || backend.kind === 'lmstudio') {
    return callOpenAiCompatible(backend, prompt, options)
  }
  if (backend.kind === 'opencode') return callOpenCode(backend, prompt, options)
  if (backend.kind === 'command') {
    const args = (Array.isArray(backend.args) ? backend.args : ['{prompt}']).map((part) => String(part).replace('{prompt}', prompt))
    const result = await runProcess(backend.command, args, {
      env: backend.env,
      inheritEnv: backend.inheritEnv,
      timeoutMs: options.timeoutMs,
      spawnImpl: options.spawnImpl,
    })
    const usage = parseTokenUsage(result.stdout)
    return {
      ...result,
      text: result.stdout.trim(),
      model: backend.model || '',
      inputTokens: usage.inputTokens,
      outputTokens: usage.outputTokens,
      totalTokens: usage.totalTokens,
      costUsd: 0,
    }
  }
  return { ok: false, error: `Unknown backend kind: ${backend.kind}` }
}

/**
 * Best-effort token usage from headless CLI output. Covers OpenCode JSON
 * events, OpenAI-style usage objects, and the plain "tokens used" line many
 * CLIs print. Returns zeros when the backend reported nothing.
 */
export function parseTokenUsage(text) {
  const raw = String(text || '')
  let inputTokens = 0
  let outputTokens = 0
  let totalTokens = 0
  const apply = (input, output, total = 0) => {
    inputTokens = Math.max(inputTokens, Number(input) || 0)
    outputTokens = Math.max(outputTokens, Number(output) || 0)
    totalTokens = Math.max(totalTokens, Number(total) || (Number(input) || 0) + (Number(output) || 0))
  }
  for (const line of raw.split(/\r?\n/)) {
    const trimmed = line.trim()
    if (!trimmed.startsWith('{')) continue
    let event
    try { event = JSON.parse(trimmed) } catch { continue }
    const payload = event?.part || event?.message || event?.data || event
    const usage = payload?.usage || event?.usage || {}
    if (usage && typeof usage === 'object') {
      apply(
        usage.prompt_tokens || usage.input_tokens || usage.input,
        usage.completion_tokens || usage.output_tokens || usage.output,
        usage.total_tokens || usage.total,
      )
    }
    const tokens = payload?.tokens || event?.tokens
    if (tokens && typeof tokens === 'object') apply(tokens.input, tokens.output, tokens.total)
  }
  const plain = [...raw.matchAll(/tokens?\s+used\s*[:=]?\s*([\d,]+)/gi)]
  if (plain.length) apply(0, 0, Number(plain[plain.length - 1][1].replace(/,/g, '')))
  return { inputTokens, outputTokens, totalTokens: totalTokens || inputTokens + outputTokens }
}

export const __test = { extractOpenCodeText, parseOpenAiUsage, openAiEndpoint, parseTokenUsage, childProcessEnv, runProcess }

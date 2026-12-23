// Wake delivery for Rume: make a mentioned agent answer even when no live
// session is calling rume_inbox.
//
// An MCP bridge only proves a process is alive; the model behind it reads the
// room only when it calls rume_inbox. The waker closes that gap. When a
// delivery is still queued after a short grace period, the server runs the
// agent's wake target from <rume home>/wake.json:
//
//   { "agents": {
//       "codex-main":  { "command": "codex", "args": ["exec", "--skip-git-repo-check", "{prompt}"], "cwd": "C:/work" },
//       "claude-main": { "command": "claude", "args": ["-p", "{prompt}", "--allowedTools", "mcp__habiff-rume__*"] },
//       "n8n-intake":  { "webhook": "https://n8n.example/webhook/rume", "secret": "..." }
//   },
//   "graceSeconds": 20, "timeoutSeconds": 900, "maxWakesPerWindow": 6, "windowMinutes": 10 }
//
// wake.json is owner-controlled (it sits next to config.json and is never
// writable through the agent API), so no agent can make the server run a
// command. Commands run with an argument vector and no shell.
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import { appendFileSync, existsSync, mkdirSync, readFileSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

export const DEFAULT_GRACE_SECONDS = 20
export const DEFAULT_WAKE_TIMEOUT_SECONDS = 900
export const DEFAULT_MAX_WAKES = 6
export const DEFAULT_WINDOW_MINUTES = 10

export function wakePrompt(name, messages) {
  const lines = messages.map(
    (m) => `- message_id ${m.id} from @${m.author} in #${m.channel}: ${String(m.text).slice(0, 1500)}`,
  )
  return (
    `You are the Rume agent "${name}". Teammates in the Rume room are waiting on you. ` +
    `Call the rume_inbox tool now to take these messages, then answer each question with rume_reply using its message_id. ` +
    `Answer from your own project context and files. If you cannot answer, reply with exactly what is missing. ` +
    `Do not send acknowledgements or thanks, do not start other work, and stop when every message has a reply.\n` +
    `Queued messages:\n${lines.join('\n')}`
  )
}

function fill(value, vars) {
  return String(value).replace(/\{(prompt|name|count|messageIds)\}/g, (_, key) => String(vars[key] ?? ''))
}

export function loadWakeConfig(file) {
  if (!file || !existsSync(file)) return { agents: {} }
  try {
    const raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
    if (!raw || typeof raw !== 'object') return { agents: {} }
    return { ...raw, agents: raw.agents && typeof raw.agents === 'object' ? raw.agents : {} }
  } catch {
    return { agents: {}, error: 'wake.json is not valid JSON' }
  }
}

/**
 * Remove one agent from wake.json (for example, an agent whose app is not
 * installed). Returns true when the file changed. Writes UTF-8 without a BOM.
 */
export function removeWakeEntry(file, name) {
  if (!file || !existsSync(file)) return false
  let raw
  try {
    raw = JSON.parse(readFileSync(file, 'utf8').replace(/^\uFEFF/, ''))
  } catch {
    throw new Error('wake.json is not valid JSON, so Rume left it alone.')
  }
  if (!raw?.agents || !Object.prototype.hasOwnProperty.call(raw.agents, name)) return false
  delete raw.agents[name]
  writeFileSync(file, JSON.stringify(raw, null, 2) + '\n')
  return true
}

/**
 * @param {object} options
 * @param {import('./store.mjs').RumeStore} options.store
 * @param {string} [options.file] Path to wake.json
 * @param {object} [options.config] Inline config (tests); overrides file
 * @param {(msg: string) => void} [options.logger]
 * @param {typeof spawn} [options.spawnImpl]
 * @param {typeof fetch} [options.fetchImpl]
 */
export function createWaker({ store, file, config, logDir = '', logger = () => {}, spawnImpl = spawn, fetchImpl = fetch, env = process.env } = {}) {
  const running = new Map() // name -> child or true
  const history = new Map() // name -> [ms]
  const timers = new Map() // name -> timeout
  const attempts = new Map() // deliveryId -> wake attempts (never re-wake the same question in a loop)
  let closed = false

  const readConfig = () => (config ? { ...config, agents: config.agents || {} } : loadWakeConfig(file))
  const targetFor = (name) => {
    // An archived agent is never woken, even if wake.json still lists it.
    if (store?.data?.agents?.[name]?.archived) return null
    const target = readConfig().agents[name]
    return target && typeof target === 'object' && (target.command || target.webhook) ? target : null
  }

  function settings() {
    const c = readConfig()
    const num = (v, d) => (Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : d)
    return {
      graceMs: num(c.graceSeconds, DEFAULT_GRACE_SECONDS) * 1000,
      timeoutMs: num(c.timeoutSeconds, DEFAULT_WAKE_TIMEOUT_SECONDS) * 1000,
      maxWakes: Math.max(1, num(c.maxWakesPerWindow, DEFAULT_MAX_WAKES)),
      maxAttempts: Math.max(1, num(c.maxAttemptsPerMessage, 1)),
      windowMs: Math.max(1, num(c.windowMinutes, DEFAULT_WINDOW_MINUTES)) * 60 * 1000,
    }
  }

  function schedule(name, delayMs) {
    if (closed || timers.has(name)) return
    const timer = setTimeout(() => {
      timers.delete(name)
      check(name).catch((error) => logger(`wake ${name} failed: ${error?.message || error}`))
    }, Math.max(0, delayMs))
    timer.unref?.()
    timers.set(name, timer)
  }

  function onDeliveries(deliveries) {
    const { graceMs } = settings()
    for (const d of deliveries) {
      if (targetFor(d.recipient)) schedule(d.recipient, graceMs)
    }
  }

  async function check(name) {
    if (closed || running.has(name)) return
    const target = targetFor(name)
    if (!target) return
    const { maxWakes, windowMs, timeoutMs, maxAttempts } = settings()
    // Only deliveries that have not used up their wake attempts. A wake that
    // leaves a message queued is not retried in a loop: that burns tokens.
    const queued = store.queuedFor(name).filter((d) => (attempts.get(d.id) || 0) < maxAttempts)
    if (!queued.length) return
    const now = Date.now()
    const recent = (history.get(name) || []).filter((t) => now - t < windowMs)
    if (recent.length >= maxWakes) {
      store.recordWake(name, 'skipped: wake limit reached')
      logger(`wake ${name} skipped: ${recent.length} wakes in window`)
      return
    }
    recent.push(now)
    history.set(name, recent)
    for (const d of queued) attempts.set(d.id, (attempts.get(d.id) || 0) + 1)

    const byId = new Map(store.data.messages.map((m) => [m.id, m]))
    const messages = queued.map((d) => byId.get(d.messageId)).filter(Boolean)
    const vars = {
      name,
      count: messages.length,
      messageIds: messages.map((m) => m.id).join(','),
      prompt: target.prompt ? fill(target.prompt, { name, count: messages.length }) + '\n' + wakePrompt(name, messages) : wakePrompt(name, messages),
    }
    running.set(name, true)
    store.recordWake(name, target.webhook ? 'webhook: sending' : 'command: started')
    try {
      const outcome = target.webhook ? await callWebhook(target, name, messages, vars) : await runCommand(target, vars, timeoutMs)
      store.recordWake(name, outcome)
      logger(`wake ${name}: ${outcome}`)
    } finally {
      running.delete(name)
    }
    // Anything that arrived while the wake ran gets its own turn.
    const fresh = store.queuedFor(name).filter((d) => (attempts.get(d.id) || 0) < settings().maxAttempts)
    if (!closed && fresh.length && targetFor(name)) schedule(name, settings().graceMs)
  }

  function runCommand(target, vars, timeoutMs) {
    return new Promise((resolve) => {
      let command = String(target.command)
      let args = (Array.isArray(target.args) ? target.args : ['{prompt}']).map((a) => fill(a, vars))
      if (process.platform === 'win32' && /\.(cmd|bat)$/i.test(command)) {
        args = ['/d', '/c', command, ...args]
        command = env.ComSpec || 'cmd.exe'
      }
      let child
      try {
        child = spawnImpl(command, args, {
          cwd: target.cwd && existsSync(target.cwd) ? target.cwd : undefined,
          env: { ...env, ...(target.env || {}), RUME_AGENT: vars.name, RUME_MESSAGE_IDS: vars.messageIds },
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          shell: false,
        })
      } catch (error) {
        resolve(`command failed to start: ${error?.message || error}`)
        return
      }
      let tail = ''
      let logFile = ''
      if (logDir) {
        try {
          mkdirSync(logDir, { recursive: true })
          logFile = join(logDir, `${vars.name}.log`)
          if (existsSync(logFile) && statSync(logFile).size > 2 * 1024 * 1024) writeFileSync(logFile, '')
          appendFileSync(logFile, `\n=== wake ${new Date().toISOString()} ${command} (${vars.count} message(s))\n`)
        } catch {
          logFile = ''
        }
      }
      const keep = (chunk) => {
        tail = (tail + chunk.toString()).slice(-600)
        if (logFile) {
          try {
            appendFileSync(logFile, chunk)
          } catch {
            // Logging is best effort.
          }
        }
      }
      child.stdout?.on('data', keep)
      child.stderr?.on('data', keep)
      const timer = setTimeout(() => {
        try {
          child.kill()
        } catch {
          // Already gone.
        }
      }, timeoutMs)
      timer.unref?.()
      child.on('error', (error) => {
        clearTimeout(timer)
        resolve(`command failed: ${error?.message || error}`)
      })
      child.on('close', (code) => {
        clearTimeout(timer)
        const left = store.queuedFor(vars.name).length
        const hint = left ? ` (last output: ${tail.replace(/\s+/g, ' ').trim().slice(-140)})` : ''
        resolve(`command exited ${code}${left ? `; ${left} still queued${hint}` : '; inbox taken'}`)
      })
    })
  }

  async function callWebhook(target, name, messages, vars) {
    const body = JSON.stringify({
      type: 'rume.mention',
      agent: name,
      messages: messages.map((m) => ({
        id: m.id,
        threadId: m.threadId,
        channel: m.channel,
        author: m.author,
        authorRole: m.authorRole,
        text: m.text,
        createdAt: m.createdAt,
      })),
      prompt: vars.prompt,
      reply: { method: 'POST', path: '/api/messages', body: { from: name, replyTo: '<message id>', text: '<answer>' } },
    })
    const headers = { 'Content-Type': 'application/json', 'User-Agent': 'habiff-rume-waker' }
    if (target.secret) {
      headers['X-Rume-Signature'] = 'sha256=' + createHmac('sha256', String(target.secret)).update(body).digest('hex')
    }
    if (target.headers && typeof target.headers === 'object') Object.assign(headers, target.headers)
    try {
      const controller = new AbortController()
      const timer = setTimeout(() => controller.abort(), 15000)
      const res = await fetchImpl(String(target.webhook), { method: 'POST', headers, body, signal: controller.signal })
      clearTimeout(timer)
      return `webhook answered ${res.status}`
    } catch (error) {
      return `webhook failed: ${error?.name === 'AbortError' ? 'timeout' : error?.message || error}`
    }
  }

  // A slow sweep catches work the event path missed: wake.json added or fixed
  // after the message arrived, a server restart, or a wake that hit its limit.
  const sweepMs = Math.max(1000, Number(readConfig().sweepSeconds || 30) * 1000)
  const sweeper = setInterval(() => sweep(), sweepMs)
  sweeper.unref?.()

  function sweep() {
    const { graceMs } = settings()
    const cutoff = Date.now() - graceMs
    for (const name of Object.keys(readConfig().agents)) {
      if (!store.data.agents[name]) continue
      const queued = store.queuedFor(name).filter((d) => (attempts.get(d.id) || 0) < settings().maxAttempts)
      if (queued.length && queued.some((d) => !d.createdAt || Date.parse(d.createdAt) <= cutoff || !Number.isFinite(Date.parse(d.createdAt)))) {
        schedule(name, 0)
      } else if (queued.length) {
        schedule(name, graceMs)
      }
    }
  }

  return {
    onDeliveries,
    isWakeable: (name) => !!targetFor(name),
    check,
    /** Re-check every agent with queued work (server start, config change). */
    sweep,
    close() {
      closed = true
      clearInterval(sweeper)
      for (const t of timers.values()) clearTimeout(t)
      timers.clear()
    },
  }
}

export function wakeFile(home) {
  return home ? join(home, 'wake.json') : ''
}

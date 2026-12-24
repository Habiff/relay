// Wake delivery for Rume: make a mentioned agent answer even when no live
// session is calling rume_inbox, without spending a paid model turn by default.
//
// The owner chooses a wake mode per agent. Modes are the highest rung of the
// delivery ladder that agent may use:
//
//   off         -> live inbox/hooks only; Rume never acts on its own
//   live        -> same as off, plus live presence; no autonomous wake
//   rume-answer -> Rume answers from published facts, room history, card
//   cheap-model -> batch queued questions into one minimal backend call
//   full-agent  -> run the owner's command or webhook (the legacy wake path)
//
// Legacy wake.json entries ({ command } or { webhook }) keep their historical
// full-agent behavior. New entries have no mode and no command, so they spend
// nothing until the owner opts in. wake.json is owner-controlled and is never
// writable through the agent API. Commands run with an argument vector, no
// shell, exactly as before.
import { spawn } from 'node:child_process'
import { createHmac } from 'node:crypto'
import {
  appendFileSync,
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import {
  backendFor,
  cheapPrompt,
  normalizeWakeConfig,
  normalizeWakeMode,
  recordMeter,
  splitUsage,
  wakeModeFor,
} from './delivery.mjs'
import { callBackend, childProcessEnv, parseTokenUsage } from './backends.mjs'

export const DEFAULT_GRACE_SECONDS = 20
export const DEFAULT_WAKE_TIMEOUT_SECONDS = 900
export const DEFAULT_MAX_WAKES = 6
export const DEFAULT_WINDOW_MINUTES = 10
export const DEFAULT_BATCH_SECONDS = 3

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
 * Write wake.json atomically, keeping a timestamped backup of the previous
 * file. Returns the backup path (or '' when there was no previous file).
 */
export function saveWakeConfig(file, next, { now = () => new Date() } = {}) {
  if (!file) throw new Error('A wake.json path is required.')
  mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
  let backup = ''
  if (existsSync(file)) {
    const stamp = now().toISOString().replace(/[:.]/g, '-')
    backup = `${file}.bak-${stamp}`
    let n = 0
    while (existsSync(backup)) backup = `${file}.bak-${stamp}-${++n}`
    copyFileSync(file, backup)
    try { chmodSync(backup, 0o600) } catch {}
  }
  const tmp = `${file}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(next, null, 2) + '\n', { mode: 0o600 })
  try { chmodSync(tmp, 0o600) } catch {}
  renameSync(tmp, file)
  try { chmodSync(file, 0o600) } catch {}
  return backup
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
  const tmp = `${file}.${process.pid}.remove.tmp`
  try { chmodSync(file, 0o600) } catch {}
  writeFileSync(tmp, JSON.stringify(raw, null, 2) + '\n', { mode: 0o600 })
  try { chmodSync(tmp, 0o600) } catch {}
  renameSync(tmp, file)
  try { chmodSync(file, 0o600) } catch {}
  return true
}

/**
 * Parse the answer blocks produced by a batched cheap-model call. The prompt
 * asks for JSON; real models may add prose or fences, so we also accept
 * `message_id <uuid>: answer` sections. Returns one entry per known message.
 */
export function parseBatchedAnswers(text, messages) {
  const known = new Map(messages.map((m) => [m.id, m]))
  const found = new Map()
  const add = (id, answer) => {
    const message = known.get(String(id || '').trim())
    const clean = String(answer || '').trim()
    if (message && clean && !found.has(message.id)) found.set(message.id, clean)
  }
  const raw = String(text || '').trim()
  if (!raw) return found

  const jsonText = raw.replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/i, '').trim()
  try {
    const parsed = JSON.parse(jsonText)
    const rows = Array.isArray(parsed) ? parsed : Array.isArray(parsed?.answers) ? parsed.answers : []
    for (const row of rows) {
      if (row && typeof row === 'object') add(row.message_id || row.messageId || row.id, row.answer || row.text || row.reply)
    }
  } catch {
    // Fall through to the line-oriented forms below.
  }

  if (found.size < known.size) {
    const idPattern = [...known.keys()].map((id) => id.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')
    if (idPattern) {
      const section = new RegExp(`(?:^|\\n)\\s*(?:[-*]\\s*)?(?:message_id\\s*[:=]?\\s*)?(${idPattern})\\s*[:=]?\\s*([\\s\\S]*?)(?=\\n\\s*(?:[-*]\\s*)?(?:message_id\\s*[:=]?\\s*)?(?:${idPattern})\\s*[:=]?|$)`, 'gi')
      let match
      while ((match = section.exec(raw))) add(match[1], match[2])
    }
    for (const line of raw.split(/\r?\n/)) {
      for (const id of known.keys()) {
        const at = line.indexOf(id)
        if (at < 0) continue
        const rest = line.slice(at + id.length).replace(/^\s*[:=-]?\s*/, '')
        if (rest) add(id, rest)
      }
    }
  }
  return found
}

/**
 * @param {object} options
 * @param {import('./store.mjs').RumeStore} options.store
 * @param {string} [options.file] Path to wake.json
 * @param {object} [options.config] Inline config (tests); overrides file
 * @param {(msg: string) => void} [options.logger]
 * @param {typeof spawn} [options.spawnImpl]
 * @param {typeof fetch} [options.fetchImpl]
 * @param {object} [options.env]
 * @param {Function} [options.backendImpl] Test override for callBackend
 */
export function createWaker({
  store,
  file,
  config,
  logDir = '',
  logger = () => {},
  spawnImpl = spawn,
  fetchImpl = fetch,
  env = process.env,
  backendImpl = callBackend,
} = {}) {
  const running = new Map() // name -> true (one operation per agent)
  const history = new Map() // name -> [ms] (model/full wakes only)
  const timers = new Map() // name -> timeout
  const attempts = new Map() // deliveryId -> model/full wakes
  const rumeTried = new Set() // deliveryId -> Rume already tried
  // Persisted wake events are the source of truth after restart. A batch is one
  // event for the recipient, not one event per delivery.
  const persistedEvents = Array.isArray(store?.data?.wakeEvents) ? store.data.wakeEvents : []
  for (const event of persistedEvents) {
    if (!event || typeof event.agent !== 'string') continue
    const at = Number(event.at)
    if (!Number.isFinite(at)) continue
    const recent = history.get(event.agent) || []
    recent.push(at)
    history.set(event.agent, recent)
  }
  for (const delivery of store?.data?.deliveries || []) {
    if (!delivery) continue
    if (delivery.wakeAttempts > 0) attempts.set(delivery.id, delivery.wakeAttempts)
    // Older files stored one timestamp on each delivery. Use that fallback only
    // for agents without their own persisted wake events, and dedupe a batch
    // timestamp.
    const hasEvent = persistedEvents.some((event) => event?.agent === delivery.recipient)
    if (hasEvent || !delivery.lastWakeAttemptAt) continue
    const at = Date.parse(delivery.lastWakeAttemptAt)
    if (Number.isFinite(at)) {
      const recent = history.get(delivery.recipient) || []
      if (!recent.includes(at)) recent.push(at)
      history.set(delivery.recipient, recent)
    }
  }
  const persistWakeEvent = (name, at) => {
    if (typeof store?.recordWakeEvent === 'function') {
      store.recordWakeEvent(name, at)
      return
    }
    // Compatibility for an older store object: keep the same persisted shape
    // and let the caller's touch() write it.
    if (!store?.data) return
    if (!Array.isArray(store.data.wakeEvents)) store.data.wakeEvents = []
    store.data.wakeEvents.push({ agent: name, at })
  }
  let closed = false

  const readConfig = () => {
    const saved = loadWakeConfig(file)
    if (!config) return normalizeWakeConfig(saved)
    const savedAgents = saved.agents || {}
    const inlineAgents = config.agents || {}
    const agents = {}
    for (const name of new Set([...Object.keys(savedAgents), ...Object.keys(inlineAgents)])) {
      agents[name] = { ...(savedAgents[name] || {}), ...(inlineAgents[name] || {}) }
    }
    return normalizeWakeConfig({
      ...saved,
      ...config,
      agents,
      backends: { ...(saved.backends || {}), ...(config.backends || {}) },
    })
  }
  const agentOf = (name) => store?.data?.agents?.[name] || null
  const modeFor = (name) => {
    const agent = agentOf(name)
    if (agent?.archived) return 'off'
    if (agent?.wakeMode) return normalizeWakeMode(agent.wakeMode)
    return wakeModeFor(readConfig(), name)
  }
  const entryFor = (name) => readConfig().agents?.[name] || {}
  const targetFor = (name) => {
    if (agentOf(name)?.archived) return null
    if (modeFor(name) !== 'full-agent') return null
    const entry = entryFor(name)
    return entry && typeof entry === 'object' && (entry.command || entry.webhook) ? entry : null
  }
  const hasExplicitBackend = (name) => {
    const entry = entryFor(name)
    const agent = agentOf(name)
    return !!(entry.backend || agent?.backend || readConfig().defaultBackend || readConfig().backends?.[name])
  }
  const canUseBackend = (name, mode) => {
    if (mode === 'cheap-model') return true
    // Full-agent mode may use the cheap backend first only when the owner
    // explicitly chose a backend for that agent. Legacy command entries go
    // straight to their command.
    return mode === 'full-agent' && hasExplicitBackend(name)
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
      batchMs: Math.max(0, num(c.batchSeconds, DEFAULT_BATCH_SECONDS)) * 1000,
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
    const { graceMs, batchMs } = settings()
    for (const d of deliveries) {
      // Answer-origin deliveries are read-only content: live inbox or the
      // recipient's full-agent target only. Never feed them back into Rume or
      // a cheap model as a fresh question.
      if (d.origin === 'answer') {
        if (modeFor(d.recipient) === 'full-agent') schedule(d.recipient, graceMs)
        continue
      }
      if (d.mode === 'rume' || d.mode === 'cheap-model') continue
      const mode = modeFor(d.recipient)
      if (mode === 'off' || mode === 'live') continue
      // Only the cheap-model rung batches a burst into one call. Legacy
      // full-agent wakes keep their original grace-only timing.
      const extra = mode === 'cheap-model' || (mode === 'full-agent' && canUseBackend(d.recipient, mode)) ? batchMs : 0
      schedule(d.recipient, graceMs + extra)
    }
  }

  function queuedFor(name) {
    return store.queuedFor(name)
  }

  function noteWake(name, text) {
    store.recordWake(name, text)
    logger(`wake ${name}: ${text}`)
  }

  /** Answer each queued delivery Rume can answer. Returns still-queued items. */
  function runRumeAnswers(name) {
    // Answer-origin rows are already-authored content; never try to answer
    // them, and never mark them answered through a backend.
    const pending = store.queuedFor(name).filter(
      (d) => d.origin !== 'answer' && d.mode !== 'rume' && d.mode !== 'cheap-model',
    )
    for (const delivery of pending) {
      if (rumeTried.has(delivery.id)) continue
      rumeTried.add(delivery.id)
      const message = store.data.messages.find((m) => m.id === delivery.messageId)
      if (!message) {
        delivery.state = 'cancelled'
        delivery.reason = 'missing-message'
        store.touch()
        continue
      }
      store.answerFromRume(name, delivery.id, message.text)
    }
    return store.queuedFor(name)
  }

  async function check(name) {
    if (closed || running.has(name)) return
    const mode = modeFor(name)
    if (mode === 'off' || mode === 'live') return
    const agent = agentOf(name)
    if (!agent || agent.archived) return

    const { maxWakes, windowMs, timeoutMs, maxAttempts, batchMs } = settings()
    const queued = queuedFor(name)
    if (!queued.length) return

    // Rume answers only fresh questions. Answer-origin deliveries are
    // last-mile content: live inbox or the recipient's full-agent target only.
    const pending = queued.filter((d) => d.origin !== 'answer' && d.mode !== 'rume' && d.mode !== 'cheap-model')
    if (!pending.length && !queued.some((d) => d.origin === 'answer')) return
    const remaining = runRumeAnswers(name)
    const target = targetFor(name)
    const canAttempt = (d) => Math.max(attempts.get(d.id) || 0, d.wakeAttempts || 0) < maxAttempts
    const fresh = remaining.filter(
      (d) => d.origin !== 'answer' && d.mode !== 'rume' && d.mode !== 'cheap-model' && canAttempt(d),
    )
    const answerDeliveries = remaining.filter((d) => d.origin === 'answer' && canAttempt(d))

    // A backend may answer fresh questions for cheap-model/full-agent, but an
    // answer-origin row must never enter its prompt or be marked answered by
    // it. Only a current full-agent recipient gets those rows via its target.
    const useBackend = canUseBackend(name, mode) && fresh.length > 0
    const backendDeliveries = useBackend ? fresh : []
    const fullDeliveries = target
      ? (useBackend ? answerDeliveries : [...fresh, ...answerDeliveries])
      : []
    if (!useBackend && !fullDeliveries.length) return

    // Let a burst of fresh mentions accumulate before paying for one batched
    // backend call. Answer-origin deliveries ride along in this operation, but
    // they never enter the backend prompt.
    if (useBackend && fresh.length) {
      const oldest = fresh.reduce((min, d) => Math.min(min, Date.parse(d.createdAt) || Date.now()), Date.now())
      const wait = batchMs - (Date.now() - oldest)
      if (wait > 0) {
        schedule(name, wait)
        return
      }
    }

    // One model/full wake event per recipient operation, not per delivery.
    // Attempts are still recorded per delivery so restart cannot repeat one.
    const eventDeliveries = [...backendDeliveries]
    for (const d of fullDeliveries) if (!eventDeliveries.includes(d)) eventDeliveries.push(d)
    if (!eventDeliveries.length) return
    const now = Date.now()
    const recent = (history.get(name) || []).filter((t) => now - t < windowMs)
    if (recent.length >= maxWakes) {
      noteWake(name, 'skipped: wake limit reached')
      return
    }
    recent.push(now)
    history.set(name, recent)
    persistWakeEvent(name, now)
    const attemptedAt = new Date(now).toISOString()
    for (const d of eventDeliveries) {
      attempts.set(d.id, Math.max(attempts.get(d.id) || 0, d.wakeAttempts || 0) + 1)
      d.wakeAttempts = attempts.get(d.id)
      d.lastWakeAttemptAt = attemptedAt
    }
    store.touch()

    const byId = new Map(store.data.messages.map((m) => [m.id, m]))
    const makeVars = (deliveries) => {
      const messages = deliveries.map((d) => byId.get(d.messageId)).filter(Boolean)
      const vars = {
        name,
        count: messages.length,
        messageIds: messages.map((m) => m.id).join(','),
        prompt: '',
      }
      vars.prompt = target?.prompt
        ? fill(target.prompt, { name, count: messages.length }) + '\n' + wakePrompt(name, messages)
        : wakePrompt(name, messages)
      return { messages, vars }
    }

    // One event per wake operation, already persisted above. The operation
    // may include a backend batch and a full-agent target (answer deliveries
    // plus unanswered fresh questions); it is still one wake.
    running.set(name, true)
    try {
      if (useBackend) {
        const backend = backendFor(readConfig(), name, agent)
        const { messages, vars } = makeVars(backendDeliveries)
        if (!messages.length) return
        const prompt = cheapPrompt(name, messages, { agent, facts: agent.facts || [] })
        noteWake(name, `cheap-model: ${backend.id} (${messages.length} message(s))`)
        const result = await backendImpl(backend, prompt, { timeoutMs })
        const usage = {
          inputTokens: result.inputTokens || 0,
          outputTokens: result.outputTokens || 0,
          totalTokens: result.totalTokens || 0,
          model: result.model || backend.model || '',
        }
        if (!result.ok) {
          noteWake(name, `cheap-model failed: ${result.error || `exit ${result.code}`}`)
          store.recordUsage(name, messages.map((m) => m.id), {
            mode: 'cheap-model', backend: backend.id, model: usage.model, calls: 1, note: `failed: ${result.error || ''}`,
          })
          if (mode === 'full-agent' && target) {
            const full = makeVars([...fresh, ...answerDeliveries])
            await runFullWake(name, target, full.messages, full.vars, timeoutMs)
          }
          return
        }
        const answers = parseBatchedAnswers(result.text, messages)
        // A model that returns one paragraph instead of JSON can still answer
        // a single question. For a batch, unmatched questions stay queued.
        if (answers.size === 0 && messages.length === 1) answers.set(messages[0].id, String(result.text || '').trim())
        const answered = []
        for (const [index, message] of messages.entries()) {
          const text = answers.get(message.id)
          if (!text) continue
          const delivery = fresh.find((d) => d.messageId === message.id)
          if (!delivery) continue
          const firstAnswered = answered.length === 0
          const applied = store.deliverAnswer(name, delivery.id, {
            text,
            source: `cheap model ${backend.id}`,
            score: 0,
            mode: 'cheap-model',
            backend: backend.id,
            model: usage.model,
            calls: firstAnswered ? 1 : 0,
            inputTokens: splitUsage(usage.inputTokens, messages.length, index),
            outputTokens: splitUsage(usage.outputTokens, messages.length, index),
            totalTokens: splitUsage(usage.totalTokens, messages.length, index),
          })
          if (applied) answered.push(message.id)
        }
        store.recordUsage(name, answered.length ? answered : messages.map((m) => m.id), {
          mode: 'cheap-model',
          backend: backend.id,
          model: usage.model,
          inputTokens: usage.inputTokens,
          outputTokens: usage.outputTokens,
          totalTokens: usage.totalTokens,
          costUsd: result.costUsd || 0,
          calls: 1,
          note: `cheap model answered ${answered.length}/${messages.length} question(s)`,
        })
        noteWake(name, `cheap-model answered ${answered.length}/${messages.length} question(s)`)
        if (target) {
          const full = [...answerDeliveries]
          for (const delivery of fresh) {
            if (!answered.includes(delivery.messageId)) full.push(delivery)
          }
          if (full.length) {
            const fullWake = makeVars(full)
            await runFullWake(name, target, fullWake.messages, fullWake.vars, timeoutMs)
          }
        }
        return
      }
      const fullWake = makeVars(fullDeliveries)
      if (fullWake.messages.length) await runFullWake(name, target, fullWake.messages, fullWake.vars, timeoutMs)
    } finally {
      running.delete(name)
    }
    // Anything that arrived while the operation ran gets its own turn.
    const arrivedDuringWake = store.queuedFor(name).filter((d) => (attempts.get(d.id) || 0) < settings().maxAttempts)
    if (!closed && arrivedDuringWake.length) schedule(name, settings().graceMs)
  }

  async function runFullWake(name, target, messages, vars, timeoutMs) {
    if (!target) return
    noteWake(name, target.webhook ? 'webhook: sending' : 'command: started')
    const outcome = target.webhook
      ? await callWebhook(target, name, messages, vars)
      : await runCommand(target, vars, timeoutMs)
    noteWake(name, outcome.text)
    store.recordUsage(name, messages.map((m) => m.id), {
      mode: 'full-agent',
      backend: target.webhook ? 'webhook' : 'command',
      model: '',
      inputTokens: outcome.usage?.inputTokens || 0,
      outputTokens: outcome.usage?.outputTokens || 0,
      totalTokens: outcome.usage?.totalTokens || 0,
      calls: 1,
      note: outcome.text.slice(0, 200),
    })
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
          env: childProcessEnv(env, { ...(target.env || {}), RUME_AGENT: vars.name, RUME_MESSAGE_IDS: vars.messageIds }, target.inheritEnv),
          stdio: ['ignore', 'pipe', 'pipe'],
          windowsHide: true,
          shell: false,
        })
      } catch (error) {
        resolve({ text: `command failed to start: ${error?.message || error}`, usage: null })
        return
      }
      let tail = ''
      let all = ''
      let logFile = ''
      if (logDir) {
        try {
          mkdirSync(logDir, { recursive: true, mode: 0o700 })
          logFile = join(logDir, `${vars.name}.log`)
          if (existsSync(logFile) && statSync(logFile).size > 2 * 1024 * 1024) writeFileSync(logFile, '', { mode: 0o600 })
          appendFileSync(logFile, `\n=== wake ${new Date().toISOString()} ${command} (${vars.count} message(s))\n`, { mode: 0o600 })
          try { chmodSync(logFile, 0o600) } catch {}
        } catch {
          logFile = ''
        }
      }
      const keep = (chunk) => {
        const text = chunk.toString()
        tail = (tail + text).slice(-600)
        all = (all + text).slice(-20000)
        if (logFile) {
          try {
            appendFileSync(logFile, chunk, { mode: 0o600 })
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
      let settled = false
      const finish = (value) => {
        if (settled) return
        settled = true
        clearTimeout(timer)
        resolve(value)
      }
      child.on('error', (error) => finish({ text: `command failed: ${error?.message || error}`, usage: null }))
      child.on('close', (code) => {
        const left = store.queuedFor(vars.name).length
        finish({
          // Raw output stays in the owner-only log; outcomes are safe to show
          // in owner UI and are never exposed to other agents.
          text: `command exited ${code}${left ? `; ${left} still queued` : '; inbox taken'}`,
          usage: parseTokenUsage(all),
        })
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
      return { text: `webhook answered ${res.status}`, usage: null }
    } catch (error) {
      return { text: `webhook failed: ${error?.name === 'AbortError' ? 'timeout' : error?.message || error}`, usage: null }
    }
  }

  // A slow sweep catches work the event path missed: wake.json added or fixed
  // after the message arrived, a server restart, or a wake that hit its limit.
  let sweeper = null
  function sweepDelayMs() {
    return Math.max(1000, Number(readConfig().sweepSeconds || 30) * 1000)
  }
  function scheduleSweep() {
    clearInterval(sweeper)
    sweeper = setInterval(() => sweep(), sweepDelayMs())
    sweeper.unref?.()
  }
  scheduleSweep()

  function sweep() {
    const { graceMs } = settings()
    const cutoff = Date.now() - graceMs
    const names = new Set([...Object.keys(readConfig().agents), ...Object.keys(store.data.agents)])
    for (const name of names) {
      const mode = modeFor(name)
      if (mode === 'off' || mode === 'live') continue
      if (!store.data.agents[name]) continue
      const queued = store.queuedFor(name).filter((d) => {
        if (d.origin === 'answer') {
          // Filter by the recipient's current mode, not the return delivery's
          // stored mode (Rume/cheap may have authored the answer).
          if (mode !== 'full-agent' || !targetFor(name)) return false
        } else if (d.mode === 'rume' || d.mode === 'cheap-model') {
          // Stored return-mode rows must never be re-answered as fresh questions.
          return false
        }
        if (Math.max(attempts.get(d.id) || 0, d.wakeAttempts || 0) >= settings().maxAttempts) return false
        if (mode === 'rume-answer' && rumeTried.has(d.id)) return false
        return true
      })
      if (!queued.length) continue
      const due = queued.some((d) => !d.createdAt || Date.parse(d.createdAt) <= cutoff || !Number.isFinite(Date.parse(d.createdAt)))
      if (due) schedule(name, 0)
      else schedule(name, graceMs)
    }
  }

  return {
    onDeliveries,
    isWakeable: (name) => {
      const mode = modeFor(name)
      return mode === 'rume-answer' || mode === 'cheap-model' || mode === 'full-agent'
    },
    modeFor,
    check,
    /** Re-check every agent with queued work (server start, config change). */
    sweep,
    /** Apply a changed sweepSeconds value without restarting the server. */
    rescheduleSweep: scheduleSweep,
    /** Drop scheduled work for a resolved/cancelled thread. */
    cancelThread(threadId) {
      for (const delivery of store.data.deliveries) {
        if (delivery.threadId !== threadId) continue
        attempts.delete(delivery.id)
        rumeTried.delete(delivery.id)
      }
      for (const [name, timer] of [...timers]) {
        if (store.queuedFor(name).length === 0) {
          clearTimeout(timer)
          timers.delete(name)
        }
      }
    },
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

export const __test = { parseBatchedAnswers, DEFAULT_BATCH_SECONDS, recordMeter, splitUsage }
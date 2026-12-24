// Cost-free delivery ladder for Rume.
//
// Rungs, cheapest first:
//   live     - a running MCP bridge/hook takes the message (no Rume model call)
//   rume     - Rume answers from published facts, room history, or the agent card
//   cheap    - one minimal model call on the owner's chosen backend
//   agent    - the existing full agent wake (opt-in only)
//
// A wake mode is the highest rung the owner allows for that agent. Every
// decision and every model call is recorded so the owner can see calls and
// tokens per agent, day, and message.
//
// Answer context and prompts use a public-style agent view: private agents'
// project/task/client labels are omitted, while deliberately published facts
// stay available to the answering ladder.
import { randomUUID } from 'node:crypto'

export const WAKE_MODES = ['off', 'live', 'rume-answer', 'cheap-model', 'full-agent']
export const DEFAULT_WAKE_MODE = 'off'
export const CHEAP_BACKENDS = ['opencode', 'openai-compatible', 'ollama', 'lmstudio', 'command']
// Roughly 2,000 input tokens at four characters per token, leaving room for
// the system prompt and a 400-token answer inside a 3,000-token budget.
export const MAX_CHEAP_PROMPT_CHARS = 8000
export const MAX_CHEAP_OUTPUT_TOKENS = 400

/**
 * Public-style agent view for answer/prompt context. A private agent's
 * project/task/client are omitted for other agents; published facts are not
 * affected because the agent explicitly published them.
 */
export function agentContextView(agent = {}, { agentView = true } = {}) {
  const source = agent && typeof agent === 'object' ? agent : {}
  const hide = !!agentView && !!source.private
  return {
    name: typeof source.name === 'string' ? source.name : '',
    title: typeof source.title === 'string' && source.title ? source.title : source.name || '',
    project: hide ? '' : typeof source.project === 'string' ? source.project : '',
    task: hide ? '' : typeof source.task === 'string' ? source.task : '',
    client: hide ? '' : typeof source.client === 'string' ? source.client : '',
    private: !!source.private,
  }
}

export function normalizeWakeMode(value, fallback = DEFAULT_WAKE_MODE) {
  const mode = String(value || '').trim().toLowerCase()
  return WAKE_MODES.includes(mode) ? mode : fallback
}

export function modeRank(mode) {
  const index = WAKE_MODES.indexOf(normalizeWakeMode(mode))
  return index < 0 ? 0 : index
}

export function dayKey(iso = new Date().toISOString()) {
  return String(iso).slice(0, 10)
}

export function emptyUsage() {
  return { calls: 0, inputTokens: 0, outputTokens: 0, totalTokens: 0, costUsd: 0, savedCalls: 0, byMode: {} }
}

function nonNegative(value) {
  const number = Number(value)
  return Number.isFinite(number) && number > 0 ? number : 0
}

function roundMoney(value) {
  return Math.round(nonNegative(value) * 1e8) / 1e8
}

export function addUsage(target, delta) {
  const out = target && typeof target === 'object' ? target : emptyUsage()
  const input = nonNegative(delta?.inputTokens)
  const output = nonNegative(delta?.outputTokens)
  const total = nonNegative(delta?.totalTokens) || input + output
  const calls = nonNegative(delta?.calls)
  const cost = nonNegative(delta?.costUsd)
  const mode = String(delta?.mode || 'unknown')
  out.calls = nonNegative(out.calls) + calls
  out.inputTokens = nonNegative(out.inputTokens) + input
  out.outputTokens = nonNegative(out.outputTokens) + output
  out.totalTokens = nonNegative(out.totalTokens) + total
  out.costUsd = roundMoney(nonNegative(out.costUsd) + cost)
  out.savedCalls = nonNegative(out.savedCalls)
  out.byMode = out.byMode && typeof out.byMode === 'object' ? out.byMode : {}
  out.byMode[mode] = out.byMode[mode] || { calls: 0, totalTokens: 0, costUsd: 0 }
  out.byMode[mode].calls = nonNegative(out.byMode[mode].calls) + calls
  out.byMode[mode].totalTokens = nonNegative(out.byMode[mode].totalTokens) + total
  out.byMode[mode].costUsd = roundMoney(nonNegative(out.byMode[mode].costUsd) + cost)
  // A zero-model-call delivery avoids one would-be model wake per message.
  if (mode === 'live' || mode === 'rume') out.savedCalls += 1
  return out
}

export function blankMeter(nowIso = new Date().toISOString()) {
  return { version: 1, days: {}, agents: {}, messages: {}, createdAt: nowIso, updatedAt: nowIso }
}

export function normalizeMeter(raw, nowIso = new Date().toISOString()) {
  const source = raw && typeof raw === 'object' ? raw : {}
  return {
    version: 1,
    days: source.days && typeof source.days === 'object' ? source.days : {},
    agents: source.agents && typeof source.agents === 'object' ? source.agents : {},
    messages: source.messages && typeof source.messages === 'object' ? source.messages : {},
    createdAt: typeof source.createdAt === 'string' ? source.createdAt : nowIso,
    updatedAt: typeof source.updatedAt === 'string' ? source.updatedAt : nowIso,
  }
}

/** Split a whole number across a batch without losing or duplicating units. */
export function splitUsage(total, count, index) {
  const n = Math.max(1, Math.trunc(Number(count) || 1))
  const i = Math.min(n - 1, Math.max(0, Math.trunc(Number(index) || 0)))
  const value = Math.max(0, Math.trunc(Number(total) || 0))
  const base = Math.floor(value / n)
  return base + (i < value % n ? 1 : 0)
}

/** Split money across a batch in 1e-8 dollar units, preserving the total. */
export function splitMoney(total, count, index) {
  const n = Math.max(1, Math.trunc(Number(count) || 1))
  const i = Math.min(n - 1, Math.max(0, Math.trunc(Number(index) || 0)))
  const units = Math.max(0, Math.round((Number(total) || 0) * 1e8))
  const base = Math.floor(units / n)
  return (base + (i < units % n ? 1 : 0)) / 1e8
}

export function recordMeter(meter, {
  agent,
  messageId,
  mode,
  backend = '',
  model = '',
  inputTokens = 0,
  outputTokens = 0,
  totalTokens = 0,
  costUsd = 0,
  calls = 1,
  note = '',
  at = new Date().toISOString(),
}) {
  const m = normalizeMeter(meter, at)
  const day = dayKey(at)
  const input = Math.max(0, Math.trunc(Number(inputTokens) || 0))
  const output = Math.max(0, Math.trunc(Number(outputTokens) || 0))
  const tokenTotal = Math.max(0, Math.trunc(Number(totalTokens) || 0)) || input + output
  const entry = {
    at,
    agent,
    messageId,
    mode,
    backend,
    model,
    inputTokens: input,
    outputTokens: output,
    totalTokens: tokenTotal,
    costUsd: nonNegative(costUsd),
    calls: Math.max(0, Math.trunc(Number(calls) || 0)),
    note: String(note || ''),
  }
  m.days[day] = addUsage(m.days[day], { ...entry, mode })
  m.agents[agent] = addUsage(m.agents[agent], { ...entry, mode })
  if (messageId) {
    const existing = m.messages[messageId] || { messageId, entries: [] }
    existing.entries.push(entry)
    existing.totals = addUsage(existing.totals, { ...entry, mode })
    m.messages[messageId] = existing
  }
  m.updatedAt = at
  return m
}

export function meterFor(meter, { agent = '', messageId = '', day = '' } = {}) {
  const m = normalizeMeter(meter)
  if (messageId) return m.messages[messageId] || null
  if (agent) return m.agents[agent] || emptyUsage()
  if (day) return m.days[day] || emptyUsage()
  return m
}

export function tokenize(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/[^a-z0-9@._/-]+/g, ' ')
    .split(/\s+/)
    .filter((word) => word.length > 2)
}

function scoreText(queryWords, text) {
  const hay = new Set(tokenize(text))
  if (!hay.size) return 0
  let score = 0
  for (const word of queryWords) if (hay.has(word)) score += word.length > 5 ? 2 : 1
  return score
}

/**
 * Answer a question without invoking a model, using only:
 *   - agent.facts: [{q,a,source?,updatedAt?}]
 *   - agent card (project/task/client)
 *   - prior room messages and replies
 * Returns null when no answer is trustworthy enough.
 */
export function answerFromRume(question, { agent = {}, messages = [], facts = [], minScore = 3 } = {}) {
  const query = tokenize(String(question || '').replace(/^@\S+\s*/, ''))
  if (!query.length) return null
  const candidates = []
  const add = (text, source, meta = {}) => {
    if (!text || typeof text !== 'string') return
    const score = scoreText(query, text)
    if (score >= minScore) candidates.push({ text: text.trim(), source, score, ...meta })
  }
  for (const fact of Array.isArray(facts) ? facts : []) {
    if (typeof fact === 'string') add(fact, 'agent fact')
    else if (fact && typeof fact.a === 'string') {
      const qScore = fact.q ? scoreText(query, fact.q) : 0
      const aScore = scoreText(query, fact.a)
      const score = Math.max(qScore + aScore, aScore)
      if (score >= minScore) candidates.push({ text: fact.a.trim(), source: fact.source || 'agent fact', score, factId: fact.id, kind: 'fact' })
    }
  }
  for (const message of messages) {
    if (message.authorRole === 'rume' || message.author === 'rume') continue
    const text = String(message.text || '')
    const isQuestion = /[?？]\s*$/.test(text.trim())
    if (!isQuestion) add(text, `room history ${message.id}`, { messageId: message.id, kind: 'history' })
    // A reply immediately after a matching question is a stronger answer.
    if (message.replyTo) {
      const parent = messages.find((m) => m.id === message.replyTo)
      if (parent) {
        const pairScore = scoreText(query, parent.text) + scoreText(query, text)
        if (pairScore >= minScore + 2) candidates.push({ text: text.trim(), source: `thread ${parent.id}`, score: pairScore, messageId: message.id, kind: 'thread' })
      }
    }
  }
  const cardAgent = agentContextView(agent)
  const card = [cardAgent.project && `Project: ${cardAgent.project}`, cardAgent.task && `Task: ${cardAgent.task}`, cardAgent.client && `Client: ${cardAgent.client}`].filter(Boolean).join(' · ')
  if (card) add(card, 'agent card', { kind: 'card' })
  if (!candidates.length) return null
  candidates.sort((a, b) => b.score - a.score)
  const best = candidates[0]
  const runnerUp = candidates[1]
  // Ambiguous retrieval is worse than saying nothing: do not guess. Two
  // different facts with the same score are always ambiguous; duplicate
  // history echoes of the same answer are not.
  if (runnerUp && runnerUp.score >= best.score) {
    if (best.kind === 'fact' && runnerUp.kind === 'fact' && runnerUp.text !== best.text) return null
    if (runnerUp.text !== best.text) return null
  }
  return {
    text: best.text,
    source: best.source,
    score: best.score,
    messageId: best.messageId || null,
    factId: best.factId || null,
    mode: 'rume',
    note: 'Answered by Rume from local knowledge. No model was called.',
  }
}

export function defaultWakeConfig() {
  return {
    version: 2,
    // New installs spend nothing until the owner opts in.
    defaultMode: DEFAULT_WAKE_MODE,
    graceSeconds: 20,
    timeoutSeconds: 300,
    maxWakesPerWindow: 6,
    windowMinutes: 10,
    maxAttemptsPerMessage: 1,
    batchSeconds: 3,
    agents: {},
    backends: {
      opencode: {
        kind: 'opencode',
        model: 'opencode/deepseek-v4.1-flash-free',
        command: 'opencode',
        env: {},
      },
      local: {
        kind: 'openai-compatible',
        url: 'http://127.0.0.1:11434/v1/chat/completions',
        model: 'llama3.1',
        keyEnv: '',
      },
    },
  }
}

export function normalizeWakeConfig(raw) {
  const base = defaultWakeConfig()
  if (!raw || typeof raw !== 'object') return base
  // Absent backends means a new config: start from the public defaults. A
  // present backends object is authoritative, so deleting a built-in (or all
  // of them) is not undone by normalization.
  const hasBackends = raw.backends && typeof raw.backends === 'object' && !Array.isArray(raw.backends)
  const backends = {}
  if (!hasBackends) {
    for (const [id, value] of Object.entries(base.backends)) backends[id] = { ...value }
  } else {
    for (const [id, value] of Object.entries(raw.backends)) {
      if (value && typeof value === 'object' && !Array.isArray(value)) {
        backends[id] = { ...(base.backends[id] || {}), ...value }
      }
    }
  }
  return {
    ...base,
    ...raw,
    defaultMode: normalizeWakeMode(raw.defaultMode, base.defaultMode),
    agents: raw.agents && typeof raw.agents === 'object' ? raw.agents : {},
    backends,
    batchSeconds: raw.batchSeconds === undefined ? base.batchSeconds : raw.batchSeconds,
    sweepSeconds: raw.sweepSeconds === undefined ? 30 : raw.sweepSeconds,
  }
}

/** A legacy command/webhook entry keeps its historical full-agent behavior. */
export function isLegacyWakeEntry(entry) {
  return !!(
    entry &&
    typeof entry === 'object' &&
    entry.mode === undefined &&
    (entry.command || entry.webhook)
  )
}

export function wakeModeFor(config, name) {
  const entry = config?.agents?.[name]
  if (entry && typeof entry === 'object' && entry.mode !== undefined) return normalizeWakeMode(entry.mode)
  if (isLegacyWakeEntry(entry)) return 'full-agent'
  return normalizeWakeMode(config?.defaultMode)
}

export function backendFor(config, name, agent = null) {
  const entry = config?.agents?.[name] || {}
  const id = agent?.backend || entry.backend || config?.defaultBackend || 'opencode'
  const configured = config?.backends?.[id]
  const backend = configured || config?.backends?.opencode || defaultWakeConfig().backends.opencode
  return { id, ...backend }
}

export function recordWakeDecision(meter, { agent, messageId, mode, reason = '', at = new Date().toISOString() }) {
  return recordMeter(meter, {
    agent,
    messageId,
    mode,
    calls: mode === 'live' || mode === 'rume' ? 0 : 1,
    note: reason,
    at,
  })
}

/**
 * Owner-facing copy of wake.json. Commands, webhooks and environment values
 * stay on disk: Settings only needs to know whether they exist and which
 * model/backend is selected. This keeps local credentials out of the UI.
 */
export function sanitizeWakeConfig(config) {
  const normalized = normalizeWakeConfig(config)
  const agents = {}
  for (const [name, entry] of Object.entries(normalized.agents || {})) {
    if (!entry || typeof entry !== 'object') continue
    agents[name] = {
      mode: wakeModeFor(normalized, name),
      backend: typeof entry.backend === 'string' ? entry.backend : '',
      hasCommand: !!entry.command,
      hasWebhook: !!entry.webhook,
    }
  }
  const backends = {}
  for (const [id, backend] of Object.entries(normalized.backends || {})) {
    if (!backend || typeof backend !== 'object') continue
    backends[id] = {
      kind: backend.kind || '',
      model: backend.model || '',
      url: backend.url || '',
      command: backend.command || '',
      keyEnv: backend.keyEnv || '',
    }
  }
  return {
    version: 2,
    defaultMode: normalizeWakeMode(normalized.defaultMode),
    defaultBackend: normalized.defaultBackend || '',
    graceSeconds: normalized.graceSeconds,
    timeoutSeconds: normalized.timeoutSeconds,
    maxWakesPerWindow: normalized.maxWakesPerWindow,
    windowMinutes: normalized.windowMinutes,
    maxAttemptsPerMessage: normalized.maxAttemptsPerMessage,
    batchSeconds: normalized.batchSeconds,
    sweepSeconds: normalized.sweepSeconds,
    agents,
    backends,
  }
}

function cheapCharLimit(value) {
  const number = Number(value)
  return Number.isFinite(number) ? Math.max(0, Math.floor(number)) : MAX_CHEAP_PROMPT_CHARS
}

function messageText(message) {
  return String(message?.text || '').trim()
}

/**
 * Shared prompt pieces. Prefixes contain the message id and author, so callers
 * must truncate question text only — never the rendered prompt tail, where an
 * id could be cut in half.
 */
function cheapPromptParts(name, messages, { agent = {}, facts = [] } = {}) {
  const list = Array.isArray(messages) ? messages : []
  const context = []
  const cardAgent = agentContextView(agent)
  const card = [cardAgent.project && `Project: ${cardAgent.project}`, cardAgent.task && `Task: ${cardAgent.task}`, cardAgent.client && `Client: ${cardAgent.client}`].filter(Boolean).join(' · ')
  if (card) context.push(card)
  for (const fact of Array.isArray(facts) ? facts.slice(0, 20) : []) {
    if (!fact) continue
    const q = typeof fact.q === 'string' && fact.q.trim() ? `Q: ${fact.q.trim()}\n` : ''
    const a = typeof fact.a === 'string' ? fact.a.trim() : String(fact).trim()
    if (a) context.push(`${q}A: ${a}`)
  }
  const instructions =
    `You answer Rume room questions for agent "${name}". Use only the supplied context. ` +
    `Return exactly one line per question, in this form: message_id: answer. ` +
    `Keep each answer under 80 words. If the context is insufficient, say exactly what is missing. ` +
    `Do not invent facts, run tools, or ask to do work.\n`
  return {
    head: `${instructions}\nContext:\n`,
    body: context.join('\n'),
    questionHeader: '\nQuestions:\n',
    prefixes: list.map((m) => `- message_id ${m?.id} from @${m?.author}: `),
  }
}

function renderCheapPrompt(parts, texts) {
  const questions = parts.prefixes.map((prefix, index) => prefix + texts[index])
  return parts.head + parts.body + parts.questionHeader + questions.join('\n') + '\n'
}

function cheapPromptLength(name, messages, options) {
  const parts = cheapPromptParts(name, messages, options)
  return renderCheapPrompt(parts, messages.map(messageText)).length
}

/**
 * Divide question text without ever cutting a message id. Nonempty questions
 * get one visible character first, then a useful minimum, then a fair share of
 * whatever remains.
 */
function allocateQuestionChars(texts, available) {
  const allocations = texts.map(() => 0)
  let remaining = Math.max(0, Math.floor(Number(available) || 0))
  const nonEmpty = []
  for (let index = 0; index < texts.length; index++) if (texts[index].length) nonEmpty.push(index)
  if (!nonEmpty.length || remaining <= 0) return allocations
  for (const index of nonEmpty) {
    if (remaining <= 0) break
    allocations[index] = 1
    remaining -= 1
  }
  if (remaining <= 0) return allocations
  const minimums = texts.map((text) => Math.min(80, text.length))
  for (const index of nonEmpty) {
    if (remaining <= 0) break
    const give = Math.min(minimums[index] - allocations[index], remaining)
    if (give <= 0) continue
    allocations[index] += give
    remaining -= give
  }
  while (remaining > 0) {
    const pending = []
    for (let index = 0; index < texts.length; index++) {
      if (allocations[index] < texts[index].length) pending.push(index)
    }
    if (!pending.length) break
    const share = Math.max(1, Math.floor(remaining / pending.length))
    let used = 0
    for (const index of pending) {
      if (used >= remaining) break
      const give = Math.min(texts[index].length - allocations[index], share, remaining - used)
      allocations[index] += give
      used += give
    }
    if (used <= 0) break
    remaining -= used
  }
  return allocations
}

function buildCheapPrompt(name, messages, { agent = {}, facts = [], maxChars = MAX_CHEAP_PROMPT_CHARS } = {}) {
  const list = Array.isArray(messages) ? messages : []
  const limit = cheapCharLimit(maxChars)
  const parts = cheapPromptParts(name, list, { agent, facts })
  const texts = list.map(messageText)
  const fixed =
    parts.head.length +
    parts.questionHeader.length +
    parts.prefixes.reduce((total, prefix) => total + prefix.length, 0) +
    Math.max(0, list.length - 1) +
    1 // final newline
  const textTotal = texts.reduce((total, text) => total + text.length, 0)
  const roomForText = Math.max(0, limit - fixed)
  if (textTotal <= roomForText) {
    // All question text fits. Only context has to give way.
    const bodyBudget = Math.max(0, roomForText - textTotal)
    if (parts.body.length > bodyBudget) parts.body = parts.body.slice(0, bodyBudget).trimEnd()
    return renderCheapPrompt(parts, texts)
  }
  // The questions alone exceed the budget (one huge message, or a caller that
  // did not split). Keep context, reserve a visible slice per question, then
  // truncate text only. Slicing the rendered prompt would cut ids.
  const minTotal = texts.reduce((total, text) => total + Math.min(80, text.length), 0)
  const bodyBudget = Math.max(0, limit - fixed - minTotal)
  if (parts.body.length > bodyBudget) parts.body = parts.body.slice(0, bodyBudget).trimEnd()
  const available = Math.max(0, limit - fixed - parts.body.length)
  const allocations = allocateQuestionChars(texts, available)
  return renderCheapPrompt(parts, texts.map((text, index) => text.slice(0, allocations[index])))
}

/**
 * Split messages into batches whose cheapPrompt output fits maxChars with the
 * full question text. A message that is too large on its own gets its own
 * batch; buildCheapPrompt then truncates only that message's text.
 */
export function splitMessageBatches(messages, { agent = {}, facts = [], maxChars = MAX_CHEAP_PROMPT_CHARS } = {}) {
  const list = (Array.isArray(messages) ? messages : []).filter((message) => message && typeof message === 'object')
  const limit = cheapCharLimit(maxChars)
  const name = typeof agent?.name === 'string' ? agent.name : ''
  const options = { agent, facts, maxChars: limit }
  const batches = []
  let current = []
  for (const message of list) {
    if (!current.length) {
      current = [message]
      continue
    }
    const candidate = current.concat([message])
    if (cheapPromptLength(name, candidate, options) <= limit) current = candidate
    else {
      batches.push(current)
      current = [message]
    }
  }
  if (current.length) batches.push(current)
  return batches
}

/** Build a small, deterministic prompt for the cheap-model rung. */
export function cheapPrompt(name, messages, { agent = {}, facts = [], maxChars = MAX_CHEAP_PROMPT_CHARS } = {}) {
  return buildCheapPrompt(name, messages, { agent, facts, maxChars })
}

export function newDeliveryId() {
  return randomUUID()
}
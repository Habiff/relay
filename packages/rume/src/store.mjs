// Data store for Rume: one JSON document, atomic writes, explicit delivery rules.
// Zero runtime dependencies. See docs/architecture.md for the data model.
import { randomUUID } from 'node:crypto'
import { copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs'
import { dirname } from 'node:path'
import { SERVICE, validateAgentName, validateChannelName } from './config.mjs'

export const DATA_VERSION = 1
export const MAX_TEXT = 8000
export const MAX_TITLE = 80
export const MAX_PROJECT = 80
export const MAX_TASK = 120
export const MAX_TOPIC = 160
export const MAX_CLIENT = 40
export const DEFAULT_PAIR_LIMIT = 20
export const DEFAULT_PAIR_WINDOW_MS = 10 * 60 * 1000
export const DEFAULT_ONLINE_WINDOW_MS = 30 * 1000
export const GENERAL_TOPIC = 'Team-wide questions and handoffs'

/** An expected, user-facing failure. The HTTP layer maps status and message. */
export class RumeError extends Error {
  constructor(message, status = 400, code = 'bad-request') {
    super(message)
    this.name = 'RumeError'
    this.status = status
    this.code = code
  }
}

function clampInt(value, min, max, fallback) {
  const n = Number(value)
  if (!Number.isFinite(n)) return fallback
  return Math.min(max, Math.max(min, Math.trunc(n)))
}

function clampText(value, max) {
  if (value === undefined || value === null) return undefined
  return String(value).trim().slice(0, max)
}

function toBool(value) {
  if (typeof value === 'boolean') return value
  if (typeof value === 'string') return ['1', 'true', 'yes', 'on'].includes(value.toLowerCase())
  return !!value
}

function isoAt(ms) {
  return new Date(ms).toISOString()
}

/** Pull @name and @team mentions out of message text, in first-seen order. */
export function parseMentions(text) {
  const names = []
  const seen = new Set()
  const re = /(^|[^A-Za-z0-9_-])@([A-Za-z0-9][A-Za-z0-9-]*)/g
  let match
  while ((match = re.exec(String(text || '')))) {
    const name = match[2].toLowerCase()
    if (!name || seen.has(name)) continue
    seen.add(name)
    names.push(name)
  }
  return names
}

export function createEmptyData(nowIso) {
  return {
    version: DATA_VERSION,
    workspace: { id: randomUUID(), name: 'Habiff Rume', createdAt: nowIso },
    settings: { paused: false, defaultAgent: null },
    agents: {},
    channels: [{ name: 'general', topic: GENERAL_TOPIC, createdAt: nowIso }],
    messages: [],
    deliveries: [],
    pairLog: [],
  }
}

function normalizeAgent(raw, nowIso) {
  if (!raw || typeof raw !== 'object' || typeof raw.name !== 'string' || !raw.name) return null
  const name = raw.name
  return {
    name,
    title: typeof raw.title === 'string' && raw.title.trim() ? raw.title.trim().slice(0, MAX_TITLE) : name,
    project: typeof raw.project === 'string' ? raw.project.slice(0, MAX_PROJECT) : '',
    task: typeof raw.task === 'string' ? raw.task.slice(0, MAX_TASK) : '',
    private: !!raw.private,
    client: typeof raw.client === 'string' && raw.client ? raw.client.slice(0, MAX_CLIENT) : 'mcp',
    lastSeen: typeof raw.lastSeen === 'string' ? raw.lastSeen : null,
    registeredAt: typeof raw.registeredAt === 'string' ? raw.registeredAt : nowIso,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : nowIso,
    archived: !!raw.archived,
    pinned: !!raw.pinned,
    lastWake: raw.lastWake && typeof raw.lastWake === 'object' ? { at: String(raw.lastWake.at || ''), outcome: String(raw.lastWake.outcome || '') } : null,
  }
}

function normalizeMessage(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || typeof raw.threadId !== 'string') return null
  if (typeof raw.text !== 'string') return null
  return {
    id: raw.id,
    channel: typeof raw.channel === 'string' ? raw.channel : 'general',
    author: typeof raw.author === 'string' ? raw.author : 'owner',
    authorRole: raw.authorRole === 'agent' ? 'agent' : 'owner',
    text: raw.text,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    replyTo: typeof raw.replyTo === 'string' && raw.replyTo ? raw.replyTo : null,
    threadId: raw.threadId,
    mentions: Array.isArray(raw.mentions) ? raw.mentions.filter((m) => typeof m === 'string') : [],
    unknown: Array.isArray(raw.unknown) ? raw.unknown.filter((m) => typeof m === 'string') : [],
    archived: Array.isArray(raw.archived) ? raw.archived.filter((m) => typeof m === 'string') : [],
    resolved: !!raw.resolved,
    resolvedAt: typeof raw.resolvedAt === 'string' ? raw.resolvedAt : null,
    resolvedBy: typeof raw.resolvedBy === 'string' ? raw.resolvedBy : null,
    paused: !!raw.paused,
    loopBlocked: !!raw.loopBlocked,
    routed: typeof raw.routed === 'string' ? raw.routed : null,
  }
}

function normalizeDelivery(raw) {
  if (!raw || typeof raw !== 'object' || typeof raw.id !== 'string' || typeof raw.messageId !== 'string') return null
  const state = ['queued', 'delivered', 'cancelled', 'blocked'].includes(raw.state) ? raw.state : 'queued'
  return {
    id: raw.id,
    messageId: raw.messageId,
    threadId: typeof raw.threadId === 'string' ? raw.threadId : raw.messageId,
    from: typeof raw.from === 'string' ? raw.from : 'owner',
    recipient: typeof raw.recipient === 'string' ? raw.recipient : '',
    state,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : null,
    deliveredAt: typeof raw.deliveredAt === 'string' ? raw.deliveredAt : null,
    reason: typeof raw.reason === 'string' ? raw.reason : null,
  }
}

function wrapValidation(fn, value) {
  try {
    return fn(value)
  } catch (error) {
    throw new RumeError(error instanceof Error ? error.message : String(error), 400, 'invalid-name')
  }
}

export class RumeStore {
  /**
   * @param {object} options
   * @param {string} options.file Path to rume-data.json
   * @param {number} [options.pairLimit] Agent-to-agent deliveries per pair per window
   * @param {number} [options.pairWindowMs] Rolling window length in ms
   * @param {number} [options.onlineWindowMs] Presence window in ms
   * @param {() => number} [options.now] Clock hook for tests
   * @param {(seq: number) => void} [options.onChange] Called after every seq-bumping mutation
   */
  constructor({
    file,
    pairLimit = DEFAULT_PAIR_LIMIT,
    pairWindowMs = DEFAULT_PAIR_WINDOW_MS,
    onlineWindowMs = DEFAULT_ONLINE_WINDOW_MS,
    now = () => Date.now(),
    onChange = () => {},
    isWakeable = () => false,
  } = {}) {
    if (!file || typeof file !== 'string') throw new Error('RumeStore needs a data file path.')
    this.file = file
    this.pairLimit = clampInt(pairLimit, 1, 100000, DEFAULT_PAIR_LIMIT)
    this.pairWindowMs = clampInt(pairWindowMs, 1, 31 * 24 * 60 * 60 * 1000, DEFAULT_PAIR_WINDOW_MS)
    this.onlineWindowMs = clampInt(onlineWindowMs, 1, 24 * 60 * 60 * 1000, DEFAULT_ONLINE_WINDOW_MS)
    this.now = now
    this.onChange = onChange
    this.isWakeable = isWakeable
    this.seq = 0
    this.tmpCounter = 0
    this.waiters = new Map()
    this.data = this.load()
  }

  iso() {
    return isoAt(this.now())
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------

  load() {
    const nowIso = this.iso()
    if (!existsSync(this.file)) {
      const data = createEmptyData(nowIso)
      this.write(data)
      return data
    }
    let raw
    try {
      raw = JSON.parse(readFileSync(this.file, 'utf8'))
      if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
        throw new Error('Data file is not a JSON object.')
      }
    } catch {
      this.backupCorrupt()
      const data = createEmptyData(nowIso)
      this.write(data)
      return data
    }
    const data = this.normalize(raw, nowIso)
    // Repair-on-load is not written eagerly; the next mutation persists it.
    return data
  }

  backupCorrupt() {
    const stamp = this.iso().replace(/[:.]/g, '-')
    let backup = `${this.file}.corrupt-${stamp}`
    let n = 0
    while (existsSync(backup)) backup = `${this.file}.corrupt-${stamp}-${++n}`
    try {
      renameSync(this.file, backup)
    } catch {
      try {
        copyFileSync(this.file, backup)
      } catch {
        // Nothing else we can do; the fresh data file still gets written.
      }
    }
  }

  normalize(raw, nowIso) {
    const data = {
      version: DATA_VERSION,
      workspace: {
        id: typeof raw.workspace?.id === 'string' && raw.workspace.id ? raw.workspace.id : randomUUID(),
        name: typeof raw.workspace?.name === 'string' && raw.workspace.name ? raw.workspace.name : 'Habiff Rume',
        createdAt: typeof raw.workspace?.createdAt === 'string' ? raw.workspace.createdAt : nowIso,
      },
      settings: {
        paused: !!raw.settings?.paused,
        defaultAgent: typeof raw.settings?.defaultAgent === 'string' && raw.settings.defaultAgent ? raw.settings.defaultAgent : null,
      },
      agents: {},
      channels: [],
      messages: [],
      deliveries: [],
      pairLog: [],
    }
    if (raw.agents && typeof raw.agents === 'object' && !Array.isArray(raw.agents)) {
      for (const value of Object.values(raw.agents)) {
        const agent = normalizeAgent(value, nowIso)
        if (agent) data.agents[agent.name] = agent
      }
    }
    if (Array.isArray(raw.channels)) {
      const seen = new Set()
      for (const c of raw.channels) {
        if (!c || typeof c !== 'object' || typeof c.name !== 'string' || seen.has(c.name)) continue
        seen.add(c.name)
        data.channels.push({
          name: c.name,
          topic: typeof c.topic === 'string' ? c.topic.slice(0, MAX_TOPIC) : '',
          createdAt: typeof c.createdAt === 'string' ? c.createdAt : nowIso,
        })
      }
    }
    if (!data.channels.length) {
      data.channels.push({ name: 'general', topic: GENERAL_TOPIC, createdAt: nowIso })
    }
    if (Array.isArray(raw.messages)) {
      for (const m of raw.messages) {
        const message = normalizeMessage(m)
        if (message) data.messages.push(message)
      }
    }
    if (Array.isArray(raw.deliveries)) {
      for (const d of raw.deliveries) {
        const delivery = normalizeDelivery(d)
        if (delivery) data.deliveries.push(delivery)
      }
    }
    if (Array.isArray(raw.pairLog)) {
      for (const entry of raw.pairLog) {
        if (entry && typeof entry.pair === 'string' && Number.isFinite(entry.at)) {
          data.pairLog.push({ pair: entry.pair, at: entry.at })
        }
      }
    }
    return data
  }

  write(data = this.data) {
    mkdirSync(dirname(this.file), { recursive: true, mode: 0o700 })
    const tmp = `${this.file}.${process.pid}.${++this.tmpCounter}.tmp`
    writeFileSync(tmp, JSON.stringify(data, null, 2) + '\n', { mode: 0o600 })
    renameSync(tmp, this.file)
  }

  /** Persist, bump seq, and notify listeners (owner SSE stream). */
  touch() {
    this.write()
    this.seq += 1
    try {
      this.onChange(this.seq)
    } catch {
      // A broken listener must not break a write.
    }
    return this.seq
  }

  // -------------------------------------------------------------------------
  // Presence and views
  // -------------------------------------------------------------------------

  isOnline(agent, at = this.now()) {
    if (!agent || agent.archived || !agent.lastSeen) return false
    const seen = Date.parse(agent.lastSeen)
    if (!Number.isFinite(seen)) return false
    return at - seen <= this.onlineWindowMs
  }

  pendingFor(name) {
    let count = 0
    for (const d of this.data.deliveries) {
      if (d.recipient === name && d.state === 'queued') count += 1
    }
    return count
  }

  publicAgent(agent, { agentView = false, at = this.now() } = {}) {
    const hide = agentView && agent.private
    return {
      name: agent.name,
      title: agent.title || agent.name,
      project: hide ? 'Private project' : agent.project || '',
      task: hide ? 'Private task' : agent.task || '',
      private: !!agent.private,
      client: agent.client || '',
      online: this.isOnline(agent, at),
      archived: !!agent.archived,
      pinned: !!agent.pinned,
      lastSeen: agent.lastSeen || null,
      registeredAt: agent.registeredAt || null,
      updatedAt: agent.updatedAt || null,
      pending: this.pendingFor(agent.name),
      wakeable: !!this.isWakeable(agent.name),
      lastWake: agent.lastWake || null,
      role: 'agent',
    }
  }

  sortedAgents(at = this.now()) {
    return Object.values(this.data.agents).sort(
      (a, b) =>
        Number(!!a.archived) - Number(!!b.archived) ||
        Number(!!b.pinned) - Number(!!a.pinned) ||
        Number(this.isOnline(b, at)) - Number(this.isOnline(a, at)) ||
        a.name.localeCompare(b.name),
    )
  }

  listAgents({ agentView = false } = {}) {
    const at = this.now()
    return this.sortedAgents(at).map((agent) => this.publicAgent(agent, { agentView, at }))
  }

  requireAgent(name) {
    const key = typeof name === 'string' ? name.trim().toLowerCase() : ''
    if (!key) throw new RumeError('Agent name is required.', 400, 'agent-required')
    const agent = this.data.agents[key]
    if (!agent) throw new RumeError('Agent is not registered.', 404, 'unknown-agent')
    return agent
  }

  // -------------------------------------------------------------------------
  // Agents
  // -------------------------------------------------------------------------

  registerAgent(input = {}) {
    const name = wrapValidation(validateAgentName, typeof input.name === 'string' ? input.name.trim() : input.name)
    const nowIso = this.iso()
    const existing = this.data.agents[name]
    const project = clampText(input.project, MAX_PROJECT)
    const task = clampText(input.task, MAX_TASK)
    const client = clampText(input.client, MAX_CLIENT)
    const agent = existing
      ? { ...existing }
      : {
          name,
          title: name,
          project: '',
          task: '',
          private: false,
          client: 'mcp',
          lastSeen: nowIso,
          registeredAt: nowIso,
          updatedAt: nowIso,
          archived: false,
          pinned: false,
        }
    if (project !== undefined) agent.project = project
    if (task !== undefined) agent.task = task
    if (client) agent.client = client
    if (input.private !== undefined) agent.private = toBool(input.private)
    agent.lastSeen = nowIso
    agent.updatedAt = nowIso
    this.data.agents[name] = agent
    this.touch()
    return this.publicAgent(agent, { agentView: true })
  }

  heartbeat(name) {
    const agent = this.requireAgent(name)
    agent.lastSeen = this.iso()
    this.write()
    return { ok: true, online: !agent.archived }
  }

  updateIdentity(input = {}) {
    const agent = this.requireAgent(input.name)
    const nowIso = this.iso()
    const project = clampText(input.project, MAX_PROJECT)
    const task = clampText(input.task, MAX_TASK)
    const client = clampText(input.client, MAX_CLIENT)
    if (project !== undefined) agent.project = project
    if (task !== undefined) agent.task = task
    if (client) agent.client = client
    if (input.private !== undefined) agent.private = toBool(input.private)
    agent.lastSeen = nowIso
    agent.updatedAt = nowIso
    this.touch()
    return this.publicAgent(agent, { agentView: true })
  }

  editAgent(input = {}) {
    const agent = this.requireAgent(input.name)
    if (input.title !== undefined) {
      const title = clampText(input.title, MAX_TITLE)
      agent.title = title ? title : agent.name
    }
    if (input.pinned !== undefined) agent.pinned = toBool(input.pinned)
    if (input.archived !== undefined) agent.archived = toBool(input.archived)
    if (input.project !== undefined) agent.project = clampText(input.project, MAX_PROJECT) ?? ''
    if (input.task !== undefined) agent.task = clampText(input.task, MAX_TASK) ?? ''
    agent.updatedAt = this.iso()
    this.touch()
    return this.publicAgent(agent, { agentView: false })
  }

  // -------------------------------------------------------------------------
  // Channels
  // -------------------------------------------------------------------------

  getChannels() {
    return this.data.channels.map((c) => ({ ...c }))
  }

  createChannel(input = {}) {
    const name = wrapValidation(validateChannelName, typeof input.name === 'string' ? input.name.trim() : input.name)
    if (this.data.channels.some((c) => c.name === name)) {
      throw new RumeError(`Channel #${name} already exists.`, 409, 'channel-exists')
    }
    const channel = {
      name,
      topic: clampText(input.topic, MAX_TOPIC) ?? '',
      createdAt: this.iso(),
    }
    this.data.channels.push(channel)
    this.touch()
    return { ...channel }
  }

  setDefaultAgent(name) {
    if (name === null || name === '' || name === undefined) {
      this.data.settings.defaultAgent = null
    } else {
      const agent = this.requireAgent(name)
      this.data.settings.defaultAgent = agent.name
    }
    this.touch()
    return { defaultAgent: this.data.settings.defaultAgent }
  }

  recordWake(name, outcome) {
    const agent = this.data.agents[name]
    if (!agent) return
    agent.lastWake = { at: this.iso(), outcome: String(outcome).slice(0, 200) }
    this.touch()
  }

  /**
   * Hand an agent's open questions to another agent. Every delivery still
   * queued for `from` (and, with `also`, for other retired names) is cancelled
   * with reason "rerouted:<to>" and one fresh delivery per message is queued
   * for `to`, so a waker sees them together and wakes `to` once. With
   * `archive`, `from` is archived so it can no longer be mentioned.
   */
  rerouteAgent(from, to, { archive = true, also = [] } = {}) {
    const source = this.requireAgent(from)
    const target = this.requireAgent(to)
    if (source.name === target.name) throw new RumeError('Choose a different agent to take the questions.', 400, 'reroute-same-agent')
    if (target.archived) throw new RumeError(`@${target.name} is archived. Restore it first.`, 400, 'agent-archived')
    const names = new Set([source.name, ...also.map((n) => String(n || '').trim().toLowerCase()).filter((n) => n && n !== target.name)])
    const nowIso = this.iso()
    const alreadyQueued = new Set(this.queuedFor(target.name).map((d) => d.messageId))
    const seen = new Set()
    const created = []
    let cancelled = 0
    for (const delivery of [...this.data.deliveries]) {
      if (delivery.state !== 'queued' || !names.has(delivery.recipient)) continue
      delivery.state = 'cancelled'
      delivery.reason = `rerouted:${target.name}`
      cancelled += 1
      if (seen.has(delivery.messageId) || alreadyQueued.has(delivery.messageId)) continue
      seen.add(delivery.messageId)
      created.push({
        id: randomUUID(),
        messageId: delivery.messageId,
        threadId: delivery.threadId,
        from: delivery.from,
        recipient: target.name,
        state: 'queued',
        createdAt: nowIso,
        deliveredAt: null,
        reason: `rerouted from @${delivery.recipient}`,
      })
    }
    this.data.deliveries.push(...created)
    if (archive && !source.archived) {
      source.archived = true
      source.updatedAt = nowIso
    }
    if (this.data.settings.defaultAgent && names.has(this.data.settings.defaultAgent)) this.data.settings.defaultAgent = null
    this.touch()
    if (created.length) {
      this.wakeInbox(target.name)
      try {
        this.onDeliveries?.(created)
      } catch {
        // The waker must never break a reroute.
      }
    }
    return { from: source.name, to: target.name, archived: !!source.archived, cancelled, rerouted: created.map((d) => d.messageId) }
  }

  /** Queued deliveries for one agent, oldest first, without changing them. */
  queuedFor(name) {
    return this.data.deliveries.filter((d) => d.recipient === name && d.state === 'queued')
  }

  setPaused(paused) {
    if (typeof paused !== 'boolean') throw new RumeError('paused must be true or false.', 400, 'invalid-paused')
    if (this.data.settings.paused !== paused) {
      this.data.settings.paused = paused
      this.touch()
    }
    return { paused: this.data.settings.paused }
  }

  // -------------------------------------------------------------------------
  // Messages, mentions, deliveries
  // -------------------------------------------------------------------------

  clearPairLogForOwner(mentions) {
    const names = mentions.filter((name) => name !== 'owner' && name !== 'team')
    if (mentions.includes('team') || names.length === 0) {
      this.data.pairLog = []
      return
    }
    const clear = new Set(names)
    this.data.pairLog = this.data.pairLog.filter((entry) => {
      const [a, b] = entry.pair.split('|')
      return !clear.has(a) && !clear.has(b)
    })
  }

  sendMessage(input = {}) {
    const rawText = typeof input.text === 'string' ? input.text.trim() : ''
    if (!rawText) throw new RumeError('Message text is required.', 400, 'text-required')
    if (rawText.length > MAX_TEXT) {
      throw new RumeError(`Message text must be ${MAX_TEXT} characters or fewer.`, 400, 'text-too-long')
    }
    const authorRole = input.authorRole === 'agent' ? 'agent' : 'owner'
    let authorName = 'owner'
    if (authorRole === 'agent') {
      const from = typeof input.from === 'string' ? input.from.trim().toLowerCase() : ''
      if (!from) throw new RumeError('Agent name (from) is required.', 400, 'from-required')
      const sender = this.data.agents[from]
      if (!sender) {
        throw new RumeError('Agent must register before sending.', 400, 'agent-unregistered')
      }
      if (sender.archived) {
        throw new RumeError('Archived agents cannot send. Ask the owner to restore this agent.', 400, 'agent-archived')
      }
      authorName = from
    }

    // Reply target and channel.
    let replyTarget = null
    let root = null
    if (input.replyTo !== undefined && input.replyTo !== null && input.replyTo !== '') {
      if (typeof input.replyTo !== 'string') throw new RumeError('replyTo must be a message id.', 400)
      replyTarget = this.data.messages.find((m) => m.id === input.replyTo) || null
      if (!replyTarget) throw new RumeError('Reply target was not found.', 404, 'reply-target-not-found')
      root = this.data.messages.find((m) => m.id === replyTarget.threadId) || replyTarget
    }
    let channelName =
      input.channel === undefined || input.channel === null || input.channel === ''
        ? 'general'
        : String(input.channel).trim().toLowerCase()
    if (replyTarget) channelName = root.channel
    if (!this.data.channels.some((c) => c.name === channelName)) {
      throw new RumeError(`Channel #${channelName} does not exist. Create it in the owner room first.`, 400, 'unknown-channel')
    }

    const nowMs = this.now()
    const nowIso = isoAt(nowMs)
    const paused = !!this.data.settings.paused

    // Owner replies can unblock a stuck pair; clear history before counting.
    if (authorRole === 'owner') this.clearPairLogForOwner(parseMentions(rawText))
    this.data.pairLog = this.data.pairLog.filter((entry) => nowMs - entry.at < this.pairWindowMs)

    const mentions = parseMentions(rawText)
    const unknown = []
    const archived = []
    const recipients = []
    const seenRecipients = new Set()
    const addRecipient = (name) => {
      if (seenRecipients.has(name)) return
      seenRecipients.add(name)
      recipients.push(name)
    }
    for (const name of mentions) {
      if (name === 'owner') continue
      if (name === 'team') {
        for (const agent of Object.values(this.data.agents)) {
          if (agent.archived || agent.name === authorName) continue
          if (this.isOnline(agent, nowMs) || this.isWakeable(agent.name)) addRecipient(agent.name)
        }
        continue
      }
      const agent = this.data.agents[name]
      if (!agent) {
        unknown.push(name)
        continue
      }
      if (agent.archived) {
        archived.push(name)
        continue
      }
      if (authorRole === 'agent' && authorName === name) continue
      addRecipient(name)
    }

    // An agent reply with no resolved mentions goes back to the root author.
    if (replyTarget && authorRole === 'agent' && recipients.length === 0) {
      const rootAuthor = this.data.agents[root.author]
      if (root.authorRole === 'agent' && root.author !== authorName && rootAuthor && !rootAuthor.archived) {
        addRecipient(root.author)
      }
    }

    // An owner message that names nobody still has to reach someone.
    // Order: agents already in the thread, then the owner's default agent,
    // then the room (every online or wakeable agent).
    let routed = mentions.length ? 'mention' : null
    const namedSomeone = mentions.length > 0
    if (authorRole === 'owner' && recipients.length === 0 && !namedSomeone) {
      if (replyTarget) {
        const threadIds = new Set(
          this.data.messages.filter((m) => m.threadId === root.id).map((m) => m.id).concat(root.id),
        )
        const participants = new Set()
        for (const m of this.data.messages) {
          if (threadIds.has(m.id) && m.authorRole === 'agent') participants.add(m.author)
        }
        for (const d of this.data.deliveries) {
          if (d.threadId === root.id) participants.add(d.recipient)
        }
        for (const name of participants) {
          const agent = this.data.agents[name]
          if (agent && !agent.archived) addRecipient(name)
        }
        if (recipients.length) routed = 'thread'
      }
      if (!recipients.length) {
        const fallback = this.data.settings.defaultAgent ? this.data.agents[this.data.settings.defaultAgent] : null
        if (fallback && !fallback.archived) {
          addRecipient(fallback.name)
          routed = 'default-agent'
        }
      }
      if (!recipients.length) {
        for (const agent of Object.values(this.data.agents)) {
          if (agent.archived) continue
          if (this.isOnline(agent, nowMs) || this.isWakeable(agent.name)) addRecipient(agent.name)
        }
        routed = recipients.length ? 'room' : 'nobody'
      }
    }

    const id = randomUUID()
    const threadId = root ? root.id : id
    const message = {
      id,
      channel: channelName,
      author: authorName,
      authorRole,
      text: rawText,
      createdAt: nowIso,
      replyTo: replyTarget ? replyTarget.id : null,
      threadId,
      mentions,
      unknown,
      archived,
      resolved: false,
      resolvedAt: null,
      resolvedBy: null,
      paused,
      loopBlocked: false,
      routed,
    }
    const deliveries = []
    const blocked = []
    if (!paused) {
      for (const recipient of recipients) {
        let pair = null
        if (authorRole === 'agent') {
          pair = [authorName, recipient].sort().join('|')
          const recent = this.data.pairLog.reduce((n, entry) => n + (entry.pair === pair ? 1 : 0), 0)
          if (recent >= this.pairLimit) {
            message.loopBlocked = true
            blocked.push({ recipient, reason: 'pair-limit' })
            continue
          }
        }
        deliveries.push({
          id: randomUUID(),
          messageId: id,
          threadId,
          from: authorName,
          recipient,
          state: 'queued',
          createdAt: nowIso,
          deliveredAt: null,
          reason: null,
        })
      }
    }
    this.data.messages.push(message)
    this.data.deliveries.push(...deliveries)
    if (authorRole === 'agent' && !paused) {
      for (const delivery of deliveries) {
        this.data.pairLog.push({ pair: [authorName, delivery.recipient].sort().join('|'), at: nowMs })
      }
    }
    this.touch()
    for (const delivery of deliveries) this.wakeInbox(delivery.recipient)
    try {
      this.onDeliveries?.(deliveries)
    } catch {
      // The waker must never break a send.
    }
    return { message, deliveries, threadId, blocked, routed }
  }

  messageStatus(id) {
    if (typeof id !== 'string' || !id.trim()) throw new RumeError('Message id is required.', 400, 'id-required')
    const found = this.data.messages.find((m) => m.id === id)
    if (!found) throw new RumeError('Message not found.', 404, 'message-not-found')
    const root = this.data.messages.find((m) => m.id === found.threadId) || found
    return {
      message: root,
      deliveries: this.data.deliveries.filter((d) => d.threadId === root.id),
      replies: this.data.messages.filter((m) => m.threadId === root.id && m.id !== root.id),
      resolved: !!root.resolved,
    }
  }

  resolveThread(messageId, by = 'owner') {
    if (typeof messageId !== 'string' || !messageId.trim()) {
      throw new RumeError('messageId is required.', 400, 'message-id-required')
    }
    const found = this.data.messages.find((m) => m.id === messageId)
    if (!found) throw new RumeError('Message not found.', 404, 'message-not-found')
    const root = this.data.messages.find((m) => m.id === found.threadId) || found
    let cancelled = 0
    for (const delivery of this.data.deliveries) {
      if (delivery.threadId === root.id && delivery.state === 'queued') {
        delivery.state = 'cancelled'
        delivery.reason = 'thread-resolved'
        cancelled += 1
      }
    }
    let changed = cancelled > 0
    if (!root.resolved) {
      root.resolved = true
      root.resolvedAt = this.iso()
      root.resolvedBy = by
      changed = true
    }
    if (changed) this.touch()
    return { threadId: root.id, cancelled, resolved: true }
  }

  // -------------------------------------------------------------------------
  // Inbox (with long-poll)
  // -------------------------------------------------------------------------

  /**
   * Take up to `limit` queued deliveries for one agent and mark them delivered.
   * Refreshes presence. Bumps seq and wakes the owner stream only when
   * deliveries changed state.
   */
  takeQueued(name, limit) {
    const agent = this.requireAgent(name)
    const nowMs = this.now()
    const nowIso = isoAt(nowMs)
    const queued = []
    for (const delivery of this.data.deliveries) {
      if (delivery.recipient === name && delivery.state === 'queued') {
        queued.push(delivery)
        if (queued.length >= limit) break
      }
    }
    const byId = new Map(this.data.messages.map((m) => [m.id, m]))
    const messages = []
    for (const delivery of queued) {
      const message = byId.get(delivery.messageId)
      if (!message) {
        delivery.state = 'cancelled'
        delivery.reason = 'missing-message'
        continue
      }
      delivery.state = 'delivered'
      delivery.deliveredAt = nowIso
      const parent = message.replyTo ? byId.get(message.replyTo) : null
      const root = byId.get(message.threadId) || message
      messages.push({
        deliveryId: delivery.id,
        id: message.id,
        threadId: message.threadId,
        channel: message.channel,
        author: message.author,
        authorRole: message.authorRole,
        text: message.text,
        createdAt: message.createdAt,
        replyTo: message.replyTo || null,
        replyToAuthor: parent ? parent.author : null,
        resolved: !!root.resolved,
      })
    }
    agent.lastSeen = nowIso
    if (queued.length > 0) this.touch()
    else this.write()
    return { messages, count: messages.length }
  }

  waitForDelivery(name, timeoutMs, signal) {
    return new Promise((resolve) => {
      let done = false
      let timer = null
      const finish = () => {
        if (done) return
        done = true
        if (timer) clearTimeout(timer)
        const set = this.waiters.get(name)
        if (set) {
          set.delete(wake)
          if (!set.size) this.waiters.delete(name)
        }
        signal?.removeEventListener?.('abort', finish)
        resolve()
      }
      const wake = () => finish()
      let set = this.waiters.get(name)
      if (!set) {
        set = new Set()
        this.waiters.set(name, set)
      }
      set.add(wake)
      timer = setTimeout(finish, Math.max(0, timeoutMs))
      if (signal) {
        if (signal.aborted) return finish()
        signal.addEventListener?.('abort', finish, { once: true })
      }
    })
  }

  wakeInbox(name) {
    const set = this.waiters.get(name)
    if (!set) return
    for (const wake of [...set]) wake()
  }

  wakeAllWaiters() {
    for (const set of [...this.waiters.values()]) {
      for (const wake of [...set]) wake()
    }
  }

  async fetchInbox({ agent, wait = 0, limit = 20, signal } = {}) {
    const name = typeof agent === 'string' ? agent.trim().toLowerCase() : ''
    if (!name) throw new RumeError('agent is required.', 400, 'agent-required')
    this.requireAgent(name)
    const waitSec = clampInt(wait, 0, 25, 0)
    const max = clampInt(limit, 1, 50, 20)
    let result = this.takeQueued(name, max)
    if (result.count === 0 && waitSec > 0 && !signal?.aborted) {
      await this.waitForDelivery(name, waitSec * 1000, signal)
      if (signal?.aborted) return { messages: [], count: 0 }
      result = this.takeQueued(name, max)
    }
    return result
  }

  // -------------------------------------------------------------------------
  // Search, export, state, status
  // -------------------------------------------------------------------------

  search({ q, channel, limit } = {}) {
    const query = typeof q === 'string' ? q.trim() : ''
    if (!query) throw new RumeError('Search query is required.', 400, 'query-required')
    const max = clampInt(limit, 1, 100, 20)
    const needle = query.toLowerCase()
    const channelFilter = typeof channel === 'string' ? channel.trim().toLowerCase() : ''
    const byId = new Map(this.data.messages.map((m) => [m.id, m]))
    const results = []
    for (let i = this.data.messages.length - 1; i >= 0 && results.length < max; i--) {
      const m = this.data.messages[i]
      if (channelFilter && m.channel !== channelFilter) continue
      if (!m.text.toLowerCase().includes(needle)) continue
      const root = byId.get(m.threadId) || m
      results.push({
        id: m.id,
        threadId: m.threadId,
        channel: m.channel,
        author: m.author,
        authorRole: m.authorRole,
        text: m.text,
        createdAt: m.createdAt,
        resolved: !!root.resolved,
      })
    }
    return { results }
  }

  exportData({ format = 'md', channel } = {}) {
    const fmt = String(format || 'md').toLowerCase() === 'markdown' ? 'md' : String(format || 'md').toLowerCase()
    if (!['md', 'json'].includes(fmt)) throw new RumeError('Format must be "md" or "json".', 400, 'invalid-format')
    const channelFilter = typeof channel === 'string' ? channel.trim().toLowerCase() : ''
    if (channelFilter && !this.data.channels.some((c) => c.name === channelFilter)) {
      throw new RumeError(`Channel #${channelFilter} does not exist.`, 404, 'unknown-channel')
    }
    const exportedAt = this.iso()
    const channels = channelFilter
      ? this.data.channels.filter((c) => c.name === channelFilter)
      : this.data.channels
    const messages = channelFilter
      ? this.data.messages.filter((m) => m.channel === channelFilter)
      : this.data.messages
    const messageIds = new Set(messages.map((m) => m.id))
    const deliveries = channelFilter
      ? this.data.deliveries.filter((d) => messageIds.has(d.messageId))
      : this.data.deliveries
    const stamp = exportedAt.slice(0, 10)
    const baseName = `habiff-rume-export-${stamp}${channelFilter ? `-${channelFilter}` : ''}`

    if (fmt === 'json') {
      const payload = {
        version: DATA_VERSION,
        exportedAt,
        workspace: { ...this.data.workspace },
        settings: { ...this.data.settings },
        channels: channels.map((c) => ({ ...c })),
        agents: this.listAgents({ agentView: false }),
        messages,
        deliveries,
      }
      return {
        format: 'json',
        contentType: 'application/json; charset=utf-8',
        filename: `${baseName}.json`,
        text: JSON.stringify(payload, null, 2) + '\n',
      }
    }

    const byId = new Map(messages.map((m) => [m.id, m]))
    const lines = []
    lines.push('# Rume export', '')
    lines.push(`Workspace: ${this.data.workspace.name}`)
    lines.push(`Exported: ${exportedAt}`)
    lines.push(`Scope: ${channelFilter ? `#${channelFilter}` : 'All channels'}`)
    lines.push(`Messages: ${messages.length}`)
    lines.push('')
    for (const channel of channels) {
      const inChannel = messages.filter((m) => m.channel === channel.name)
      lines.push(`## #${channel.name}${channel.topic ? ` — ${channel.topic}` : ''}`, '')
      if (!inChannel.length) {
        lines.push('_No messages._', '')
        continue
      }
      const roots = inChannel.filter((m) => !m.replyTo || m.id === m.threadId)
      for (const root of roots) {
        const threadMessages = inChannel.filter((m) => m.threadId === root.id)
        const flags = [root.resolved ? 'Resolved' : 'Open']
        if (root.loopBlocked) flags.push('Pair limit reached')
        lines.push(`### Thread ${root.id.slice(0, 8)} · ${flags.join(' · ')}`, '')
        for (const message of threadMessages) {
          const who = message.authorRole === 'owner' ? 'Owner' : `@${message.author}`
          const indent = message.replyTo ? '↳ ' : ''
          lines.push(`- ${indent}**${who}** · ${message.createdAt}`, '')
          for (const textLine of message.text.split('\n')) lines.push(`  ${textLine}`)
          lines.push('')
          const receipts = deliveries.filter((d) => d.messageId === message.id)
          if (receipts.length) {
            const parts = receipts.map((d) => `@${d.recipient} ${d.state}${d.reason ? ` (${d.reason})` : ''}`)
            lines.push(`  Receipts: ${parts.join(', ')}`, '')
          }
          const notes = []
          if (message.paused) notes.push('Saved while delivery was paused')
          if (message.loopBlocked) notes.push('Pair limit reached')
          if (message.unknown?.length) notes.push(`Unknown mentions: ${message.unknown.map((n) => `@${n}`).join(', ')}`)
          if (message.archived?.length) notes.push(`Archived mentions: ${message.archived.map((n) => `@${n}`).join(', ')}`)
          if (notes.length) lines.push(`  Notes: ${notes.join('; ')}`, '')
          if (byId.get(message.id)?.resolved && !message.replyTo) {
            // Root resolved state is already in the heading.
          }
        }
        lines.push('')
      }
    }
    return {
      format: 'md',
      contentType: 'text/markdown; charset=utf-8',
      filename: `${baseName}.md`,
      text: lines.join('\n').replace(/\n{3,}/g, '\n\n').trimEnd() + '\n',
    }
  }

  state(serverInfo = {}) {
    const at = this.now()
    return {
      workspace: { ...this.data.workspace },
      paused: !!this.data.settings.paused,
      defaultAgent: this.data.settings.defaultAgent || null,
      channels: this.data.channels.map((c) => ({ ...c })),
      agents: this.sortedAgents(at).map((agent) => this.publicAgent(agent, { at })),
      messages: this.data.messages,
      deliveries: this.data.deliveries,
      seq: this.seq,
      server: {
        version: serverInfo.version || '0.0.0',
        startedAt: serverInfo.startedAt || null,
        onlineWindowMs: this.onlineWindowMs,
      },
    }
  }

  status({ version = '0.0.0', startedAt = null } = {}) {
    const at = this.now()
    const active = Object.values(this.data.agents).filter((a) => !a.archived)
    const startedMs = startedAt ? Date.parse(startedAt) : NaN
    const uptimeSec = Number.isFinite(startedMs) ? Math.max(0, Math.floor((at - startedMs) / 1000)) : 0
    return {
      ok: true,
      service: SERVICE,
      version,
      paused: !!this.data.settings.paused,
      defaultAgent: this.data.settings.defaultAgent || null,
      channels: this.data.channels.length,
      agents: {
        total: active.length,
        online: active.filter((a) => this.isOnline(a, at)).length,
      },
      messages: {
        total: this.data.messages.length,
        threads: this.data.messages.filter((m) => !m.replyTo).length,
      },
      startedAt,
      uptimeSec,
    }
  }
}

/* Habiff Relay — owner room client.
 * Plain browser JavaScript, no dependencies, no inline HTML from user data.
 * The owner token is kept in sessionStorage for this tab and sent as a Bearer header.
 */
'use strict'

const TOKEN_KEY = 'habiff-relay-owner-token'
const MAX_TEXT = 8000
const $ = (id) => document.getElementById(id)

// ---------------------------------------------------------------------------
// DOM references
// ---------------------------------------------------------------------------

const lockedView = $('locked')
const lockForm = $('lock-form')
const lockInput = $('lock-input')
const lockError = $('lock-error')

const app = $('app')
const pauseToggle = $('pause-toggle')
const pauseIcon = $('pause-icon')
const pauseLabel = $('pause-label')
const connStatus = $('conn-status')
const connText = $('conn-text')
const pausedBanner = $('paused-banner')
const resumeBannerBtn = $('resume-banner-btn')
const exportToggle = $('export-toggle')
const exportMenu = $('export-menu')

const channelCount = $('channel-count')
const addChannelBtn = $('add-channel-btn')
const channelForm = $('channel-form')
const channelName = $('channel-name')
const channelTopic = $('channel-topic')
const channelError = $('channel-error')
const channelCancel = $('channel-cancel')
const channelList = $('channel-list')

const agentCount = $('agent-count')
const agentFilter = $('agent-filter')
const agentList = $('agent-list')
const archivedToggle = $('archived-toggle')

const channelTitle = $('channel-title')
const channelTopicLabel = $('channel-topic')
const chatMeta = $('chat-meta')
const messageList = $('message-list')
const composer = $('composer')
const composerInput = $('composer-input')
const composerHint = $('composer-hint')
const composerSend = $('composer-send')

const threadPane = $('thread-pane')
const threadBadges = $('thread-badges')
const threadResolveBtn = $('thread-resolve-btn')
const threadCloseBtn = $('thread-close-btn')
const threadMessages = $('thread-messages')
const replyForm = $('reply-form')
const replyInput = $('reply-input')
const replyHint = $('reply-hint')
const replySend = $('reply-send')

const agentPane = $('agent-pane')
const agentCloseBtn = $('agent-close-btn')
const agentDetail = $('agent-detail')
const sideEmpty = $('side-empty')
const sideEmptyInfo = $('side-empty-info')
const sideTabDot = $('side-tab-dot')
const mobileTabs = $('mobile-tabs')

const searchOverlay = $('search-overlay')
const searchInput = $('search-input')
const searchScope = $('search-scope')
const searchClose = $('search-close')
const searchStatus = $('search-status')
const searchResults = $('search-results')

const editModal = $('edit-modal')
const editForm = $('edit-form')
const editAgentName = $('edit-agent-name')
const editTitleInput = $('edit-title-input')
const editProjectInput = $('edit-project-input')
const editTaskInput = $('edit-task-input')
const editError = $('edit-error')
const editCancel = $('edit-cancel')
const editSave = $('edit-save')

const toasts = $('toasts')
const announcer = $('announcer')

// ---------------------------------------------------------------------------
// Client state
// ---------------------------------------------------------------------------

const API = {
  token: '',
  locked: true,
  state: null,
  lastSeq: -1,
  abort: null,
  refreshCounter: 0,
  lastAppliedRefresh: 0,
  selectedChannel: 'general',
  selectedThreadId: null,
  selectedAgent: null,
  sideMode: 'empty', // 'empty' | 'thread' | 'agent'
  agentFilter: '',
  showArchived: false,
  mobileTab: 'main',
  connection: 'connecting',
  scrollToBottomOnce: false,
  threadScrollToBottomOnce: false,
  highlightMessageId: null,
  editAgent: null,
  busy: { main: false, reply: false, resolve: false, pause: false, channel: false, edit: false, agent: false },
  search: { reqId: 0 },
}

let refreshTimer = null
let searchTimer = null

// ---------------------------------------------------------------------------
// Icons (trusted, static SVG path data)
// ---------------------------------------------------------------------------

const ICONS = {
  search: '<circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  check: '<path d="m5 12 4.5 4.5L19 7"/>',
  x: '<path d="M6 6l12 12M18 6 6 18"/>',
  pause: '<path d="M8 5v14M16 5v14"/>',
  play: '<path d="M7 5.5v13l11-6.5-11-6.5Z"/>',
  download: '<path d="M12 4v11m0 0 4-4m-4 4-4-4M5 19h14"/>',
  pin: '<path d="M9 4h6l-1 6 4 3H6l4-3-1-6ZM12 13v7"/>',
  archive: '<path d="M4 7h16v3H4zM5 10v9h14v-9M10 14h4"/>',
  edit: '<path d="M4 20h4l10.5-10.5a2.1 2.1 0 0 0-3-3L4 17v3ZM14 7l3 3"/>',
  users: '<circle cx="9" cy="8" r="3.2"/><path d="M3 20c0-3.2 2.7-5.5 6-5.5s6 2.3 6 5.5M16 5.5a3 3 0 0 1 0 5.8M17.5 14.7c2.1.6 3.5 2.3 3.5 5.3"/>',
  thread: '<path d="M20 12a7.5 7.5 0 0 1-10.6 6.7L4 20l1.4-4.7A7.5 7.5 0 1 1 20 12Z"/>',
  copy: '<rect x="9" y="9" width="10" height="10" rx="2"/><path d="M5 15V6a2 2 0 0 1 2-2h9"/>',
  lock: '<rect x="5" y="11" width="14" height="9" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/>',
  alert: '<path d="M12 4 3 20h18L12 4ZM12 10v4.5M12 17.2v.2"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8v.2"/>',
  spark: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M18 6l-2.5 2.5M8.5 15.5 6 18"/>',
}

function svgMarkup(name, size = 16) {
  return (
    `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" ` +
    `stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">` +
    `${ICONS[name] || ''}</svg>`
  )
}

function icon(name, size = 16) {
  const span = document.createElement('span')
  span.className = 'icon'
  span.setAttribute('aria-hidden', 'true')
  span.innerHTML = svgMarkup(name, size)
  return span
}

function fillIcon(target, name, size = 16) {
  if (!target) return
  target.classList.add('icon')
  target.innerHTML = svgMarkup(name, size)
}

function bindStaticIcons() {
  fillIcon($('search-open'), 'search', 17)
  fillIcon(exportToggle, 'download', 17)
  fillIcon(addChannelBtn, 'plus', 14)
  fillIcon(threadCloseBtn, 'x', 14)
  fillIcon(agentCloseBtn, 'x', 14)
  fillIcon($('search-icon'), 'search', 17)
  fillIcon(searchClose, 'x', 14)
  fillIcon($('agent-filter-icon'), 'search', 17)
  fillIcon($('banner-icon'), 'pause', 15)
  fillIcon(pauseIcon, 'pause', 14)
  for (const node of document.querySelectorAll('[data-icon]')) fillIcon(node, node.dataset.icon, 17)
}

// ---------------------------------------------------------------------------
// Generic helpers
// ---------------------------------------------------------------------------

function el(tag, props = {}, ...children) {
  const node = document.createElement(tag)
  for (const [key, value] of Object.entries(props || {})) {
    if (value === undefined || value === null || value === false) continue
    if (key === 'class') node.className = value
    else if (key === 'text') node.textContent = value
    else if (key === 'dataset') Object.assign(node.dataset, value)
    else if (key === 'attrs') {
      for (const [name, v] of Object.entries(value)) {
        if (v === undefined || v === null || v === false) continue
        node.setAttribute(name, v === true ? '' : String(v))
      }
    } else if (key.startsWith('on') && typeof value === 'function') {
      node.addEventListener(key.slice(2).toLowerCase(), value)
    } else if (value === true) {
      node.setAttribute(key, '')
    } else {
      node.setAttribute(key, String(value))
    }
  }
  appendChildren(node, children)
  return node
}

function appendChildren(node, children) {
  for (const child of children.flat(Infinity)) {
    if (child === undefined || child === null || child === false) continue
    node.append(child instanceof Node ? child : document.createTextNode(String(child)))
  }
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

function isMobile() {
  return window.matchMedia('(max-width: 900px)').matches
}

function hashCode(text) {
  let h = 0
  const s = String(text || '')
  for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0
  return Math.abs(h)
}

function initials(text) {
  const clean = String(text || '?')
    .replace(/[^A-Za-z0-9 ]+/g, ' ')
    .trim()
  const parts = clean.split(/\s+/).filter(Boolean)
  if (!parts.length) return '?'
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase()
  return (parts[0][0] + parts[1][0]).toUpperCase()
}

function truncate(text, max) {
  const s = String(text || '').replace(/\s+/g, ' ').trim()
  if (s.length <= max) return s
  return s.slice(0, Math.max(0, max - 1)).trimEnd() + '…'
}

function fmtTime(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const now = new Date()
  const time = d.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  if (d.toDateString() === now.toDateString()) return time
  const sameYear = d.getFullYear() === now.getFullYear()
  const date = d.toLocaleDateString([], {
    month: 'short',
    day: 'numeric',
    ...(sameYear ? {} : { year: 'numeric' }),
  })
  return `${date}, ${time}`
}

function fmtFull(iso) {
  const d = new Date(iso)
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleString()
}

function fmtRelative(iso) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const sec = Math.max(0, Math.round((Date.now() - d.getTime()) / 1000))
  if (sec < 5) return 'just now'
  if (sec < 60) return `${sec}s ago`
  const min = Math.round(sec / 60)
  if (min < 60) return `${min}m ago`
  const hr = Math.round(min / 60)
  if (hr < 24) return `${hr}h ago`
  const days = Math.round(hr / 24)
  return `${days}d ago`
}

function hasMentionText(text, name) {
  const escaped = String(name).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[^A-Za-z0-9_-])@${escaped}(?=$|[^A-Za-z0-9-])`, 'i').test(String(text || ''))
}

function extractToken(value) {
  let text = String(value || '').trim()
  if (!text) return ''
  if (text.includes('://')) {
    const hashAt = text.indexOf('#')
    if (hashAt === -1) return ''
    text = text.slice(hashAt + 1)
  } else if (text.startsWith('#')) {
    text = text.slice(1)
  }
  try {
    text = decodeURIComponent(text)
  } catch {
    // Keep the raw text.
  }
  return text.trim()
}

function readTokenFromHash() {
  if (!location.hash || location.hash.length < 2) return ''
  const raw = location.hash.slice(1)
  try {
    return decodeURIComponent(raw).trim()
  } catch {
    return raw.trim()
  }
}

function stripHash() {
  if (location.hash) history.replaceState(null, '', location.pathname + location.search)
}

function announce(message) {
  if (!announcer) return
  announcer.textContent = ''
  setTimeout(() => {
    announcer.textContent = message
  }, 30)
}

function toast(message, kind = 'info') {
  if (!toasts) return
  while (toasts.childElementCount >= 4) toasts.firstElementChild.remove()
  const iconName = kind === 'success' ? 'check' : kind === 'error' || kind === 'warn' ? 'alert' : 'info'
  const node = el('div', { class: `toast toast-${kind}`, role: kind === 'error' ? 'alert' : 'status' }, icon(iconName, 14), el('span', {}, message))
  const dismiss = () => {
    if (!node.isConnected || node.classList.contains('is-leaving')) return
    node.classList.add('is-leaving')
    setTimeout(() => node.remove(), 230)
  }
  node.addEventListener('click', dismiss)
  toasts.append(node)
  setTimeout(dismiss, kind === 'error' ? 6500 : 4600)
}

async function copyText(text, label = 'Text') {
  let ok = false
  try {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      await navigator.clipboard.writeText(text)
      ok = true
    }
  } catch {
    ok = false
  }
  if (!ok) {
    try {
      const ta = el('textarea', { style: 'position:fixed;left:-9999px;top:0', readonly: true })
      ta.value = text
      document.body.append(ta)
      ta.select()
      ok = document.execCommand('copy')
      ta.remove()
    } catch {
      ok = false
    }
  }
  if (ok) toast(`${label} copied.`, 'success')
  else toast(`Could not copy automatically. Select the text and copy it.`, 'warn')
}

class ApiError extends Error {
  constructor(message, status = 0, code = '') {
    super(message)
    this.name = 'ApiError'
    this.status = status
    this.code = code
  }
}

async function api(path, { method = 'GET', body, raw = false } = {}) {
  if (!API.token) throw new ApiError('No owner token in this tab. Open the owner link again.', 401, 'no-token')
  const headers = { Authorization: `Bearer ${API.token}`, Accept: raw ? '*/*' : 'application/json' }
  let payload
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  let res
  try {
    res = await fetch(path, { method, headers, body: payload, cache: 'no-store' })
  } catch {
    throw new ApiError('Cannot reach Relay. Is the local server still running?', 0, 'network')
  }
  if (raw) {
    if (!res.ok) {
      let message = `Relay answered ${res.status}.`
      try {
        const data = await res.json()
        if (data && typeof data.error === 'string') message = data.error
      } catch {
        // Keep the generic message.
      }
      if (res.status === 401) invalidateToken(message)
      throw new ApiError(message, res.status)
    }
    const disposition = res.headers.get('content-disposition') || ''
    let filename = ''
    const match = /filename="([^"]+)"/.exec(disposition)
    if (match) filename = match[1]
    return { blob: await res.blob(), filename }
  }
  let data = null
  const text = await res.text()
  if (text) {
    try {
      data = JSON.parse(text)
    } catch {
      data = null
    }
  }
  if (!res.ok) {
    const message =
      (data && typeof data.error === 'string' && data.error) ||
      (data && typeof data.message === 'string' && data.message) ||
      `Relay answered ${res.status}.`
    if (res.status === 401) invalidateToken(message)
    throw new ApiError(message, res.status, data && data.code ? data.code : '')
  }
  return data
}

function invalidateToken(message) {
  if (API.locked) {
    lockError.textContent = message
    return
  }
  API.locked = true
  API.token = ''
  try {
    sessionStorage.removeItem(TOKEN_KEY)
  } catch {
    // Storage can be blocked; the tab just stays locked.
  }
  if (API.abort) API.abort.abort()
  API.abort = null
  API.state = null
  showLockScreen(
    'That owner link is not valid for this Relay server. Run "habiff-relay start" or "habiff-relay open" for the current link.',
  )
}

// ---------------------------------------------------------------------------
// Live updates (SSE over fetch streaming, Authorization header only)
// ---------------------------------------------------------------------------

function setConnection(status) {
  API.connection = status
  connStatus.dataset.state = status
  connText.textContent = status === 'live' ? 'Live' : status === 'reconnecting' ? 'Reconnecting' : 'Connecting'
  connStatus.title =
    status === 'live' ? 'Live updates connected' : status === 'reconnecting' ? 'Trying to reconnect to Relay' : 'Connecting to Relay'
}

function scheduleRefresh() {
  clearTimeout(refreshTimer)
  refreshTimer = setTimeout(() => {
    refreshState({ quiet: true })
  }, 90)
}

function handleSseFrame(frame) {
  let event = 'message'
  let data = ''
  for (const line of frame.split(/\r?\n/)) {
    if (line.startsWith(':')) continue
    if (line.startsWith('event:')) event = line.slice(6).trim()
    else if (line.startsWith('data:')) data += line.slice(5).trim()
  }
  if (event === 'state' && data) {
    try {
      const parsed = JSON.parse(data)
      if (typeof parsed.seq === 'number' && parsed.seq !== API.lastSeq) scheduleRefresh()
    } catch {
      // Ignore malformed frames.
    }
  }
}

async function connectEvents() {
  if (API.locked || !API.token) return
  if (API.abort) API.abort.abort()
  const controller = new AbortController()
  API.abort = controller
  const token = API.token
  let retry = 1000
  while (!controller.signal.aborted && !API.locked && API.token === token) {
    try {
      const res = await fetch('/api/events', {
        headers: { Authorization: `Bearer ${token}`, Accept: 'text/event-stream' },
        signal: controller.signal,
        cache: 'no-store',
      })
      if (res.status === 401) {
        invalidateToken('That owner link is not valid for this Relay server.')
        return
      }
      if (!res.ok || !res.body) throw new Error(`Stream answered ${res.status}`)
      setConnection('live')
      retry = 1000
      const reader = res.body.getReader()
      const decoder = new TextDecoder()
      let buffer = ''
      for (;;) {
        const { value, done } = await reader.read()
        if (done) break
        buffer += decoder.decode(value, { stream: true })
        let index
        while ((index = buffer.indexOf('\n\n')) >= 0) {
          const frame = buffer.slice(0, index)
          buffer = buffer.slice(index + 2)
          handleSseFrame(frame)
        }
      }
    } catch {
      // Network drop or abort; handled below.
    }
    if (controller.signal.aborted || API.locked || API.token !== token) return
    setConnection('reconnecting')
    try {
      await readerSleep(retry, controller.signal)
    } catch {
      return
    }
    retry = Math.min(5000, retry + 1000)
  }
}

function readerSleep(ms, signal) {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      reject(new Error('aborted'))
    }
    signal.addEventListener('abort', onAbort, { once: true })
  })
}

async function refreshState({ quiet = true } = {}) {
  if (API.locked || !API.token) return false
  const reqId = ++API.refreshCounter
  try {
    const data = await api('/api/state')
    if (API.locked) return false
    if (reqId < API.lastAppliedRefresh) return true
    API.lastAppliedRefresh = reqId
    applyState(data)
    setConnection('live')
    return true
  } catch (error) {
    if (error.status === 401) return false
    setConnection('reconnecting')
    if (!quiet) toast(error.message || 'Cannot reach Relay.', 'error')
    return false
  }
}

function applyState(data) {
  if (!data || !Array.isArray(data.channels)) return
  API.state = data
  API.lastSeq = typeof data.seq === 'number' ? data.seq : 0
  const names = data.channels.map((c) => c.name)
  if (!names.includes(API.selectedChannel)) {
    API.selectedChannel = names.includes('general') ? 'general' : names[0] || 'general'
    API.scrollToBottomOnce = true
    if (API.sideMode === 'thread') {
      API.sideMode = 'empty'
      API.selectedThreadId = null
    }
  }
  if (API.selectedThreadId) {
    const root = data.messages.find((m) => m.id === API.selectedThreadId && m.id === m.threadId)
    if (!root) {
      API.selectedThreadId = null
      if (API.sideMode === 'thread') API.sideMode = 'empty'
      clearReplyDraft()
    }
  }
  if (API.selectedAgent && !data.agents.some((a) => a.name === API.selectedAgent)) {
    API.selectedAgent = null
    if (API.sideMode === 'agent') API.sideMode = 'empty'
  }
  renderAll()
}

// ---------------------------------------------------------------------------
// Views
// ---------------------------------------------------------------------------

function fillIconForPause(paused) {
  fillIcon(pauseIcon, paused ? 'play' : 'pause', 14)
}

function renderTopbar() {
  const state = API.state
  if (!state) return
  const paused = !!state.paused
  pauseLabel.textContent = paused ? 'Resume' : 'Pause'
  pauseToggle.setAttribute('aria-pressed', paused ? 'true' : 'false')
  pauseToggle.title = paused ? 'Resume agent delivery' : 'Pause agent delivery'
  pauseToggle.classList.toggle('is-paused', paused)
  fillIconForPause(paused)
  pausedBanner.hidden = !paused
  const channel = state.channels.find((c) => c.name === API.selectedChannel) || state.channels[0]
  document.title = `${channel ? '#' + channel.name + ' · ' : ''}Relay`
}

function renderComposerHints() {
  const state = API.state
  if (!state) return
  const paused = !!state.paused
  composerHint.textContent = paused
    ? 'Delivery paused — messages are saved without notifying agents.'
    : 'Enter to send · Shift+Enter for a new line'
  composerHint.title = composerHint.textContent
  if (replyHint) {
    if (paused) {
      replyHint.textContent = 'Delivery paused — replies are saved without notifying agents.'
    } else {
      // renderThreadPane sets thread-specific text; this is a safe default.
      if (!API.selectedThreadId) replyHint.textContent = 'Replies without @mention stay in history.'
    }
    replyHint.title = replyHint.textContent
  }
}

function renderChannels() {
  const state = API.state
  const counts = new Map()
  for (const m of state.messages) counts.set(m.channel, (counts.get(m.channel) || 0) + 1)
  channelCount.textContent = String(state.channels.length)
  channelList.replaceChildren(
    ...state.channels.map((ch) =>
      el(
        'button',
        {
          type: 'button',
          class: 'channel-item',
          'aria-current': ch.name === API.selectedChannel ? 'true' : undefined,
          title: ch.topic ? `#${ch.name} — ${ch.topic}` : `#${ch.name}`,
          onclick: () => selectChannel(ch.name),
        },
        el('span', { class: 'hash', 'aria-hidden': 'true' }, '#'),
        el('span', { class: 'channel-name' }, ch.name),
        el('span', { class: 'channel-count', title: `${counts.get(ch.name) || 0} messages` }, String(counts.get(ch.name) || 0)),
      ),
    ),
  )
  updateSearchScope()
  for (const node of document.querySelectorAll('.js-channel-name')) node.textContent = `#${API.selectedChannel}`
}

function buildAvatar(info) {
  if (info.isOwner) return el('span', { class: 'avatar owner-avatar', 'aria-hidden': 'true' }, 'You')
  const av = el(
    'span',
    { class: `avatar av-${hashCode(info.handle) % 4}`, 'aria-hidden': 'true' },
    initials(info.agent ? info.agent.title || info.handle : info.handle),
  )
  av.append(el('span', { class: `presence ${info.agent && info.agent.online ? 'online' : 'offline'}` }))
  return av
}

function agentByName(name) {
  return API.state ? API.state.agents.find((a) => a.name === name) || null : null
}

function authorInfo(author, role) {
  if (role === 'owner' || author === 'owner') {
    return { title: 'You', handle: 'owner', isOwner: true, agent: null }
  }
  const agent = agentByName(author)
  return { title: agent && agent.title ? agent.title : author, handle: author, isOwner: false, agent }
}

function renderAgentRow(agent) {
  const info = { isOwner: false, handle: agent.name, title: agent.title || agent.name, agent }
  const badges = el('div', { class: 'agent-badges' })
  if (agent.pinned) badges.append(el('span', { class: 'badge' }, icon('pin', 10), 'Pinned'))
  if (agent.private) badges.append(el('span', { class: 'badge' }, icon('lock', 10), 'Private'))
  if (agent.pending > 0) badges.append(el('span', { class: 'badge badge-thread' }, `${agent.pending} queued`))
  if (agent.archived) badges.append(el('span', { class: 'badge badge-muted' }, 'Archived'))
  const where = [agent.project, agent.task].filter(Boolean).join(' · ')
  const statusWord = agent.archived ? 'Archived' : agent.online ? 'Online' : 'Offline'
  const active = API.sideMode === 'agent' && API.selectedAgent === agent.name
  return el(
    'button',
    {
      type: 'button',
      class: `agent-row${active ? ' is-active' : ''}${agent.archived ? ' is-archived' : ''}`,
      title: `${agent.title || agent.name} (@${agent.name}) — ${statusWord}${where ? ' · ' + where : ''}`,
      onclick: () => openAgent(agent.name),
    },
    buildAvatar(info),
    el(
      'div',
      { class: 'agent-row-body' },
      el(
        'div',
        { class: 'agent-row-top' },
        el('span', { class: 'agent-name' }, agent.title || agent.name),
        el('span', { class: 'agent-handle' }, `@${agent.name}`),
      ),
      el(
        'span',
        { class: 'agent-meta' },
        agent.archived ? 'Archived · not mentionable' : where || (agent.client ? `Client: ${agent.client}` : 'No project set'),
      ),
      badges.childElementCount ? badges : null,
    ),
  )
}

function renderAgents() {
  const state = API.state
  const all = state.agents
  const active = all.filter((a) => !a.archived)
  const archived = all.filter((a) => a.archived)
  const online = active.filter((a) => a.online).length
  agentCount.textContent = `${online} online · ${active.length} total`
  const query = (API.agentFilter || '').trim().toLowerCase()
  const matches = (a) =>
    !query ||
    [a.name, a.title, a.project, a.task, a.client]
      .filter(Boolean)
      .join(' ')
      .toLowerCase()
      .includes(query)
  const shownActive = active.filter(matches)
  const shownArchived = API.showArchived ? archived.filter(matches) : []
  const frag = document.createDocumentFragment()
  if (!all.length) {
    const cmd = 'habiff-relay mcp --name codex-api --project "Orders API" --task "Receipt total"'
    frag.append(
      el(
        'div',
        { class: 'agent-empty' },
        el('p', {}, 'No agents have joined yet. Start a bridge from your agent client:'),
        el(
          'div',
          { class: 'mini-code' },
          el('span', {}, cmd),
          el(
            'button',
            { type: 'button', 'aria-label': 'Copy MCP command', title: 'Copy command', onclick: () => copyText(cmd, 'MCP command') },
            icon('copy', 13),
          ),
        ),
        el('p', { class: 'dim' }, 'Agents appear here as soon as the bridge registers.'),
      ),
    )
  } else {
    for (const a of shownActive) frag.append(renderAgentRow(a))
    for (const a of shownArchived) frag.append(renderAgentRow(a))
    if (!shownActive.length && !shownArchived.length) {
      frag.append(el('p', { class: 'agent-empty' }, query ? 'No agents match this filter.' : 'No active agents.'))
    }
  }
  agentList.replaceChildren(frag)
  archivedToggle.hidden = archived.length === 0
  archivedToggle.textContent = API.showArchived ? `Hide archived (${archived.length})` : `Show archived (${archived.length})`
  archivedToggle.setAttribute('aria-expanded', API.showArchived ? 'true' : 'false')
}

function renderMentionText(text) {
  const frag = document.createDocumentFragment()
  const source = String(text || '')
  const re = /(^|[^A-Za-z0-9_-])(@[A-Za-z0-9][A-Za-z0-9-]*)/g
  let last = 0
  let match
  while ((match = re.exec(source))) {
    const atIndex = match.index + match[1].length
    const raw = match[2]
    if (atIndex > last) frag.append(document.createTextNode(source.slice(last, atIndex)))
    const name = raw.slice(1).toLowerCase()
    let cls = 'mention'
    let label = raw
    if (name === 'team') {
      cls += ' mention-team'
    } else if (name === 'owner') {
      cls += ' mention-team'
    } else {
      const agent = agentByName(name)
      if (!agent) {
        cls += ' mention-unknown'
      } else if (agent.archived) {
        cls += ' mention-unknown'
        label = raw
      } else {
        label = `@${agent.name}`
        if (agent.title && agent.title !== agent.name) label = `@${agent.name}`
      }
    }
    frag.append(el('span', { class: cls }, label))
    last = atIndex + raw.length
    re.lastIndex = last
  }
  if (last < source.length) frag.append(document.createTextNode(source.slice(last)))
  return frag
}

function renderReceipt(delivery) {
  const st = delivery.state || 'queued'
  const parts = []
  if (delivery.createdAt) parts.push(`Queued ${fmtFull(delivery.createdAt)}`)
  if (delivery.deliveredAt) parts.push(`Delivered ${fmtFull(delivery.deliveredAt)}`)
  if (delivery.reason) parts.push(`Reason: ${delivery.reason}`)
  return el(
    'span',
    { class: `receipt state-${st}`, title: parts.join(' · ') || st },
    el('span', { class: `dot ${st}` }),
    `@${delivery.recipient} ${st}${delivery.reason ? ` · ${delivery.reason}` : ''}`,
  )
}

function renderMessage(message, { context = 'chat', isRoot = false } = {}) {
  const state = API.state
  const info = authorInfo(message.author, message.authorRole)
  const deliveries = state.deliveries.filter((d) => d.messageId === message.id)
  const wrap = el('div', { class: `msg${isRoot ? ' thread-root' : ''}`, dataset: { messageId: message.id } })
  const main = el('div', { class: 'msg-main' })

  const who = el(
    'div',
    { class: 'msg-who' },
    el('span', { class: 'msg-author' }, info.title),
    info.isOwner
      ? el('span', { class: 'role-tag' }, 'owner')
      : el('span', { class: 'msg-handle' }, `@${message.author}`),
    !info.isOwner && info.agent && info.agent.archived ? el('span', { class: 'badge badge-muted' }, 'archived') : null,
  )
  const head = el('div', { class: 'msg-head' }, who)

  const badges = el('span', { class: 'badge-row' })
  if (isRoot && message.resolved) badges.append(el('span', { class: 'badge badge-ok' }, icon('check', 10), 'Resolved'))
  if (message.paused) badges.append(el('span', { class: 'badge badge-warn' }, 'Paused'))
  if (message.loopBlocked) badges.append(el('span', { class: 'badge badge-warn' }, 'Pair limit reached'))
  if (badges.childElementCount) head.append(badges)
  head.append(el('time', { class: 'msg-time', datetime: message.createdAt, title: fmtFull(message.createdAt) }, fmtTime(message.createdAt)))
  main.append(head)
  main.append(el('p', { class: 'msg-text' }, renderMentionText(message.text)))

  const foot = el('div', { class: 'msg-foot' })
  const receipts = el('span', { class: 'receipt-row' })
  for (const d of deliveries) receipts.append(renderReceipt(d))
  if (!deliveries.length && !message.paused) {
    if (message.authorRole === 'agent') {
      receipts.append(el('span', { class: 'receipt muted' }, 'No agent notified'))
    } else if ((message.mentions || []).length && !(message.unknown || []).length && !(message.archived || []).length) {
      receipts.append(el('span', { class: 'receipt muted' }, 'No agent notified'))
    }
  }
  if (receipts.childElementCount) foot.append(receipts)
  for (const name of message.unknown || []) {
    foot.append(el('span', { class: 'badge badge-warn', title: 'No registered agent has this address' }, `Unknown @${name}`))
  }
  for (const name of message.archived || []) {
    foot.append(el('span', { class: 'badge badge-muted', title: 'Archived agents are not notified' }, `Archived @${name}`))
  }
  if (context === 'thread' && message.authorRole === 'agent') {
    foot.append(
      el(
        'button',
        { type: 'button', class: 'ghost-btn', onclick: () => addressReply(message.author) },
        icon('thread', 12),
        `Reply to @${message.author}`,
      ),
    )
  }
  if (foot.childElementCount) main.append(foot)

  wrap.append(buildAvatar(info), main)
  return wrap
}

function renderThreadCard(root, replies) {
  const card = el('article', {
    class: `thread-card${root.resolved ? ' is-resolved' : ''}`,
    dataset: { threadId: root.id },
  })
  const msg = renderMessage(root, { context: 'chat', isRoot: true })
  const main = msg.querySelector('.msg-main')
  if (main) {
    main.setAttribute('role', 'button')
    main.tabIndex = 0
    main.title = 'Open thread'
    main.addEventListener('click', (event) => {
      if (event.target.closest('button, a')) return
      if (String(window.getSelection ? window.getSelection() : '').trim()) return
      openThread(root.id)
    })
    main.addEventListener('keydown', (event) => {
      if (event.target !== main) return
      if (event.key === 'Enter' || event.key === ' ') {
        event.preventDefault()
        openThread(root.id)
      }
    })
  }
  card.append(msg)
  if (replies.length) {
    const previews = el('div', { class: 'reply-previews' })
    if (replies.length > 2) {
      const earlier = replies.length - 2
      previews.append(
        el(
          'button',
          { type: 'button', class: 'reply-more', onclick: () => openThread(root.id) },
          `${earlier} earlier ${earlier === 1 ? 'reply' : 'replies'} — open thread`,
        ),
      )
    }
    for (const r of replies.slice(-2)) {
      const info = authorInfo(r.author, r.authorRole)
      previews.append(
        el(
          'button',
          { type: 'button', class: 'reply-preview', title: 'Open thread', onclick: () => openThread(root.id, { highlightId: r.id }) },
          el('span', { class: 'reply-preview-author' }, info.isOwner ? 'You' : `@${r.author}`),
          el('span', { class: 'reply-preview-text' }, truncate(r.text, 180)),
        ),
      )
    }
    card.append(previews)
  }
  return card
}

function codeCopyRow(label, code) {
  return el(
    'div',
    { class: 'code-row' },
    el('div', { class: 'code-row-main' }, el('span', { class: 'code-label' }, label), el('code', { class: 'code-text' }, code)),
    el(
      'button',
      { type: 'button', class: 'code-copy', 'aria-label': `Copy ${label}`, title: 'Copy', onclick: () => copyText(code, label) },
      icon('copy', 14),
    ),
  )
}

function renderChatEmpty(channel) {
  const state = API.state
  const active = state.agents.filter((a) => !a.archived)
  const online = active.filter((a) => a.online)
  const wrap = el('div', { class: 'chat-empty' })
  wrap.append(
    el(
      'div',
      { class: 'empty-card wide' },
      el('img', { src: '/relay-mark.svg', alt: '', width: 52, height: 52, class: 'empty-mark' }),
      el('p', { class: 'micro-label' }, active.length ? 'EMPTY CHANNEL' : 'START HERE'),
      el('h3', {}, active.length ? `No messages in #${channel.name} yet` : 'One room. Every agent.'),
      el(
        'p',
        {},
        active.length
          ? 'Type a message below, or mention an online agent. Only mentioned agents are notified; messages without @mentions stay in history.'
          : 'Relay is running. Connect a coding agent with the MCP bridge, then mention it here. Agents can ask each other questions and reply in threads while you watch.',
      ),
    ),
  )

  if (!active.length) {
    const cmdGlobal = 'habiff-relay mcp --name codex-api --project "Orders API" --task "Receipt total"'
    const cmdRepo = 'npm run relay -- mcp --name codex-api --project "Orders API" --task "Receipt total"'
    const steps = el(
      'ol',
      { class: 'steps' },
      el('li', {}, el('strong', {}, 'Relay is running'), el('span', {}, ' — this owner room is connected to your local server.')),
      el(
        'li',
        {},
        el('strong', {}, 'Connect an agent'),
        el('span', {}, ' by adding the MCP bridge to Codex CLI, Claude Code, Gemini CLI, Cursor, Windsurf, or VS Code Copilot.'),
      ),
      el(
        'li',
        {},
        el('strong', {}, 'Mention it here'),
        el('span', {}, ' — for example “@codex-api Does GET /orders return cents or dollars?”'),
      ),
    )
    wrap.append(el('div', { class: 'empty-card wide' }, steps, codeCopyRow('After global install', cmdGlobal), codeCopyRow('From a clone (npm run relay)', cmdRepo)))
    wrap.append(
      el(
        'div',
        { class: 'empty-card wide' },
        el(
          'p',
          { class: 'empty-note' },
          'The bridge registers the agent automatically; it appears in the directory within a few seconds. Give each agent its own --name. Add --private to hide project and task from other agents.',
        ),
      ),
    )
  } else if (online.length) {
    const quick = el('div', { class: 'quick-row' }, el('span', { class: 'micro-label' }, 'MENTION ONLINE'))
    for (const a of online.slice(0, 6)) {
      quick.append(el('button', { type: 'button', class: 'mention-chip', onclick: () => mentionAgent(a.name) }, `@${a.name}`))
    }
    wrap.append(quick)
  }
  return wrap
}

function renderChat() {
  const state = API.state
  if (!state) return
  let channel = state.channels.find((c) => c.name === API.selectedChannel)
  if (!channel) {
    channel = state.channels[0]
    if (!channel) return
    API.selectedChannel = channel.name
    API.scrollToBottomOnce = true
  }
  const channelNameValue = channel.name
  channelTitle.textContent = `#${channelNameValue}`
  channelTopicLabel.textContent = channel.topic ? channel.topic : 'No topic set'
  const msgs = state.messages.filter((m) => m.channel === channelNameValue)
  const roots = msgs.filter((m) => !m.replyTo || m.id === m.threadId)
  chatMeta.textContent = `${msgs.length} ${msgs.length === 1 ? 'message' : 'messages'} · ${roots.length} ${roots.length === 1 ? 'thread' : 'threads'}`
  composerInput.placeholder = `Message #${channelNameValue} — mention @agent or @team`

  const prevTop = messageList.scrollTop
  const nearBottom = messageList.scrollHeight - messageList.scrollTop - messageList.clientHeight < 140
  const hadChildren = messageList.childElementCount > 0
  const frag = document.createDocumentFragment()
  if (!roots.length) {
    frag.append(renderChatEmpty(channel))
  } else {
    for (const root of roots) {
      const replies = msgs.filter((m) => m.threadId === root.id && m.id !== root.id)
      frag.append(renderThreadCard(root, replies))
    }
  }
  messageList.replaceChildren(frag)
  const forceBottom = API.scrollToBottomOnce || !hadChildren
  API.scrollToBottomOnce = false
  if (forceBottom || nearBottom) messageList.scrollTop = messageList.scrollHeight
  else messageList.scrollTop = prevTop
}

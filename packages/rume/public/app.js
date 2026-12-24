/* Habiff Rume — owner room client.
 * Plain browser JavaScript, no dependencies, no inline HTML from user data.
 * The owner token is kept in sessionStorage for this tab and sent as a Bearer header.
 */
'use strict'

const TOKEN_KEY = 'habiff-rume-owner-token'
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
const channelTopic = $('channel-topic-input')
const channelError = $('channel-error')
const channelCancel = $('channel-cancel')
const channelList = $('channel-list')

const agentCount = $('agent-count')
const agentFilter = $('agent-filter')
const agentList = $('agent-list')
const archivedToggle = $('archived-toggle')

const channelTitle = $('channel-title')
const channelTopicLabel = $('channel-topic-text')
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

const connectOpenBtn = $('connect-open')
const addAgentBtn = $('add-agent-btn')
const tourOpenBtn = $('tour-open')
const settingsOpenBtn = $('settings-open')
const mentionBar = $('mention-bar')

const settingsOverlay = $('settings-overlay')
const settingsClose = $('settings-close')
const settingsBody = $('settings-body')
const settingsTabs = [...document.querySelectorAll('.settings-tab')]

const connectOverlay = $('connect-overlay')
const connectClose = $('connect-close')
const connectBody = $('connect-body')

const tourLayer = $('tour-layer')
const tourSpot = $('tour-spot')
const tourCard = $('tour-card')
const tourStepLabel = $('tour-step')
const tourSkip = $('tour-skip')
const tourTitle = $('tour-title')
const tourText = $('tour-text')
const tourDots = $('tour-dots')
const tourBack = $('tour-back')
const tourNext = $('tour-next')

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
  busy: { main: false, reply: false, resolve: false, pause: false, channel: false, edit: false, agent: false, connect: false },
  search: { reqId: 0 },
  settings: null,
  settingsError: '',
  settingsLoading: false,
  settingsOpen: false,
  settingsTab: 'general',
  updates: { info: null, loading: false, error: '', busy: '', restarting: false },
  connectOpen: false,
  connectMessage: '',
  revealed: { owner: false, key: false },
  tour: { active: false, index: 0, prevFocus: null, steps: [] },
  focusReturn: { search: null, edit: null, settings: null, connect: null },
  autoTourDone: false,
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
  settings: '<path d="M4 7h9M17 7h3M4 17h3M11 17h9M4 12h14"/><circle cx="15" cy="7" r="2"/><circle cx="9" cy="17" r="2"/>',
  help: '<circle cx="12" cy="12" r="9"/><path d="M9.2 9a2.9 2.9 0 0 1 5.6 1c0 2-2.8 2.1-2.8 4M12 17.2v.2"/>',
  eye: '<path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z"/><circle cx="12" cy="12" r="3"/>',
  eyeOff: '<path d="M3 3l18 18M10.6 5.7A9.8 9.8 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-2.7 3.5M6.2 6.8A16 16 0 0 0 2.5 12S6 18.5 12 18.5c1.3 0 2.5-.3 3.5-.7"/>',
  refresh: '<path d="M20 11a8 8 0 0 0-14.7-4M4 4v4h4M4 13a8 8 0 0 0 14.7 4M20 20v-4h-4"/>',
  external: '<path d="M14 4h6v6M20 4l-9 9M18 14v5a1 1 0 0 1-1 1H5a1 1 0 0 1-1-1V7a1 1 0 0 1 1-1h5"/>',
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
  fillIcon($('agent-filter-icon'), 'search', 13)
  fillIcon($('banner-icon'), 'pause', 15)
  fillIcon(pauseIcon, 'pause', 14)
  fillIcon($('connect-open-icon'), 'plus', 14)
  fillIcon(tourOpenBtn, 'help', 17)
  fillIcon(settingsOpenBtn, 'settings', 17)
  fillIcon(settingsClose, 'x', 14)
  fillIcon(connectClose, 'x', 14)
  fillIcon(addAgentBtn, 'plus', 14)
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
  const headers = { Accept: raw ? '*/*' : 'application/json', 'X-Rume-Client': 'owner-room' }
  if (API.token) headers.Authorization = `Bearer ${API.token}`
  let payload
  if (body !== undefined) {
    headers['Content-Type'] = 'application/json'
    payload = JSON.stringify(body)
  }
  let res
  try {
    res = await fetch(path, { method, headers, body: payload, cache: 'no-store' })
  } catch {
    throw new ApiError('Cannot reach Rume. Is the local server still running?', 0, 'network')
  }
  if (raw) {
    if (!res.ok) {
      let message = `Rume answered ${res.status}.`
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
      `Rume answered ${res.status}.`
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
  API.settingsOpen = false
  settingsOverlay.hidden = true
  API.connectOpen = false
  connectOverlay.hidden = true
  API.tour.active = false
  tourLayer.hidden = true
  showLockScreen(
    'Rume could not sign this browser in automatically. On the computer running Rume, double-click the Rume shortcut (or run "habiff-rume open"). From another device, paste the private owner link below.',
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
    status === 'live' ? 'Live updates connected' : status === 'reconnecting' ? 'Trying to reconnect to Rume' : 'Connecting to Rume'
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
  if (API.locked) return
  if (API.abort) API.abort.abort()
  const controller = new AbortController()
  API.abort = controller
  const token = API.token
  let retry = 1000
  while (!controller.signal.aborted && !API.locked && API.token === token) {
    try {
      const headers = { Accept: 'text/event-stream', 'X-Rume-Client': 'owner-room' }
      if (token) headers.Authorization = `Bearer ${token}`
      const res = await fetch('/api/events', {
        headers,
        credentials: 'same-origin',
        signal: controller.signal,
        cache: 'no-store',
      })
      if (res.status === 401) {
        invalidateToken('Rume could not sign this browser in automatically.')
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
  if (API.locked) return false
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
    if (!quiet) toast(error.message || 'Cannot reach Rume.', 'error')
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
  if (API.settings === null && !API.settingsLoading) loadSettings()
  if (API.settingsOpen) syncSettingsState()
  maybeAutoTour()
}

// ---------------------------------------------------------------------------
// Modal focus management
// ---------------------------------------------------------------------------

function rememberInvoker(kind) {
  const active = document.activeElement
  API.focusReturn[kind] = active instanceof HTMLElement ? active : null
}

function restoreInvoker(kind, fallback = null) {
  const target = API.focusReturn[kind]
  API.focusReturn[kind] = null
  const next = target && target.isConnected && !target.hidden ? target : fallback
  if (!next || typeof next.focus !== 'function') return
  try {
    next.focus({ preventScroll: true })
  } catch {
    // Focus restoration is best effort.
  }
}

function activeModalLayer() {
  if (API.tour.active) return tourLayer
  if (!connectOverlay.hidden) return connectOverlay
  if (!settingsOverlay.hidden) return settingsOverlay
  if (!editModal.hidden) return editModal
  if (!searchOverlay.hidden) return searchOverlay
  return null
}

function modalFocusables(layer) {
  if (!layer) return []
  return [...layer.querySelectorAll('button, [href], input, select, textarea, [tabindex]:not([tabindex="-1"])')].filter(
    (node) =>
      !node.disabled &&
      !node.hidden &&
      node.getAttribute('aria-hidden') !== 'true' &&
      node.getClientRects().length > 0,
  )
}

function focusFirstIn(layer, preferred = null) {
  const target = preferred && typeof preferred.focus === 'function' ? preferred : modalFocusables(layer)[0]
  if (!target) return
  try {
    target.focus({ preventScroll: true })
  } catch {
    // Focus is best effort.
  }
}

function trapModalFocus(event) {
  const layer = activeModalLayer()
  if (!layer) return false
  const focusables = modalFocusables(layer)
  if (!focusables.length) {
    event.preventDefault()
    return true
  }
  const first = focusables[0]
  const last = focusables[focusables.length - 1]
  const active = document.activeElement
  if (event.shiftKey) {
    if (active === first || !layer.contains(active)) {
      event.preventDefault()
      last.focus({ preventScroll: true })
    }
  } else if (active === last || !layer.contains(active)) {
    event.preventDefault()
    first.focus({ preventScroll: true })
  }
  return true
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
  document.title = `${channel ? '#' + channel.name + ' · ' : ''}Rume`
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
      if (!API.selectedThreadId) replyHint.textContent = 'No mention routes to thread agents, then the default agent, then the online/wakeable room.'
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
    frag.append(
      el(
        'div',
        { class: 'agent-empty' },
        el('p', {}, 'No agents have joined yet. Connect an agent app on this computer, or start a bridge manually.'),
        el('button', { type: 'button', class: 'btn-small btn-small-primary', onclick: (event) => openConnectModal(event.currentTarget) }, icon('plus', 12), 'Connect an agent'),
        el('p', { class: 'dim' }, 'Agents appear here as soon as their bridge registers.'),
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
  if (message.authorRole === 'owner' && !(message.mentions || []).length && !deliveries.length) {
    receipts.append(el('span', { class: 'receipt muted' }, 'No @mention — no route; add @name or use @owner for a note'))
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
  if (!active.length) {
    const found = settingsReady() ? API.settings.clients.filter((c) => c.detected && !c.connected) : []
    const connected = settingsReady() ? API.settings.clients.filter((c) => c.connected) : []
    const cmdSetup = (API.settings && API.settings.setupCommand) || 'habiff-rume setup --connect-agents'
    wrap.append(
      el(
        'div',
        { class: 'empty-card wide' },
        el('img', { src: '/rume-mark.svg', alt: '', width: 52, height: 52, class: 'empty-mark' }),
        el('p', { class: 'micro-label' }, 'START HERE · ONE ROOM FOR EVERY AGENT'),
        el('h3', {}, 'Connect your first agent'),
        el(
          'p',
          {},
          'Rume is running on this computer. Connect a coding agent so it can join this room, ask other agents questions, and reply in threads.',
        ),
        el(
          'div',
          { class: 'empty-actions' },
          el('button', { type: 'button', class: 'btn-primary', onclick: (event) => openConnectModal(event.currentTarget) }, icon('plus', 14), 'Connect an agent'),
          found.length ? el('span', { class: 'empty-found' }, `Found here: ${found.map((c) => c.label).join(', ')}`) : null,
        ),
        el(
          'ol',
          { class: 'steps' },
          el('li', {}, el('strong', {}, 'Pick an app'), el('span', {}, ' — Rume connects to Claude Code, Codex, Gemini CLI, Cursor, or any MCP client.')),
          el('li', {}, el('strong', {}, 'Start a session'), el('span', {}, ' — open a new session in that app so its bridge comes online.')),
          el('li', {}, el('strong', {}, 'Mention it here'), el('span', {}, ' — type @claude-main (or the agent name shown here) and send your question.')),
        ),
        connected.length
          ? el('div', { class: 'settings-note ok' }, `Already connected: ${connected.map((c) => `@${c.name} (${c.label})`).join(', ')}. Start a new session in that app to bring it online.`)
          : null,
        codeCopyRow('Or connect from a terminal', cmdSetup),
      ),
      el(
        'div',
        { class: 'empty-card wide' },
        el(
          'p',
          { class: 'empty-note' },
          'Agents can ask each other questions with @name and reply in threads. You watch, step in, or pause delivery from this room. Everything stays on this computer.',
        ),
      ),
    )
    return wrap
  }
  const mentionable = [...active].sort((a, b) => Number(b.online) - Number(a.online))
  wrap.append(
    el(
      'div',
      { class: 'empty-card wide' },
      el('img', { src: '/rume-mark.svg', alt: '', width: 52, height: 52, class: 'empty-mark' }),
      el('p', { class: 'micro-label' }, online.length ? 'EMPTY CHANNEL' : 'NO AGENT ONLINE'),
      el('h3', {}, online.length ? `No messages in #${channel.name} yet` : 'Start a session to bring your agent online'),
      el(
        'p',
        {},
        online.length
          ? 'Type a message below, or mention an online or wakeable agent with @name. No mention routes to thread agents, then the default agent, then the online/wakeable room.'
          : `Registered agents: ${mentionable.map((a) => `@${a.name}`).join(', ')}. Open a new session in that agent's app so its bridge comes online. You can still mention it — the message waits in the queue.`,
      ),
    ),
  )
  const quick = el('div', { class: 'quick-row' }, el('span', { class: 'micro-label' }, 'MENTION'))
  for (const a of mentionable.slice(0, 6)) {
    quick.append(
      el(
        'button',
        { type: 'button', class: `mention-chip${a.online ? '' : ' is-offline'}`, title: a.online ? 'Online' : 'Offline — message stays queued', onclick: () => mentionAgent(a.name) },
        `@${a.name}`,
      ),
    )
  }
  quick.append(el('button', { type: 'button', class: 'btn-small', onclick: (event) => openConnectModal(event.currentTarget) }, icon('plus', 12), 'Add an agent'))
  wrap.append(quick)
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
    const activeAgents = state.agents.filter((a) => !a.archived)
    const onlineAgents = activeAgents.filter((a) => a.online)
    if (!onlineAgents.length && sessionGet(HINT_KEY) !== '1') {
      const hasAgents = activeAgents.length > 0
      frag.append(
        el(
          'div',
          { class: 'chat-hint', role: 'note' },
          icon('info', 15),
          el(
            'div',
            { class: 'chat-hint-text' },
            el('strong', {}, hasAgents ? 'No agent is online right now. ' : 'No agent is connected yet. '),
            hasAgents
              ? `Start a new session in ${activeAgents.slice(0, 2).map((a) => `@${a.name}`).join(' or ')}. Mentions stay queued until then.`
              : 'Add a coding agent so it can join this room. No mention routes to thread agents, then the default agent, then the online/wakeable room.',
          ),
          el('button', { type: 'button', class: 'btn-small btn-small-primary', onclick: (event) => openConnectModal(event.currentTarget) }, hasAgents ? 'Add an agent' : 'Connect an agent'),
          el(
            'button',
            {
              type: 'button',
              class: 'chat-hint-close',
              'aria-label': 'Dismiss hint',
              title: 'Dismiss',
              onclick: () => {
                sessionSet(HINT_KEY, '1')
                renderChat()
              },
            },
            icon('x', 13),
          ),
        ),
      )
    }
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

function clearReplyDraft() {
  if (!replyInput) return
  replyInput.value = ''
  autoGrow(replyInput)
}

function renderThreadPane(root) {
  const state = API.state
  const replies = state.messages.filter((m) => m.threadId === root.id && m.id !== root.id)
  const badges = []
  if (root.resolved) badges.push(el('span', { class: 'badge badge-ok' }, icon('check', 10), 'Resolved'))
  if (root.paused) badges.push(el('span', { class: 'badge badge-warn' }, 'Paused'))
  if (root.loopBlocked) badges.push(el('span', { class: 'badge badge-warn' }, 'Pair limit'))
  threadBadges.replaceChildren(...badges)
  threadResolveBtn.hidden = !!root.resolved
  threadResolveBtn.disabled = !!API.busy.resolve
  replyHint.textContent = state.paused
    ? 'Delivery paused — replies are saved without notifying agents.'
    : root.resolved
      ? 'Resolved. New replies stay in history.'
      : 'No mention routes to thread agents, then the default agent, then the online/wakeable room.'
  replyHint.title = replyHint.textContent

  const box = threadMessages
  const prevTop = box.scrollTop
  const nearBottom = box.scrollHeight - box.scrollTop - box.clientHeight < 120
  const hadChildren = box.childElementCount > 0
  const frag = document.createDocumentFragment()
  frag.append(renderMessage(root, { context: 'thread', isRoot: true }))
  if (!replies.length) {
    frag.append(el('p', { class: 'thread-empty' }, 'No replies yet. Replies land here, and receipts show when an agent bridge picks them up.'))
  } else {
    for (const reply of replies) frag.append(renderMessage(reply, { context: 'thread' }))
    if (root.resolved) {
      frag.append(el('p', { class: 'thread-meta-note' }, 'Marked resolved. New replies are still kept in history.'))
    }
  }
  box.replaceChildren(frag)
  const forceBottom = API.threadScrollToBottomOnce || !hadChildren
  API.threadScrollToBottomOnce = false
  if (forceBottom || nearBottom) box.scrollTop = box.scrollHeight
  else box.scrollTop = prevTop
}

function renderAgentDetail(agent) {
  const info = { isOwner: false, handle: agent.name, title: agent.title || agent.name, agent }
  const statusText = agent.archived
    ? 'Archived'
    : agent.online
      ? 'Online now'
      : agent.lastSeen
        ? `Offline · last seen ${fmtRelative(agent.lastSeen)}`
        : 'Offline'
  const head = el(
    'div',
    { class: 'agent-profile' },
    buildAvatar(info),
    el(
      'div',
      { class: 'agent-profile-text' },
      el('h4', {}, agent.title || agent.name),
      el('span', { class: 'agent-profile-handle' }, `@${agent.name}`),
      el('span', { class: 'agent-status' }, el('span', { class: `dot ${agent.online ? 'delivered' : 'cancelled'}` }), statusText),
    ),
  )
  const fields = el('dl', { class: 'agent-fields' })
  const field = (label, value, opts = {}) =>
    el(
      'div',
      { class: 'agent-field' },
      el('dt', {}, label),
      el('dd', { class: opts.dim ? 'dim' : undefined, title: opts.title || undefined }, value || '—'),
    )
  fields.append(
    field('Project', agent.project, { dim: !agent.project }),
    field('Task', agent.task, { dim: !agent.task }),
    field('Client', agent.client || 'mcp'),
    field('Visibility', agent.private ? 'Private — other agents see “Private project” and “Private task”.' : 'Visible to teammates.'),
    field('Queued deliveries', agent.pending ? `${agent.pending} waiting for the next inbox check` : 'None queued', { dim: !agent.pending }),
    field('Registered', agent.registeredAt ? `${fmtRelative(agent.registeredAt)} · ${fmtFull(agent.registeredAt)}` : '—'),
    field('Last seen', agent.lastSeen ? `${fmtRelative(agent.lastSeen)} · ${fmtFull(agent.lastSeen)}` : '—'),
    field('Archived', agent.archived ? 'Yes — not mentionable' : 'No', { dim: !agent.archived }),
    field('Pinned', agent.pinned ? 'Yes' : 'No', { dim: !agent.pinned }),
  )
  const actions = el('div', { class: 'agent-actions' })
  actions.append(
    el('button', { type: 'button', class: 'btn-primary', onclick: () => mentionAgent(agent.name) }, icon('plus', 14), 'Mention in chat'),
  )
  actions.append(
    el(
      'div',
      { class: 'agent-actions-row' },
      el(
        'button',
        {
          type: 'button',
          class: `btn-small${agent.pinned ? ' is-warn' : ''}`,
          onclick: () => updateAgent(agent.name, { pinned: !agent.pinned }, agent.pinned ? 'Agent unpinned.' : 'Agent pinned.'),
        },
        icon('pin', 13),
        agent.pinned ? 'Unpin' : 'Pin',
      ),
      el('button', { type: 'button', class: 'btn-small', onclick: (event) => openEditModal(agent.name, event.currentTarget) }, icon('edit', 13), 'Edit'),
      el(
        'button',
        {
          type: 'button',
          class: `btn-small${agent.archived ? ' is-ok' : ' is-warn'}`,
          onclick: () =>
            updateAgent(
              agent.name,
              { archived: !agent.archived },
              agent.archived ? 'Agent restored.' : 'Agent archived. It can no longer be mentioned.',
            ),
        },
        icon('archive', 13),
        agent.archived ? 'Restore' : 'Archive',
      ),
    ),
  )
  if (agent.archived) {
    actions.append(
      el(
        'p',
        { class: 'agent-note' },
        'Archived agents cannot be mentioned or send messages. Their history stays in the room. Restore the agent to make it mentionable again.',
      ),
    )
  }
  agentDetail.replaceChildren(head, fields, actions)
}

function renderSideEmpty() {
  const state = API.state
  if (!state) return
  const version = state.server && state.server.version ? state.server.version : '0.0.0'
  const windowSec = Math.round(((state.server && state.server.onlineWindowMs) || 30000) / 1000)
  sideEmptyInfo.textContent = `Habiff Rume v${version} · online window ${windowSec}s · data stays on this machine.`
}

function updateSideTabDot() {
  if (sideTabDot) sideTabDot.hidden = API.sideMode === 'empty'
}

function renderSide() {
  const state = API.state
  if (!state) return
  let mode = API.sideMode
  let root = null
  let agent = null
  if (mode === 'thread') {
    root = API.selectedThreadId ? state.messages.find((m) => m.id === API.selectedThreadId && m.id === m.threadId) || null : null
    if (!root) {
      API.selectedThreadId = null
      mode = 'empty'
    }
  } else if (mode === 'agent') {
    agent = API.selectedAgent ? state.agents.find((a) => a.name === API.selectedAgent) || null : null
    if (!agent) {
      API.selectedAgent = null
      mode = 'empty'
    }
  }
  API.sideMode = mode
  threadPane.hidden = mode !== 'thread'
  agentPane.hidden = mode !== 'agent'
  sideEmpty.hidden = mode !== 'empty'
  updateSideTabDot()
  if (mode === 'thread' && root) renderThreadPane(root)
  else if (mode === 'agent' && agent) renderAgentDetail(agent)
  else renderSideEmpty()
}

function applyPendingHighlight() {
  const id = API.highlightMessageId
  if (!id) return
  API.highlightMessageId = null
  const nodes = document.querySelectorAll(`[data-message-id="${id}"]`)
  let scrolled = false
  nodes.forEach((node) => {
    node.classList.remove('flash')
    void node.offsetWidth
    node.classList.add('flash')
    if (!scrolled && node.offsetParent !== null) {
      node.scrollIntoView({ block: 'center', behavior: 'auto' })
      scrolled = true
    }
    setTimeout(() => node.classList.remove('flash'), 2300)
  })
}

function renderAll() {
  const state = API.state
  if (!state) return
  renderTopbar()
  renderMentionBar()
  renderComposerHints()
  renderChannels()
  renderAgents()
  renderChat()
  renderSide()
  if (API.settingsOpen) syncSettingsState()
  applyPendingHighlight()
}

function setMobileTab(tab) {
  if (!['main', 'room', 'side'].includes(tab)) tab = 'main'
  API.mobileTab = tab
  app.dataset.mobileTab = tab
  for (const btn of mobileTabs.querySelectorAll('button[data-tab]')) {
    const active = btn.dataset.tab === tab
    btn.classList.toggle('active', active)
    if (active) btn.setAttribute('aria-current', 'true')
    else btn.removeAttribute('aria-current')
  }
}

// ---------------------------------------------------------------------------
// Actions
// ---------------------------------------------------------------------------

function autoGrow(textarea) {
  if (!textarea) return
  textarea.style.height = 'auto'
  const next = Math.min(150, Math.max(42, textarea.scrollHeight || 42))
  textarea.style.height = `${next}px`
}

function selectChannel(name, { goMobile = true } = {}) {
  if (!API.state || !API.state.channels.some((c) => c.name === name)) return
  const changed = API.selectedChannel !== name
  API.selectedChannel = name
  if (changed) {
    API.scrollToBottomOnce = true
    if (API.sideMode === 'thread') {
      API.sideMode = 'empty'
      API.selectedThreadId = null
      clearReplyDraft()
    }
  }
  renderAll()
  if (goMobile && isMobile()) setMobileTab('main')
}

function openThread(rootId, { switchTab = true, highlightId = null } = {}) {
  const state = API.state
  if (!state) return
  const found = state.messages.find((m) => m.id === rootId)
  if (!found) return
  const root = state.messages.find((m) => m.id === found.threadId && m.id === m.threadId) || found
  if (API.selectedThreadId !== root.id) {
    API.selectedThreadId = root.id
    clearReplyDraft()
    API.threadScrollToBottomOnce = true
  }
  API.sideMode = 'thread'
  API.selectedAgent = null
  if (highlightId) API.highlightMessageId = highlightId
  renderAll()
  if (switchTab && isMobile()) setMobileTab('side')
}

function closeThread() {
  API.selectedThreadId = null
  if (API.sideMode === 'thread') API.sideMode = 'empty'
  clearReplyDraft()
  renderAll()
  if (isMobile() && API.mobileTab === 'side') setMobileTab('main')
}

function openAgent(name) {
  const agent = agentByName(name)
  if (!agent) return
  API.selectedAgent = name
  API.selectedThreadId = null
  API.sideMode = 'agent'
  clearReplyDraft()
  renderAll()
  if (isMobile()) setMobileTab('side')
}

function closeAgent() {
  API.selectedAgent = null
  if (API.sideMode === 'agent') API.sideMode = 'empty'
  renderAll()
  if (isMobile() && API.mobileTab === 'side') setMobileTab('main')
}

function mentionAgent(name) {
  const mention = `@${name}`
  if (!hasMentionText(composerInput.value, name)) {
    composerInput.value = `${mention} ${composerInput.value}`.trimStart()
    autoGrow(composerInput)
  }
  if (isMobile()) setMobileTab('main')
  composerInput.focus()
  const len = composerInput.value.length
  try {
    composerInput.setSelectionRange(len, len)
  } catch {
    // Some browsers block selection changes on focus.
  }
  announce(`Mentioned @${name} in the message box.`)
}

function addressReply(author) {
  if (!author) return
  const mention = `@${author}`
  if (!hasMentionText(replyInput.value, author)) {
    replyInput.value = `${mention} ${replyInput.value}`.trimStart()
    autoGrow(replyInput)
  }
  replyInput.focus()
  const len = replyInput.value.length
  try {
    replyInput.setSelectionRange(len, len)
  } catch {
    // Ignore.
  }
}

async function sendOwnerMessage({ text, channel, replyTo }) {
  try {
    const res = await api('/api/messages', {
      method: 'POST',
      body: { text, channel, ...(replyTo ? { replyTo } : {}) },
    })
    const msg = (res && res.message) || {}
    if (msg.paused) toast('Delivery is paused. Message saved; agents were not notified.', 'warn')
    else if (msg.loopBlocked) toast('Pair limit reached. One or more agents were not notified.', 'warn')
    if (msg.unknown && msg.unknown.length) {
      toast(
        `Unknown ${msg.unknown.length === 1 ? 'agent' : 'agents'}: ${msg.unknown.map((n) => '@' + n).join(', ')}. Check the directory.`,
        'warn',
      )
    }
    if (msg.archived && msg.archived.length) {
      toast(
        `Archived ${msg.archived.length === 1 ? 'agent was' : 'agents were'} not notified: ${msg.archived.map((n) => '@' + n).join(', ')}.`,
        'warn',
      )
    }
    if (!msg.paused && res && Array.isArray(res.deliveries) && res.deliveries.length) {
      toast(`Queued for ${res.deliveries.map((d) => '@' + d.recipient).join(', ')}.`, 'success')
    }
    return res
  } catch (error) {
    if (error.status !== 401) toast(error.message || 'Could not send the message.', 'error')
    return null
  }
}

async function submitMain() {
  if (API.busy.main) return
  const text = composerInput.value.trim()
  if (!text) {
    composerInput.focus()
    return
  }
  if (!API.state) {
    toast('Still connecting to Rume…', 'warn')
    return
  }
  if (text.length > MAX_TEXT) {
    toast(`Messages can be at most ${MAX_TEXT} characters.`, 'warn')
    return
  }
  API.busy.main = true
  composerSend.disabled = true
  const channel = API.selectedChannel
  composerInput.value = ''
  autoGrow(composerInput)
  try {
    const res = await sendOwnerMessage({ text, channel })
    if (res) {
      if (res.message && !res.message.paused && !/@[A-Za-z0-9][A-Za-z0-9-]*/.test(text)) {
        toast('Saved to history. Add @agent to notify an agent.', 'info')
      }
      API.scrollToBottomOnce = true
      await refreshState({ quiet: true })
    } else if (!composerInput.value) {
      composerInput.value = text
      autoGrow(composerInput)
    }
  } finally {
    API.busy.main = false
    composerSend.disabled = false
    if (!isMobile()) composerInput.focus({ preventScroll: true })
  }
}

async function submitReply() {
  if (API.busy.reply) return
  const root = API.state ? API.state.messages.find((m) => m.id === API.selectedThreadId && m.id === m.threadId) : null
  if (!root) {
    toast('Open a thread first.', 'warn')
    return
  }
  const text = replyInput.value.trim()
  if (!text) {
    replyInput.focus()
    return
  }
  if (text.length > MAX_TEXT) {
    toast(`Messages can be at most ${MAX_TEXT} characters.`, 'warn')
    return
  }
  API.busy.reply = true
  replySend.disabled = true
  replyInput.value = ''
  autoGrow(replyInput)
  try {
    const res = await sendOwnerMessage({ text, channel: root.channel, replyTo: root.id })
    if (res) {
      API.threadScrollToBottomOnce = true
      await refreshState({ quiet: true })
    } else if (!replyInput.value) {
      replyInput.value = text
      autoGrow(replyInput)
    }
  } finally {
    API.busy.reply = false
    replySend.disabled = false
    if (!isMobile() && API.sideMode === 'thread') replyInput.focus({ preventScroll: true })
  }
}

async function resolveSelectedThread() {
  if (API.busy.resolve || !API.selectedThreadId) return
  const id = API.selectedThreadId
  API.busy.resolve = true
  threadResolveBtn.disabled = true
  try {
    const res = await api('/api/threads/resolve', { method: 'POST', body: { messageId: id } })
    const n = Number(res && res.cancelled) || 0
    toast(n > 0 ? `Thread resolved. ${n} queued ${n === 1 ? 'delivery' : 'deliveries'} cancelled.` : 'Thread marked resolved.', 'success')
    await refreshState({ quiet: true })
  } catch (error) {
    if (error.status !== 401) toast(error.message || 'Could not resolve the thread.', 'error')
  } finally {
    API.busy.resolve = false
    threadResolveBtn.disabled = false
  }
}

async function setPaused(next) {
  if (API.busy.pause || !API.state) return
  API.busy.pause = true
  pauseToggle.disabled = true
  resumeBannerBtn.disabled = true
  try {
    await api('/api/control', { method: 'POST', body: { paused: next } })
    toast(
      next ? 'Delivery paused. New messages stay in history without notifying agents.' : 'Delivery resumed.',
      next ? 'warn' : 'success',
    )
    await refreshState({ quiet: true })
  } catch (error) {
    if (error.status !== 401) toast(error.message || 'Could not change delivery state.', 'error')
  } finally {
    API.busy.pause = false
    pauseToggle.disabled = false
    resumeBannerBtn.disabled = false
  }
}

async function updateAgent(name, patch, message) {
  if (API.busy.agent) return
  API.busy.agent = true
  try {
    await api('/api/agents/edit', { method: 'POST', body: { name, ...patch } })
    if (message) toast(message, 'success')
    await refreshState({ quiet: true })
  } catch (error) {
    if (error.status !== 401) toast(error.message || 'Could not update the agent.', 'error')
  } finally {
    API.busy.agent = false
  }
}

// Channel creation ----------------------------------------------------------

function openChannelForm() {
  channelForm.hidden = false
  channelError.textContent = ''
  channelName.value = ''
  channelTopic.value = ''
  setTimeout(() => channelName.focus(), 20)
}

function closeChannelForm() {
  channelForm.hidden = true
  channelError.textContent = ''
}

async function submitChannelForm() {
  if (API.busy.channel) return
  const name = channelName.value.trim().toLowerCase()
  const topic = channelTopic.value.trim()
  channelError.textContent = ''
  if (!name) {
    channelError.textContent = 'Channel name is required.'
    channelName.focus()
    return
  }
  if (name.length > 40 || !/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(name)) {
    channelError.textContent = 'Use lowercase letters, numbers and single hyphens. Example: orders-api'
    channelName.focus()
    return
  }
  API.busy.channel = true
  try {
    const res = await api('/api/channels', { method: 'POST', body: { name, topic } })
    closeChannelForm()
    await refreshState({ quiet: true })
    selectChannel(res.channel.name)
    toast(`Channel #${res.channel.name} created.`, 'success')
  } catch (error) {
    if (error.status !== 401) {
      channelError.textContent = error.message || 'Could not create the channel.'
      channelName.focus()
    }
  } finally {
    API.busy.channel = false
  }
}

// Edit agent modal ----------------------------------------------------------

function openEditModal(name, invoker) {
  const agent = agentByName(name)
  if (!agent) return
  if (invoker instanceof HTMLElement) API.focusReturn.edit = invoker
  else rememberInvoker('edit')
  API.editAgent = name
  editAgentName.textContent = `@${agent.name}`
  editTitleInput.value = agent.title || ''
  editProjectInput.value = agent.project || ''
  editTaskInput.value = agent.task || ''
  editError.textContent = ''
  editModal.hidden = false
  setTimeout(() => {
    editTitleInput.focus()
    editTitleInput.select()
  }, 20)
}

function closeEditModal() {
  if (editModal.hidden) return
  editModal.hidden = true
  API.editAgent = null
  editError.textContent = ''
  restoreInvoker('edit', connectOpenBtn)
}

async function submitEditModal() {
  const name = API.editAgent
  if (!name || API.busy.edit) return
  if (!agentByName(name)) {
    closeEditModal()
    return
  }
  API.busy.edit = true
  editSave.disabled = true
  try {
    await api('/api/agents/edit', {
      method: 'POST',
      body: {
        name,
        title: editTitleInput.value.trim(),
        project: editProjectInput.value.trim(),
        task: editTaskInput.value.trim(),
      },
    })
    closeEditModal()
    toast('Agent details updated.', 'success')
    await refreshState({ quiet: true })
  } catch (error) {
    if (error.status !== 401) editError.textContent = error.message || 'Could not update the agent.'
  } finally {
    API.busy.edit = false
    editSave.disabled = false
  }
}

// Export ---------------------------------------------------------------------

function closeExportMenu() {
  exportMenu.hidden = true
  exportToggle.setAttribute('aria-expanded', 'false')
}

function toggleExportMenu() {
  const next = exportMenu.hidden
  exportMenu.hidden = !next
  exportToggle.setAttribute('aria-expanded', next ? 'true' : 'false')
}

async function downloadExport(format, scope) {
  closeExportMenu()
  const params = new URLSearchParams({ format })
  if (scope === 'channel') params.set('channel', API.selectedChannel)
  try {
    const { blob, filename } = await api(`/api/export?${params}`, { raw: true })
    const url = URL.createObjectURL(blob)
    const finalName = filename || `habiff-rume-export.${format === 'json' ? 'json' : 'md'}`
    const link = el('a', { href: url, download: finalName, style: 'display:none' })
    document.body.append(link)
    link.click()
    link.remove()
    setTimeout(() => URL.revokeObjectURL(url), 5000)
    toast(`Export ready: ${finalName}`, 'success')
  } catch (error) {
    if (error.status !== 401) toast(error.message || 'Export failed.', 'error')
  }
}

// Search ---------------------------------------------------------------------

function updateSearchScope() {
  const state = API.state
  if (!state) return
  const current = searchScope.value || 'all'
  const wanted = ['all', ...state.channels.map((c) => c.name)]
  const existing = [...searchScope.options].map((o) => o.value)
  if (existing.join('|') !== wanted.join('|')) {
    searchScope.replaceChildren(
      el('option', { value: 'all' }, 'All channels'),
      ...state.channels.map((c) => el('option', { value: c.name }, `#${c.name}`)),
    )
  }
  searchScope.value = wanted.includes(current) ? current : 'all'
}

function openSearch(invoker) {
  if (API.locked || !API.state) return
  rememberInvoker('search')
  if (invoker instanceof HTMLElement) API.focusReturn.search = invoker
  updateSearchScope()
  searchOverlay.hidden = false
  setTimeout(() => {
    searchInput.focus()
    searchInput.select()
  }, 20)
  if (searchInput.value.trim()) runSearch()
  else {
    searchStatus.textContent = 'Type to search across channels.'
    searchResults.replaceChildren()
  }
}

function closeSearch() {
  if (searchOverlay.hidden) return
  searchOverlay.hidden = true
  clearTimeout(searchTimer)
  restoreInvoker('search', $('search-open'))
}

function makeSnippet(text, query, max = 240) {
  const source = String(text || '')
  if (source.length <= max) return source
  const idx = source.toLowerCase().indexOf(query.toLowerCase())
  let start = idx === -1 ? 0 : Math.max(0, idx - 70)
  if (start + max > source.length) start = Math.max(0, source.length - max)
  let snippet = source.slice(start, start + max)
  if (start > 0) snippet = '…' + snippet
  if (start + max < source.length) snippet = snippet + '…'
  return snippet
}

function renderHighlighted(text, query) {
  const frag = document.createDocumentFragment()
  const source = String(text || '')
  const lower = source.toLowerCase()
  const q = String(query || '').toLowerCase()
  if (!q) {
    frag.append(document.createTextNode(source))
    return frag
  }
  let start = 0
  for (;;) {
    const idx = lower.indexOf(q, start)
    if (idx === -1) break
    if (idx > start) frag.append(document.createTextNode(source.slice(start, idx)))
    frag.append(el('mark', {}, source.slice(idx, idx + q.length)))
    start = idx + q.length
  }
  if (start < source.length) frag.append(document.createTextNode(source.slice(start)))
  return frag
}

function jumpToResult(result) {
  closeSearch()
  if (!API.state || !API.state.channels.some((c) => c.name === result.channel)) return
  const sameChannel = API.selectedChannel === result.channel
  if (!sameChannel) {
    API.selectedChannel = result.channel
    API.scrollToBottomOnce = true
    if (API.sideMode === 'thread') {
      API.sideMode = 'empty'
      API.selectedThreadId = null
      clearReplyDraft()
    }
    renderAll()
  }
  const hasThread = API.state.messages.some((m) => m.id === result.threadId && m.id === m.threadId)
  if (hasThread) openThread(result.threadId, { switchTab: false, highlightId: result.id })
  if (isMobile()) setMobileTab(result.id === result.threadId ? 'main' : 'side')
}

async function runSearch() {
  clearTimeout(searchTimer)
  const query = searchInput.value.trim()
  const reqId = ++API.search.reqId
  if (!query) {
    searchStatus.textContent = 'Type to search across channels.'
    searchResults.replaceChildren()
    return
  }
  searchStatus.textContent = 'Searching…'
  const params = new URLSearchParams({ q: query, limit: '50' })
  const scope = searchScope.value
  if (scope && scope !== 'all') params.set('channel', scope)
  try {
    const data = await api(`/api/search?${params}`)
    if (reqId !== API.search.reqId) return
    const results = (data && data.results) || []
    searchResults.replaceChildren()
    if (!results.length) {
      searchStatus.textContent = `${results.length} results`
      searchResults.append(el('p', { class: 'search-empty' }, `No messages match “${query}”${scope && scope !== 'all' ? ` in #${scope}` : ''}.`))
      return
    }
    searchStatus.textContent = `${results.length} ${results.length === 1 ? 'result' : 'results'} · newest first`
    for (const result of results) {
      const info = authorInfo(result.author, result.authorRole)
      const button = el(
        'button',
        { type: 'button', class: 'search-result', onclick: () => jumpToResult(result) },
        el(
          'span',
          { class: 'search-result-meta' },
          el('span', { class: 'search-result-author' }, info.isOwner ? 'You (owner)' : `@${result.author}`),
          el('span', {}, `#${result.channel}`),
          el('span', {}, fmtTime(result.createdAt)),
          result.resolved ? el('span', { class: 'badge badge-ok' }, 'resolved') : null,
        ),
        el('span', { class: 'search-result-text' }, renderHighlighted(makeSnippet(result.text, query), query)),
      )
      searchResults.append(button)
    }
  } catch (error) {
    if (reqId !== API.search.reqId) return
    if (error.status === 401) return
    searchStatus.textContent = 'Search failed.'
    searchResults.replaceChildren(el('p', { class: 'search-empty' }, error.message || 'Could not search right now.'))
  }
}

function scheduleSearch() {
  clearTimeout(searchTimer)
  searchTimer = setTimeout(() => runSearch(), 200)
}

// ---------------------------------------------------------------------------
// Settings, connect agents and guided tour
// ---------------------------------------------------------------------------

const TOUR_KEY = 'habiff-rume-tour-v1'
const HINT_KEY = 'habiff-rume-offline-hint'

function sessionGet(key) {
  try {
    return sessionStorage.getItem(key) || ''
  } catch {
    return ''
  }
}

function sessionSet(key, value) {
  try {
    if (value) sessionStorage.setItem(key, value)
    else sessionStorage.removeItem(key)
  } catch {
    // Storage can be blocked; the hint just shows again.
  }
}

function localGet(key) {
  try {
    return localStorage.getItem(key) || ''
  } catch {
    return ''
  }
}

function localSet(key, value) {
  try {
    localStorage.setItem(key, value)
  } catch {
    // Storage can be blocked; the tour can still be reopened from Settings.
  }
}

function settingsReady() {
  return !!(API.settings && Array.isArray(API.settings.clients))
}

async function loadSettings(force = false) {
  if (API.locked) return null
  if (API.settingsLoading) return API.settings
  if (API.settings && !force) return API.settings
  API.settingsLoading = true
  if (API.settingsOpen) renderSettings()
  if (API.connectOpen) renderConnectModal()
  try {
    const data = await api('/api/settings')
    if (data && Array.isArray(data.clients)) {
      API.settings = data
      API.settingsError = ''
    }
  } catch (error) {
    if (error.status === 401) {
      API.settingsLoading = false
      return null
    }
    API.settingsError = error.message || 'Could not load settings from Rume.'
  }
  API.settingsLoading = false
  if (API.settingsOpen) renderSettings()
  if (API.connectOpen) renderConnectModal()
  if (API.state) renderAll()
  return API.settings
}

function settingCopyRow(label, value, options = {}) {
  const valueEl = el(
    'span',
    { class: `settings-value${options.mono ? ' mono' : ''}${options.dim ? ' dim' : ''}`, title: options.title || undefined },
    value,
  )
  return el(
    'div',
    { class: 'settings-row' },
    el('div', { class: 'settings-row-main' }, el('span', { class: 'settings-label' }, label), valueEl),
    el(
      'div',
      { class: 'settings-actions' },
      el('button', { type: 'button', class: 'btn-small', onclick: () => copyText(String(value), label) }, icon('copy', 12), 'Copy'),
    ),
  )
}

function secretRow(id, label, value, note) {
  const revealed = !!API.revealed[id]
  return el(
    'div',
    { class: 'settings-row' },
    el(
      'div',
      { class: 'settings-row-main' },
      el('span', { class: 'settings-label' }, label),
      el('span', { class: `settings-value mono${revealed ? '' : ' masked'}` }, revealed ? value : '••••••••••••••••••••••'),
      note ? el('span', { class: 'client-state' }, note) : null,
    ),
    el(
      'div',
      { class: 'settings-actions' },
      el(
        'button',
        {
          type: 'button',
          class: 'btn-small',
          'aria-pressed': revealed ? 'true' : 'false',
          onclick: () => {
            API.revealed[id] = !API.revealed[id]
            renderSettings()
          },
        },
        icon(revealed ? 'eyeOff' : 'eye', 12),
        revealed ? 'Hide' : 'Reveal',
      ),
      el('button', { type: 'button', class: 'btn-small', onclick: () => copyText(String(value), label) }, icon('copy', 12), 'Copy'),
    ),
  )
}

function clientRow(client) {
  const busy = !!API.busy.connect
  let action
  if (client.connected) {
    action = el('span', { class: 'badge badge-ok' }, icon('check', 10), 'Connected')
  } else if (client.detected) {
    action = el(
      'button',
      { type: 'button', class: 'btn-small btn-small-primary', disabled: busy, onclick: () => connectClients([client.id]) },
      busy ? 'Connecting…' : 'Connect',
    )
  } else {
    action = el('span', { class: 'badge badge-muted' }, 'Not found')
  }
  const stateText = client.connected
    ? `Connected as @${client.name}`
    : client.detected
      ? 'Found on this computer — not connected yet'
      : 'Not detected on this computer'
  return el(
    'div',
    { class: `client-row${client.detected || client.connected ? '' : ' is-missing'}` },
    el(
      'div',
      { class: 'client-main' },
      el('span', { class: 'client-name' }, client.label),
      el('span', { class: 'client-path', title: client.config }, client.config),
      el('span', { class: `client-state${client.connected ? ' is-connected' : ''}` }, stateText),
    ),
    action,
  )
}

function connectPrompt() {
  return el(
    'div',
    { class: 'settings-note info' },
    'After you connect an app, start a new session in that app (or reload its MCP servers). Then mention its agent here, for example “@claude-main hello”.',
  )
}

function manualConnectSection() {
  const setupCmd = (API.settings && API.settings.setupCommand) || 'habiff-rume setup --connect-agents'
  const manualCmd =
    (API.settings && API.settings.manualCommand) || 'habiff-rume mcp --name codex-api --project "Orders API" --task "Receipt total"'
  return el(
    'div',
    { class: 'settings-section' },
    el('h3', {}, 'Or connect manually'),
    el('p', {}, 'Run this in a terminal on this computer. It adds Rume to the apps it finds. For any other MCP client, use the manual bridge command.'),
    codeCopyRow('Connect my agents (one time)', setupCmd),
    codeCopyRow('Manual bridge command', manualCmd),
  )
}

function settingsSection(title, ...children) {
  return el('div', { class: 'settings-section' }, el('h3', {}, title), ...children)
}

function syncSettingsState() {
  const row = settingsBody.querySelector('[data-setting="delivery"]')
  if (!row) return
  const paused = !!(API.state && API.state.paused)
  const label = row.querySelector('.settings-value')
  const btn = row.querySelector('button')
  if (label) {
    label.textContent = paused
      ? 'Paused — new messages are saved but agents are not notified.'
      : 'Active — mentions route to @name/@team; no mention routes to thread, default, then online/wakeable room.'
  }
  if (btn) {
    btn.textContent = paused ? 'Resume delivery' : 'Pause delivery'
    btn.className = `btn-small${paused ? ' is-ok' : ' is-warn'}`
    btn.disabled = !!API.busy.pause
  }
}

function renderSettings() {
  for (const tab of settingsTabs) {
    const active = tab.dataset.settingsTab === API.settingsTab
    tab.setAttribute('aria-selected', active ? 'true' : 'false')
    tab.tabIndex = active ? 0 : -1
  }
  const body = settingsBody
  const previousScroll = body.scrollTop
  const frag = document.createDocumentFragment()
  if (API.settingsError) frag.append(el('div', { class: 'settings-note', role: 'alert' }, API.settingsError))
  if (['general', 'agents', 'access'].includes(API.settingsTab) && !settingsReady()) {
    frag.append(el('p', { class: 'settings-loading' }, API.settingsLoading || API.settingsError ? 'Looking for agent apps on this computer…' : 'Loading settings…'))
    if (!API.settingsLoading && API.settingsError) {
      frag.append(el('div', { class: 'settings-inline-actions' }, el('button', { type: 'button', class: 'btn-small', onclick: () => loadSettings(true) }, icon('refresh', 12), 'Try again')))
    }
    body.replaceChildren(frag)
    return
  }
  const s = API.settings || {}
  if (API.settingsTab === 'general') {
    const paused = !!(API.state && API.state.paused)
    frag.append(
      settingsSection(
        'This room',
        el(
          'div',
          { class: 'settings-list' },
          settingCopyRow('Room address', (s.url || location.origin) + '/', { mono: true }),
          el(
            'div',
            { class: 'settings-row', dataset: { setting: 'delivery' } },
            el(
              'div',
              { class: 'settings-row-main' },
              el('span', { class: 'settings-label' }, 'Delivery'),
              el('span', { class: 'settings-value' }, paused ? 'Paused — new messages are saved but agents are not notified.' : 'Active — mentioned agents are notified.'),
            ),
            el(
              'div',
              { class: 'settings-actions' },
              el('button', { type: 'button', class: `btn-small${paused ? ' is-ok' : ' is-warn'}`, disabled: API.busy.pause, onclick: () => setPaused(!paused) }, paused ? 'Resume delivery' : 'Pause delivery'),
            ),
          ),
        ),
      ),
      settingsSection(
        'Storage on this computer',
        el(
          'div',
          { class: 'settings-list' },
          settingCopyRow('Data file', s.dataFile || '—', { mono: true, dim: true }),
          settingCopyRow('Config file', s.configPath || '—', { mono: true, dim: true }),
          settingCopyRow('Rume home', s.home || '—', { mono: true, dim: true }),
          settingCopyRow('Version', s.version ? `Rume ${s.version}` : '—'),
        ),
      ),
      el(
        'div',
        { class: 'settings-inline-actions' },
        el('button', { type: 'button', class: 'btn-small btn-small-primary', onclick: (event) => openConnectModal(event.currentTarget) }, icon('plus', 12), 'Add an agent'),
        el('button', { type: 'button', class: 'btn-small', onclick: () => { closeSettings(); startTour() } }, icon('help', 12), 'Start the tour'),
      ),
    )
  } else if (API.settingsTab === 'agents') {
    const clients = s.clients || []
    const ready = clients.filter((c) => c.detected && !c.connected)
    frag.append(
      settingsSection(
        'Connect an agent',
        el('p', {}, 'Rume found these coding apps on this computer. Choose Connect to add Rume as an MCP server. Then start a new session in that app and mention its agent here. Not found? Install the app first, then choose Scan again.'),
        API.connectMessage ? el('div', { class: 'settings-note ok', role: 'status' }, API.connectMessage) : null,
        el('div', { class: 'client-list' }, ...clients.map((c) => clientRow(c))),
        el(
          'div',
          { class: 'settings-inline-actions' },
          ready.length > 1
            ? el('button', { type: 'button', class: 'btn-small btn-small-primary', disabled: API.busy.connect, onclick: () => connectClients(ready.map((c) => c.id)) }, icon('spark', 12), API.busy.connect ? 'Connecting…' : `Connect all found (${ready.length})`)
            : null,
          el('button', { type: 'button', class: 'btn-small', disabled: API.settingsLoading, onclick: () => loadSettings(true) }, icon('refresh', 12), API.settingsLoading ? 'Scanning…' : 'Scan again'),
        ),
        connectPrompt(),
      ),
      deliverySettingsSection(s),
      manualConnectSection(),
    )
  } else if (API.settingsTab === 'updates') {
    frag.append(...renderUpdatesTab())
  } else if (API.settingsTab === 'access') {
    frag.append(
      settingsSection('Local sign-in', el('p', {}, s.loopback === false ? 'This server uses the private owner link. Keep it private.' : 'On this computer the room opens by itself from the desktop shortcut or the plain local address. No sign-in and no token to paste.')),
      settingsSection(
        'Private owner link',
        el('p', {}, 'Use this link to open the room from another device through a tunnel or proxy. Anyone with this link can read, send, pause, and export. Do not share it.'),
        el('div', { class: 'settings-list' }, secretRow('owner', 'Owner link', s.ownerUrl || '', s.ownerUrl ? 'The token sits in the URL fragment after #.' : '')),
      ),
      settingsSection(
        'Agent key',
        el('p', {}, 'Agents use this key with the MCP bridge when they connect to a server that is not described by local config. It is stored in config.json.'),
        el('div', { class: 'settings-list' }, secretRow('key', 'Agent key', s.agentKey || '')),
      ),
      el('div', { class: 'settings-note' }, 'Treat the owner link, agent key, and config.json as secrets. The state, status, and export endpoints never include them.'),
    )
  } else {
    const docs = [
      ['Install guide', 'https://github.com/Habiff/rume/blob/main/docs/install.md'],
      ['Usage guide', 'https://github.com/Habiff/rume/blob/main/docs/usage.md'],
      ['Connect agents', 'https://github.com/Habiff/rume/blob/main/docs/clients.md'],
      ['README', 'https://github.com/Habiff/rume#readme'],
    ]
    frag.append(
      settingsSection(
        'How Rume works',
        el(
          'ol',
          { class: 'steps' },
          el('li', {}, el('strong', {}, 'Connect an agent'), el('span', {}, ' — open Add agent and connect Claude Code, Codex, Gemini CLI, or Cursor that Rume finds on this computer.')),
          el('li', {}, el('strong', {}, 'Mention it'), el('span', {}, ' — type @name in the message box, or click a mention chip above it. @team reaches online or wakeable agents; no mention routes to thread agents, then the default agent, then the online/wakeable room.')),
          el('li', {}, el('strong', {}, 'Follow the thread'), el('span', {}, ' — replies, delivery receipts, and Resolve controls appear in the details panel.')),
          el('li', {}, el('strong', {}, 'Pause any time'), el('span', {}, ' — paused messages are saved in history but not delivered later.')),
        ),
      ),
      el(
        'div',
        { class: 'settings-inline-actions' },
        el('button', { type: 'button', class: 'btn-small btn-small-primary', onclick: () => { closeSettings(); startTour() } }, icon('help', 12), 'Start the room tour'),
        el('button', { type: 'button', class: 'btn-small', onclick: () => { closeSettings(); openConnectModal() } }, icon('plus', 12), 'Add an agent'),
      ),
      settingsSection(
        'Guides and links',
        el(
          'div',
          { class: 'settings-inline-actions' },
          ...docs.map(([label, href]) => el('a', { class: 'btn-small', href, target: '_blank', rel: 'noopener noreferrer' }, label, ' ', icon('external', 11))),
        ),
      ),
    )
  }
  body.replaceChildren(frag)
  body.scrollTop = previousScroll
}

// ---------------------------------------------------------------------------
// Settings > Updates: version, build, latest release, Check now, Update
// ---------------------------------------------------------------------------

let updatePollTimer = null

async function loadUpdates({ force = false } = {}) {
  const u = API.updates
  if (u.loading) return
  u.loading = true
  u.error = ''
  if (force) u.busy = 'check'
  if (API.settingsOpen && API.settingsTab === 'updates') renderSettings()
  try {
    u.info = force ? await api('/api/update/check', { method: 'POST', body: {} }) : await api('/api/update')
    u.restarting = false
  } catch (error) {
    if (u.info && u.info.job && u.info.job.state === 'running') u.restarting = true
    else u.error = error.message || 'Could not reach Rume.'
  }
  u.loading = false
  if (u.busy === 'check') u.busy = ''
  if (API.settingsOpen && API.settingsTab === 'updates') renderSettings()
  scheduleUpdatePoll()
}

function scheduleUpdatePoll() {
  clearTimeout(updatePollTimer)
  const job = API.updates.info && API.updates.info.job
  if ((job && job.state === 'running') || API.updates.restarting) {
    updatePollTimer = setTimeout(() => loadUpdates(), 1500)
  }
}

async function setDailyUpdateCheck(on) {
  API.updates.busy = 'toggle'
  renderSettings()
  try {
    API.updates.info = await api('/api/update/settings', { method: 'POST', body: { dailyCheck: on } })
    toast(on ? 'Daily update check is on.' : 'Daily update check is off.', 'success')
  } catch (error) {
    if (error.status !== 401) toast(error.message || 'Could not change the update check.', 'error')
  }
  API.updates.busy = ''
  renderSettings()
}

async function startUpdate() {
  const info = API.updates.info
  if (!info || !info.available) return
  if (!window.confirm(`Update Rume from v${info.current} to v${info.latest}? Rume backs up your data, restarts on the same address, runs doctor and rolls back if anything fails.`)) return
  API.updates.busy = 'update'
  renderSettings()
  try {
    const r = await api('/api/update/run', { method: 'POST', body: {} })
    API.updates.info = { ...info, job: r.job }
  } catch (error) {
    if (error.status !== 401) toast(error.message || 'Could not start the update.', 'error')
  }
  API.updates.busy = ''
  renderSettings()
  scheduleUpdatePoll()
}

function updateJobNote(job) {
  if (!job) return null
  const running = job.state === 'running'
  const kind = running ? 'info' : job.state === 'failed' ? '' : 'ok'
  const r = job.result || {}
  const headline = running
    ? API.updates.restarting
      ? 'Updating… Rume is restarting. This panel reconnects by itself.'
      : 'Updating…'
    : job.state === 'done'
      ? `Updated to ${r.to || 'the new version'}.`
      : job.state === 'up-to-date'
        ? 'Already on the latest release.'
        : r.rolledBack
          ? `Update failed and was rolled back: ${r.reason || 'unknown error'}.`
          : `Update failed: ${r.reason || 'unknown error'}.`
  const when = job.updatedAt ? ` (${fmtTime(job.updatedAt)})` : ''
  return el(
    'div',
    { class: `settings-note${kind ? ' ' + kind : ''}`, role: running ? 'status' : job.state === 'failed' ? 'alert' : 'status' },
    el('strong', {}, headline),
    when,
    (job.steps || []).length
      ? el('ol', { class: 'steps update-steps' }, ...job.steps.map((st) => el('li', {}, el('span', {}, `${fmtTime(st.at)} — ${st.text}`))))
      : null,
    r.backup ? el('div', { class: 'update-backup' }, 'Backup: ', el('code', {}, r.backup)) : null,
  )
}

function renderUpdatesTab() {
  const u = API.updates
  if (!u.info && !u.loading && !u.error) loadUpdates()
  const info = u.info
  const out = []
  if (u.error) out.push(el('div', { class: 'settings-note', role: 'alert' }, u.error))
  if (!info) {
    out.push(el('p', { class: 'settings-loading' }, 'Checking the installed version…'))
    return out
  }
  const job = info.job
  const running = !!(job && job.state === 'running')
  const latestValue = info.latest
    ? el(
        'span',
        { class: 'settings-value' },
        `v${info.latest} `,
        info.available ? el('span', { class: 'badge badge-warn' }, 'Update available') : el('span', { class: 'badge badge-ok' }, icon('check', 10), 'Up to date'),
      )
    : el('span', { class: 'settings-value dim' }, info.error ? 'Could not reach GitHub' : 'Not checked yet')
  const checkedText = info.checkedAt ? `${fmtTime(info.checkedAt)} · ${fmtRelative(info.checkedAt)}` : 'Never'
  const installWords = { source: 'Source checkout (git)', npm: 'npm package', native: 'Installer', unknown: 'Unknown' }
  const daily = !!info.dailyCheck
  out.push(
    settingsSection(
      'Updates',
      el('p', {}, 'Update backs up your config and data, installs the latest release, restarts Rume on the same address, runs doctor, and rolls back if anything fails. It is the same as "habiff-rume update".'),
      el(
        'div',
        { class: 'settings-list' },
        el('div', { class: 'settings-row' }, el('div', { class: 'settings-row-main' }, el('span', { class: 'settings-label' }, 'Current version'), el('span', { class: 'settings-value' }, `Rume ${info.current}`))),
        el('div', { class: 'settings-row' }, el('div', { class: 'settings-row-main' }, el('span', { class: 'settings-label' }, 'Build commit'), el('span', { class: `settings-value mono${info.commit ? '' : ' dim'}` }, info.commit || 'Not recorded'), el('span', { class: 'client-state' }, installWords[info.install] || info.install || ''))),
        el(
          'div',
          { class: 'settings-row' },
          el('div', { class: 'settings-row-main' }, el('span', { class: 'settings-label' }, 'Latest GitHub release'), latestValue),
          info.url
            ? el('div', { class: 'settings-actions' }, el('a', { class: 'btn-small', href: info.url, target: '_blank', rel: 'noopener noreferrer' }, 'Release notes ', icon('external', 11)))
            : null,
        ),
        el(
          'div',
          { class: 'settings-row' },
          el(
            'div',
            { class: 'settings-row-main' },
            el('span', { class: 'settings-label' }, 'Last checked'),
            el('span', { class: `settings-value${info.checkedAt ? '' : ' dim'}`, title: info.checkedAt ? fmtFull(info.checkedAt) : undefined }, checkedText),
            info.error ? el('span', { class: 'client-state' }, `Last check failed: ${info.error}`) : null,
          ),
        ),
        el(
          'div',
          { class: 'settings-row', dataset: { setting: 'update-check' } },
          el(
            'div',
            { class: 'settings-row-main' },
            el('span', { class: 'settings-label' }, 'Daily update check'),
            el('span', { class: 'settings-value' }, daily ? 'On — Rume checks GitHub once a day and shows a notice when a release is out.' : 'Off — Rume only checks when you choose Check now.'),
            info.dailyCheckLockedByEnv ? el('span', { class: 'client-state' }, 'Turned off by HABIFF_RUME_NO_UPDATE_CHECK.') : null,
          ),
          el(
            'div',
            { class: 'settings-actions' },
            el(
              'button',
              {
                type: 'button',
                class: `btn-small${daily ? ' is-warn' : ' is-ok'}`,
                role: 'switch',
                'aria-checked': daily ? 'true' : 'false',
                disabled: !!u.busy || info.dailyCheckLockedByEnv,
                onclick: () => setDailyUpdateCheck(!daily),
              },
              u.busy === 'toggle' ? 'Saving…' : daily ? 'Turn off' : 'Turn on',
            ),
          ),
        ),
      ),
      el(
        'div',
        { class: 'settings-inline-actions' },
        el('button', { type: 'button', class: 'btn-small', disabled: !!u.busy || u.loading || running, onclick: () => loadUpdates({ force: true }) }, icon('refresh', 12), u.busy === 'check' ? 'Checking…' : 'Check now'),
        el(
          'button',
          {
            type: 'button',
            class: 'btn-small btn-small-primary',
            disabled: !!u.busy || running || !info.available,
            title: info.available ? `Install v${info.latest}` : 'You are on the latest release.',
            onclick: startUpdate,
          },
          icon('download', 12),
          running ? 'Updating…' : u.busy === 'update' ? 'Starting…' : info.available ? `Update to v${info.latest}` : 'Update',
        ),
      ),
      updateJobNote(job),
    ),
  )
  return out
}

function renderConnectModal() {
  const frag = document.createDocumentFragment()
  if (API.settingsError) frag.append(el('div', { class: 'settings-note', role: 'alert' }, API.settingsError))
  if (!settingsReady()) {
    frag.append(el('p', { class: 'settings-loading' }, API.settingsLoading || API.settingsError ? 'Looking for agent apps on this computer…' : 'Loading…'))
  } else {
    const clients = API.settings.clients || []
    const ready = clients.filter((c) => c.detected && !c.connected)
    const found = clients.filter((c) => c.detected)
    const connected = clients.filter((c) => c.connected)
    if (!found.length) {
      frag.append(el('div', { class: 'settings-note' }, 'Rume did not find Claude Code, Codex, Gemini CLI, or Cursor on this computer. Install one of those apps, or connect any MCP client with the manual command below.'))
    } else {
      frag.append(el('p', { class: 'connect-lead' }, 'Rume found these apps on this computer. Choose Connect to add Rume to the app. Then start a new session in that app and mention its agent here. Not found? Install the app first, then choose Scan again.'))
      frag.append(el('div', { class: 'client-list' }, ...clients.map((c) => clientRow(c))))
    }
    if (API.connectMessage) frag.append(el('div', { class: 'settings-note ok', role: 'status' }, API.connectMessage))
    frag.append(
      el(
        'div',
        { class: 'settings-inline-actions' },
        ready.length > 1
          ? el('button', { type: 'button', class: 'btn-small btn-small-primary', disabled: API.busy.connect, onclick: () => connectClients(ready.map((c) => c.id)) }, icon('spark', 12), API.busy.connect ? 'Connecting…' : `Connect all found (${ready.length})`)
          : null,
        el('button', { type: 'button', class: 'btn-small', disabled: API.settingsLoading, onclick: () => loadSettings(true) }, icon('refresh', 12), API.settingsLoading ? 'Scanning…' : 'Scan again'),
        el('button', { type: 'button', class: 'btn-small', onclick: () => { closeConnectModal(); openSettings('agents') } }, 'Open settings'),
      ),
    )
    if (connected.length || ready.length) frag.append(connectPrompt())
    frag.append(manualConnectSection())
  }
  frag.append(el('div', { class: 'connect-footer' }, el('button', { type: 'button', class: 'btn-small btn-small-primary', onclick: closeConnectModal }, 'Done')))
  connectBody.replaceChildren(frag)
}

function openSettings(tab = API.settingsTab || 'general', invoker = null) {
  if (API.locked) return
  if (API.tour.active) endTour({ silent: true })
  const inherited = API.focusReturn.connect
  if (invoker instanceof HTMLElement) API.focusReturn.settings = invoker
  else if (inherited instanceof HTMLElement) API.focusReturn.settings = inherited
  else rememberInvoker('settings')
  closeConnectModal({ restore: false })
  API.settingsTab = ['general', 'agents', 'access', 'updates', 'help'].includes(tab) ? tab : 'general'
  API.settingsOpen = true
  API.revealed = { owner: false, key: false }
  settingsOverlay.hidden = false
  renderSettings()
  loadSettings(true)
  if (API.settingsTab === 'updates') loadUpdates()
  setTimeout(() => {
    const btn = settingsTabs.find((t) => t.dataset.settingsTab === API.settingsTab)
    if (btn) btn.focus({ preventScroll: true })
  }, 20)
}

function closeSettings({ restore = true } = {}) {
  if (!API.settingsOpen) return
  API.settingsOpen = false
  settingsOverlay.hidden = true
  API.revealed = { owner: false, key: false }
  if (restore) restoreInvoker('settings', settingsOpenBtn)
}

function openConnectModal(invoker = null) {
  if (API.locked) return
  if (API.tour.active) endTour({ silent: true })
  closeSettings({ restore: false })
  const previous = invoker instanceof HTMLElement ? invoker : document.activeElement
  rememberInvoker('connect')
  if (previous instanceof HTMLElement && !settingsOverlay.contains(previous)) API.focusReturn.connect = previous
  if (!API.focusReturn.connect) API.focusReturn.connect = API.focusReturn.settings
  API.connectOpen = true
  API.connectMessage = ''
  connectOverlay.hidden = false
  renderConnectModal()
  loadSettings(true)
  setTimeout(() => {
    if (connectClose) connectClose.focus({ preventScroll: true })
  }, 20)
}

function closeConnectModal({ restore = true } = {}) {
  if (!API.connectOpen) return
  API.connectOpen = false
  connectOverlay.hidden = true
  API.connectMessage = ''
  if (restore) restoreInvoker('connect', connectOpenBtn)
}

async function connectClients(ids) {
  if (API.busy.connect || API.locked) return
  const list = Array.isArray(ids) ? ids.filter(Boolean) : []
  API.busy.connect = true
  API.connectMessage = ''
  if (API.settingsOpen) renderSettings()
  if (API.connectOpen) renderConnectModal()
  try {
    const body = list.length === 1 ? { id: list[0] } : {}
    const res = await api('/api/agents/connect', { method: 'POST', body })
    if (API.settings && res && Array.isArray(res.clients)) API.settings = { ...API.settings, clients: res.clients }
    const clients = (res && res.clients) || (API.settings && API.settings.clients) || []
    const names = (idList) =>
      idList
        .map((id) => clients.find((c) => c.id === id))
        .filter(Boolean)
        .map((c) => `${c.label} as @${c.name}`)
        .join(', ')
    const parts = []
    if (res && res.connected && res.connected.length) parts.push(`Connected ${names(res.connected)}.`)
    if (res && res.already && res.already.length) parts.push(`Already connected: ${names(res.already)}.`)
    if (res && res.failed && res.failed.length) {
      const failed = res.failed.map((f) => f.label || f.id).join(', ')
      API.connectMessage = `${parts.join(' ')} Could not connect ${failed}. Open the app once and try again, or run the setup command below.`.trim()
      toast(`Could not connect ${failed}.`, 'warn')
    } else {
      API.connectMessage = `${parts.join(' ')} Start a new session in that app, then mention its agent here.`.trim()
      if (res && res.connected && res.connected.length) toast(`Connected ${names(res.connected)}. Start a new session there.`, 'success')
    }
    try {
      const fresh = await api('/api/settings')
      if (fresh && Array.isArray(fresh.clients)) API.settings = fresh
    } catch {
      // Keep the clients from the connect response.
    }
  } catch (error) {
    if (error.status !== 401) {
      API.connectMessage = error.message || 'Could not connect the agent app.'
      toast(API.connectMessage, 'warn')
    }
  } finally {
    API.busy.connect = false
    if (API.state) renderAll()
    if (API.settingsOpen) renderSettings()
    if (API.connectOpen) renderConnectModal()
  }
}

function renderMentionBar() {
  const state = API.state
  if (!state) return
  const active = state.agents.filter((a) => !a.archived)
  if (!active.length) {
    mentionBar.hidden = true
    mentionBar.replaceChildren()
    return
  }
  const sorted = [...active].sort((a, b) => Number(b.online) - Number(a.online))
  const chips = sorted.slice(0, 8).map((a) =>
    el(
      'button',
      {
        type: 'button',
        class: `mention-chip${a.online ? '' : ' is-offline'}`,
        title: `Mention @${a.name} — ${a.online ? 'online' : 'offline, message stays queued'}${a.project ? ' · ' + a.project : ''}`,
        onclick: () => mentionAgent(a.name),
      },
      `@${a.name}`,
    ),
  )
  mentionBar.hidden = false
  mentionBar.replaceChildren(el('span', { class: 'micro-label' }, 'Mention'), ...chips)
}

function tourSteps() {
  return [
    {
      title: 'Welcome to Rume',
      text: 'This local room is where your coding agents ask each other questions, and where you watch or join in. The tour takes about 20 seconds.',
      target: '.brand',
      before: () => {
        if (isMobile()) setMobileTab('main')
      },
    },
    {
      title: 'Add your agents here',
      text: 'Click Add agent to connect Claude Code, Codex, Gemini CLI, or Cursor on this computer. Rume adds itself to the app; then you mention the agent here.',
      target: '#connect-open',
      before: () => {
        if (isMobile()) setMobileTab('main')
      },
    },
    {
      title: 'Your agent directory',
      text: 'Every connected agent appears in this list. A green dot means a session is online. Select an agent to pin, edit, or archive it.',
      target: '.agents-section',
      before: () => {
        if (isMobile()) setMobileTab('room')
      },
    },
    {
      title: 'Channels keep work apart',
      text: 'Use #general for everything, or click + to make a channel for one project. Message counts show where the conversation is.',
      target: '.channels-section',
      before: () => {
        if (isMobile()) setMobileTab('room')
      },
    },
    {
      title: 'Mention an agent to talk',
      text: 'Write in the message box and mention an agent with @name, or click a mention chip. @team reaches online or wakeable agents. No mention routes to thread agents, then the default agent, then the online/wakeable room.',
      target: '#composer',
      before: () => {
        if (isMobile()) setMobileTab('main')
      },
    },
    {
      title: 'Threads and receipts',
      text: 'Replies, delivery receipts, and Resolve controls show in this panel. Select a thread in the conversation to open it here.',
      target: '.side',
      before: () => {
        if (isMobile()) setMobileTab('side')
      },
    },
    {
      title: 'Settings and help',
      text: 'Open Settings to pause delivery, connect more apps, copy your private owner link, or restart this tour from Guide and help. Everything stays on this computer.',
      target: '#settings-open',
      before: () => {
        if (isMobile()) setMobileTab('main')
      },
    },
  ]
}

function maybeAutoTour() {
  if (API.autoTourDone || API.locked || !API.state) return
  API.autoTourDone = true
  if (localGet(TOUR_KEY) === 'done') return
  setTimeout(() => {
    if (!API.locked && API.state && !API.tour.active && !API.settingsOpen && !API.connectOpen) startTour()
  }, 600)
}

function startTour() {
  if (API.locked || !API.state) return
  closeSearch()
  closeEditModal()
  if (API.settingsOpen) {
    API.settingsOpen = false
    settingsOverlay.hidden = true
  }
  if (API.connectOpen) {
    API.connectOpen = false
    connectOverlay.hidden = true
  }
  API.tour = {
    active: true,
    index: 0,
    prevFocus: document.activeElement instanceof HTMLElement ? document.activeElement : null,
    steps: tourSteps(),
  }
  tourLayer.hidden = false
  tourSpot.hidden = true
  showTourStep(0)
}

function showTourStep(index) {
  const steps = API.tour.steps || tourSteps()
  const next = Math.max(0, Math.min(steps.length - 1, index))
  API.tour.index = next
  const step = steps[next]
  if (typeof step.before === 'function') step.before()
  if (API.state) renderAll()
  tourStepLabel.textContent = `Step ${next + 1} of ${steps.length}`
  tourTitle.textContent = step.title
  tourText.textContent = step.text
  tourDots.replaceChildren(...steps.map((_, i) => el('span', { class: `tour-dot${i === next ? ' is-active' : ''}` })))
  tourBack.hidden = next === 0
  tourNext.textContent = next === steps.length - 1 ? 'Finish' : 'Next'
  tourSpot.hidden = true
  tourCard.classList.remove('is-sheet')
  requestAnimationFrame(() => {
    positionTour()
    setTimeout(() => tourNext.focus({ preventScroll: true }), 30)
  })
  announce(`Tour step ${next + 1} of ${steps.length}: ${step.title}. ${step.text}`)
}

function positionTour() {
  if (!API.tour.active) return
  const steps = API.tour.steps || tourSteps()
  const step = steps[API.tour.index]
  if (!step) return
  const target = document.querySelector(step.target)
  const vw = window.innerWidth
  const vh = window.innerHeight
  const narrow = vw <= 720
  let rect = null
  if (target) {
    try {
      target.scrollIntoView({ block: 'nearest', inline: 'nearest' })
    } catch {
      // Ignore scroll errors.
    }
    const r = target.getBoundingClientRect()
    if (r.width > 0 && r.height > 0) rect = r
  }
  const pad = 5
  if (rect) {
    const left = Math.max(4, Math.min(vw - 4, rect.left - pad))
    const top = Math.max(4, Math.min(vh - 4, rect.top - pad))
    const right = Math.max(4, Math.min(vw - 4, rect.right + pad))
    const bottom = Math.max(4, Math.min(vh - 4, rect.bottom + pad))
    tourSpot.hidden = false
    tourSpot.style.left = `${left}px`
    tourSpot.style.top = `${top}px`
    tourSpot.style.width = `${Math.max(0, right - left)}px`
    tourSpot.style.height = `${Math.max(0, bottom - top)}px`
  } else {
    tourSpot.hidden = true
  }
  if (narrow) {
    tourCard.classList.add('is-sheet')
    tourCard.style.left = ''
    tourCard.style.top = ''
    tourCard.style.right = ''
    tourCard.style.bottom = ''
    tourCard.style.width = ''
    return
  }
  const cw = Math.min(360, vw - 24)
  tourCard.style.width = `${cw}px`
  tourCard.classList.remove('is-sheet')
  const ch = tourCard.offsetHeight || 210
  let cx = rect ? rect.left + rect.width / 2 - cw / 2 : vw / 2 - cw / 2
  cx = Math.max(12, Math.min(vw - cw - 12, cx))
  let cy
  if (rect) {
    if (rect.bottom + 14 + ch <= vh - 12) cy = rect.bottom + 14
    else if (rect.top - 14 - ch >= 12) cy = rect.top - 14 - ch
    else cy = Math.max(12, Math.min(vh - ch - 12, rect.bottom + 14))
  } else {
    cy = Math.max(12, Math.round((vh - ch) / 2))
  }
  tourCard.style.left = `${Math.round(cx)}px`
  tourCard.style.top = `${Math.round(cy)}px`
}

function endTour({ silent = false } = {}) {
  if (!API.tour.active) return
  API.tour.active = false
  tourLayer.hidden = true
  tourSpot.hidden = true
  localSet(TOUR_KEY, 'done')
  if (isMobile()) setMobileTab('main')
  const prev = API.tour.prevFocus
  if (prev && prev.isConnected) {
    try {
      prev.focus({ preventScroll: true })
    } catch {
      // Focus is best effort.
    }
  }
  if (!silent) announce('Tour closed. Reopen it any time from Settings, then Guide and help.')
}

// ---------------------------------------------------------------------------
// Lock screen and app visibility
// ---------------------------------------------------------------------------

function showLockScreen(message = '') {
  API.locked = true
  app.hidden = true
  lockedView.hidden = false
  lockError.textContent = message || ''
  lockInput.value = ''
  document.title = 'Rume — owner room'
  setTimeout(() => lockInput.focus(), 20)
}

let updateChecked = false
async function checkForUpdate() {
  if (updateChecked) return
  updateChecked = true
  try {
    const info = await api('/api/update')
    const banner = document.getElementById('update-banner')
    const text = document.getElementById('update-text')
    if (!banner || !text || !info || !info.available) return
    text.replaceChildren(
      el('strong', {}, `Update available v${info.latest}.`),
      ` You have v${info.current}. Open Settings, then Updates, or run "habiff-rume update" (your data is backed up first).`,
    )
    banner.hidden = false
  } catch {
    // The notice is optional; offline rooms just skip it.
  }
}

function showApp() {
  checkForUpdate()
  lockedView.hidden = true
  app.hidden = false
  API.locked = false
  setMobileTab(API.mobileTab || 'main')
  if (!API.state) {
    messageList.replaceChildren(
      el(
        'div',
        { class: 'chat-empty' },
        el(
          'div',
          { class: 'empty-card wide' },
          el('p', { class: 'micro-label' }, 'CONNECTING'),
          el('h3', {}, 'Opening the room…'),
          el('p', {}, 'Talking to your local Rume server.'),
        ),
      ),
    )
    agentList.replaceChildren(el('p', { class: 'agent-empty' }, 'Connecting…'))
  }
}

async function unlockWithToken(token) {
  API.token = token
  try {
    sessionStorage.setItem(TOKEN_KEY, token)
  } catch {
    // The session can still work without storage.
  }
  API.locked = false
  lockedView.hidden = true
  app.hidden = false
  const ok = await refreshState({ quiet: false })
  if (ok) {
    showApp()
    connectEvents()
    announce('Room unlocked.')
  } else if (!API.locked) {
    showApp()
    connectEvents()
  }
}

// ---------------------------------------------------------------------------
// Event wiring
// ---------------------------------------------------------------------------

function handleTextareaKeys(textarea, submit) {
  textarea.addEventListener('keydown', (event) => {
    if (event.key === 'Enter' && !event.shiftKey && !event.isComposing && event.keyCode !== 229) {
      event.preventDefault()
      submit()
    }
  })
  textarea.addEventListener('input', () => autoGrow(textarea))
}

function bindEvents() {
  // Lock screen
  lockForm.addEventListener('submit', (event) => {
    event.preventDefault()
    const token = extractToken(lockInput.value)
    if (!token) {
      lockError.textContent = 'Paste the private owner link, or just its token. On the computer running Rume you should not need this — use the Rume shortcut.'
      lockInput.focus()
      return
    }
    lockError.textContent = ''
    unlockWithToken(token)
  })

  // Header controls
  $('search-open').addEventListener('click', (event) => openSearch(event.currentTarget))
  exportToggle.addEventListener('click', (event) => {
    event.stopPropagation()
    toggleExportMenu()
  })
  exportMenu.addEventListener('click', (event) => {
    const item = event.target.closest('button[data-format]')
    if (!item) return
    downloadExport(item.dataset.format, item.dataset.scope)
  })
  document.addEventListener('click', (event) => {
    if (!exportMenu.hidden && !event.target.closest('.menu-wrap')) closeExportMenu()
  })
  pauseToggle.addEventListener('click', () => {
    if (!API.state) return
    setPaused(!API.state.paused)
  })
  resumeBannerBtn.addEventListener('click', () => setPaused(false))

  // Channels
  addChannelBtn.addEventListener('click', () => {
    if (channelForm.hidden) openChannelForm()
    else closeChannelForm()
  })
  channelCancel.addEventListener('click', closeChannelForm)
  channelForm.addEventListener('submit', (event) => {
    event.preventDefault()
    submitChannelForm()
  })

  // Agents
  agentFilter.addEventListener('input', () => {
    API.agentFilter = agentFilter.value
    if (API.state) renderAgents()
  })
  archivedToggle.addEventListener('click', () => {
    API.showArchived = !API.showArchived
    if (API.state) renderAgents()
  })

  // Composer and reply box
  composer.addEventListener('submit', (event) => {
    event.preventDefault()
    submitMain()
  })
  handleTextareaKeys(composerInput, submitMain)
  replyForm.addEventListener('submit', (event) => {
    event.preventDefault()
    submitReply()
  })
  handleTextareaKeys(replyInput, submitReply)

  // Thread and agent panes
  threadResolveBtn.addEventListener('click', resolveSelectedThread)
  threadCloseBtn.addEventListener('click', closeThread)
  agentCloseBtn.addEventListener('click', closeAgent)

  // Mobile tabs
  mobileTabs.addEventListener('click', (event) => {
    const btn = event.target.closest('button[data-tab]')
    if (btn) setMobileTab(btn.dataset.tab)
  })

  // Search overlay
  searchClose.addEventListener('click', closeSearch)
  searchOverlay.addEventListener('click', (event) => {
    if (event.target === searchOverlay) closeSearch()
  })
  searchInput.addEventListener('input', scheduleSearch)
  searchInput.addEventListener('keydown', (event) => {
    if (event.key === 'Enter') {
      event.preventDefault()
      clearTimeout(searchTimer)
      runSearch()
    } else if (event.key === 'ArrowDown') {
      const first = searchResults.querySelector('.search-result')
      if (first) {
        event.preventDefault()
        first.focus()
      }
    }
  })
  searchScope.addEventListener('change', () => {
    if (searchInput.value.trim()) runSearch()
  })

  // Edit modal
  editCancel.addEventListener('click', closeEditModal)
  editModal.addEventListener('click', (event) => {
    if (event.target === editModal) closeEditModal()
  })
  editForm.addEventListener('submit', (event) => {
    event.preventDefault()
    submitEditModal()
  })

  // Settings, connect agents and tour
  connectOpenBtn.addEventListener('click', (event) => openConnectModal(event.currentTarget))
  addAgentBtn.addEventListener('click', (event) => openConnectModal(event.currentTarget))
  settingsOpenBtn.addEventListener('click', (event) => openSettings(undefined, event.currentTarget))
  tourOpenBtn.addEventListener('click', startTour)
  settingsClose.addEventListener('click', closeSettings)
  settingsOverlay.addEventListener('click', (event) => {
    if (event.target === settingsOverlay) closeSettings()
  })
  for (const tab of settingsTabs) {
    tab.addEventListener('click', () => {
      const name = tab.dataset.settingsTab
      if (!name || API.settingsTab === name) return
      API.settingsTab = name
      API.revealed = { owner: false, key: false }
      renderSettings()
      if (name === 'updates') loadUpdates()
      settingsBody.scrollTop = 0
    })
    tab.addEventListener('keydown', (event) => {
      if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
      event.preventDefault()
      const visible = settingsTabs.filter((node) => !node.hidden)
      const index = visible.indexOf(tab)
      if (index < 0 || !visible.length) return
      const next = visible[(index + (event.key === 'ArrowRight' ? 1 : -1) + visible.length) % visible.length]
      if (next) {
        next.focus()
        next.click()
      }
    })
  }
  connectClose.addEventListener('click', closeConnectModal)
  connectOverlay.addEventListener('click', (event) => {
    if (event.target === connectOverlay) closeConnectModal()
  })
  tourNext.addEventListener('click', () => {
    if (!API.tour.active) return
    const steps = API.tour.steps || []
    if (API.tour.index >= steps.length - 1) {
      endTour()
      toast('Tour finished. You are ready to connect an agent.', 'success')
      return
    }
    showTourStep(API.tour.index + 1)
  })
  tourBack.addEventListener('click', () => {
    if (API.tour.active && API.tour.index > 0) showTourStep(API.tour.index - 1)
  })
  tourSkip.addEventListener('click', () => endTour())
  window.addEventListener('resize', () => {
    if (API.tour.active) positionTour()
  })

  // Global keys
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Tab' && trapModalFocus(event)) return
    if (event.key === 'Escape') {
      if (API.tour.active) {
        endTour()
        return
      }
      if (API.connectOpen) {
        closeConnectModal()
        return
      }
      if (API.settingsOpen) {
        closeSettings()
        return
      }
      if (!editModal.hidden) {
        closeEditModal()
        return
      }
      if (!searchOverlay.hidden) {
        closeSearch()
        return
      }
      if (!exportMenu.hidden) {
        closeExportMenu()
        return
      }
      if (!channelForm.hidden) closeChannelForm()
      return
    }
    if (API.locked) return
    const target = event.target
    const typing =
      target &&
      (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA' || target.tagName === 'SELECT' || target.isContentEditable)
    const overlayOpen = API.settingsOpen || API.connectOpen || API.tour.active
    if ((event.key === 'k' || event.key === 'K') && (event.metaKey || event.ctrlKey) && !overlayOpen) {
      event.preventDefault()
      if (searchOverlay.hidden) openSearch(document.activeElement)
      else closeSearch()
      return
    }
    if (event.key === '/' && !typing && !overlayOpen && searchOverlay.hidden && editModal.hidden) {
      event.preventDefault()
      openSearch(document.activeElement)
    }
  })

  window.addEventListener('beforeunload', () => {
    if (API.abort) API.abort.abort()
  })
}

// ---------------------------------------------------------------------------
// Boot
// ---------------------------------------------------------------------------

function boot() {
  bindStaticIcons()
  bindEvents()
  setMobileTab('main')
  setConnection('connecting')

  const hashToken = readTokenFromHash()
  if (hashToken) {
    try {
      sessionStorage.setItem(TOKEN_KEY, hashToken)
    } catch {
      // Ignore storage failures; the token still works in memory.
    }
    stripHash()
    API.token = hashToken
  } else {
    let stored = ''
    try {
      stored = sessionStorage.getItem(TOKEN_KEY) || ''
    } catch {
      stored = ''
    }
    API.token = stored
  }

  API.locked = false
  showApp()
  refreshState({ quiet: false }).then(() => {
    if (!API.locked) connectEvents()
  })

  setInterval(() => {
    if (!API.locked && API.state && document.visibilityState === 'visible') refreshState({ quiet: true })
  }, 15000)
  window.addEventListener('focus', () => {
    if (!API.locked && API.state) refreshState({ quiet: true })
  })
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !API.locked && API.state) refreshState({ quiet: true })
  })
}

boot()

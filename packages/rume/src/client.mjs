// Small zero-dependency client for the Rume HTTP API.
// It never logs or embeds tokens in error messages.
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto'

export class RumeApiError extends Error {
  constructor(message, { status = 0, code = '', body = null } = {}) {
    super(message)
    this.name = 'RumeApiError'
    this.status = status
    this.code = code
    this.body = body
  }
}

function errorMessageFromBody(body, fallback) {
  if (body && typeof body === 'object') {
    const message = body.error?.message || body.error || body.message
    if (typeof message === 'string' && message.trim()) return message.trim()
  }
  if (typeof body === 'string' && body.trim() && body.length < 300) return body.trim()
  return fallback
}

export class RumeClient {
  /**
   * @param {object} options
   * @param {string} options.url Base URL, e.g. http://127.0.0.1:4177
   * @param {string} [options.ownerToken]
   * @param {string} [options.agentKey]
   * @param {string} [options.token] Default token when owner/agent tokens are not given.
   */
  constructor({ url, ownerToken = '', agentKey = '', token = '', verifyIdentity = true } = {}) {
    if (!url) throw new Error('Rume URL is required.')
    this.url = String(url).replace(/\/+$/, '')
    this.ownerToken = ownerToken || token
    this.agentKey = agentKey || ''
    this.verifyIdentity = !!verifyIdentity
    this.instanceId = ''
    this._identityVerified = false
  }

  async verifyOwnerIdentity() {
    if (!this.ownerToken) throw new RumeApiError('No owner token is available.', { code: 'no-token' })
    if (this._identityVerified) return this.instanceId
    const challenge = randomBytes(24).toString('base64url')
    const health = await this.health()
    if (!health?.ok || health.service !== 'habiff-rume' || !health.instanceId) {
      throw new RumeApiError('The server did not identify itself as Rume.', { code: 'identity-missing' })
    }
    const proof = await this.request('GET', `/api/identity/challenge?challenge=${encodeURIComponent(challenge)}`, { auth: 'none' })
    const expected = createHmac('sha256', this.ownerToken).update(`${challenge}:${health.instanceId}`).digest('hex')
    const a = Buffer.from(expected)
    const b = Buffer.from(String(proof?.proof || ''))
    if (!proof?.ok || proof.instanceId !== health.instanceId || proof.challenge !== challenge || a.length !== b.length || !timingSafeEqual(a, b)) {
      throw new RumeApiError('Rume did not prove its owner identity. The owner token was not sent.', { code: 'identity-mismatch' })
    }
    this.instanceId = health.instanceId
    this._identityVerified = true
    return this.instanceId
  }

  token(kind = 'owner') {
    const value = kind === 'agent' ? this.agentKey || this.ownerToken : this.ownerToken || this.agentKey
    if (!value) {
      throw new RumeApiError(
        'No Rume token is available. Run "habiff-rume start" or set HABIFF_RUME_KEY for an agent.',
        { code: 'no-token' },
      )
    }
    return value
  }

  async request(method, path, { body, auth = 'owner', token, timeoutMs = 10000, raw = false } = {}) {
    if (auth === 'owner' && this.verifyIdentity && this.ownerToken && !this._identityVerified && path !== '/api/health' && !path.startsWith('/api/identity/challenge')) {
      await this.verifyOwnerIdentity()
    }
    const headers = { Accept: raw ? '*/*' : 'application/json' }
    if (auth !== 'none') headers.Authorization = `Bearer ${token || this.token(auth)}`
    let payload
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json'
      payload = JSON.stringify(body)
    }
    const controller = new AbortController()
    const timer = setTimeout(() => controller.abort(), timeoutMs)
    let response
    try {
      response = await fetch(`${this.url}${path}`, {
        method,
        headers,
        body: payload,
        signal: controller.signal,
      })
    } catch (error) {
      clearTimeout(timer)
      if (error?.name === 'AbortError') {
        throw new RumeApiError(`Rume did not answer within ${Math.ceil(timeoutMs / 1000)} s.`, {
          code: 'timeout',
        })
      }
      throw new RumeApiError(
        `Cannot reach Rume at ${this.url}. Run "habiff-rume start" and check the URL.`,
        { code: 'network' },
      )
    }
    clearTimeout(timer)

    if (raw && response.ok) {
      return { text: await response.text(), contentType: response.headers.get('content-type') || '', response }
    }

    const text = await response.text()
    let parsed = null
    if (text) {
      try {
        parsed = JSON.parse(text)
      } catch {
        parsed = text
      }
    }
    if (!response.ok) {
      const fallback =
        response.status === 401
          ? 'Rume rejected the token. Use the current config in ~/.habiff-rume/config.json.'
          : response.status === 404
            ? `Rume has no endpoint for ${method} ${path}.`
            : `Rume answered ${response.status} ${response.statusText || ''}`.trim() + '.'
      throw new RumeApiError(errorMessageFromBody(parsed, fallback), {
        status: response.status,
        code: parsed && typeof parsed === 'object' ? parsed.code || parsed.error?.code || '' : '',
        body: parsed,
      })
    }
    return parsed
  }

  // --- Public and owner endpoints ---

  health() {
    return this.request('GET', '/api/health', { auth: 'none', timeoutMs: 3000 })
  }

  status() {
    return this.request('GET', '/api/status')
  }

  state() {
    return this.request('GET', '/api/state')
  }

  control(paused) {
    return this.request('POST', '/api/control', { body: { paused: !!paused } })
  }

  search({ query, channel, limit } = {}) {
    const params = new URLSearchParams()
    params.set('q', query ?? '')
    if (channel) params.set('channel', channel)
    if (limit) params.set('limit', String(limit))
    return this.request('GET', `/api/search?${params}`)
  }

  async exportHistory({ format = 'md', channel } = {}) {
    const params = new URLSearchParams()
    params.set('format', format)
    if (channel) params.set('channel', channel)
    const result = await this.request('GET', `/api/export?${params}`, { raw: true, timeoutMs: 20000 })
    return result.text
  }

  // --- Agent endpoints (agent key) ---

  register(profile) {
    return this.request('POST', '/api/agents/register', { body: profile, auth: 'agent' })
  }

  heartbeat(name) {
    return this.request('POST', '/api/agents/heartbeat', { body: { name }, auth: 'agent', timeoutMs: 5000 })
  }

  presence(name) {
    return this.request('POST', '/api/agents/presence', { body: { name }, auth: 'agent', timeoutMs: 5000 })
  }

  setFacts(name, facts) {
    return this.request('POST', '/api/agents/facts', { body: { name, facts }, auth: 'agent' })
  }

  addFact(name, fact) {
    return this.request('POST', '/api/agents/facts/add', { body: { name, fact }, auth: 'agent' })
  }

  removeFact(name, id) {
    return this.request('POST', '/api/agents/facts/remove', { body: { name, id }, auth: 'agent' })
  }

  deliverySettings(payload) {
    return this.request('POST', '/api/delivery/settings', { body: payload })
  }

  updateIdentity(payload) {
    return this.request('POST', '/api/agents/identity', { body: payload, auth: 'agent' })
  }

  agents(auth = 'agent') {
    return this.request('GET', '/api/agents', { auth })
  }

  channels(auth = 'agent') {
    return this.request('GET', '/api/channels', { auth })
  }

  inbox({ agent, wait = 0, limit = 20 } = {}) {
    const params = new URLSearchParams()
    params.set('agent', agent)
    params.set('wait', String(wait))
    params.set('limit', String(limit))
    return this.request('GET', `/api/inbox?${params}`, {
      auth: 'agent',
      timeoutMs: Math.max(10000, (Number(wait) + 10) * 1000),
    })
  }

  sendMessage(payload, auth = 'owner') {
    return this.request('POST', '/api/messages', { body: payload, auth })
  }

  messageStatus(id, auth = 'agent') {
    return this.request('GET', `/api/messages/status?id=${encodeURIComponent(id)}`, { auth })
  }

  resolveThread(messageId, auth = 'agent', from = '') {
    return this.request('POST', '/api/threads/resolve', { body: { messageId, ...(from ? { from } : {}) }, auth })
  }
}

export function isConnectionError(error) {
  return error instanceof RumeApiError && ['network', 'timeout'].includes(error.code)
}

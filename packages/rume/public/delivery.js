// Settings > Agents > Delivery ladder and cost meter.
// Loaded before app.js; it uses the owner room's el(), icon(), api(), toast()
// helpers and never renders user/agent text as HTML.
'use strict'

const WAKE_MODE_INFO = {
  off: {
    label: 'Off — no wake',
    short: 'Off',
    help: 'Messages wait in the inbox for a live session. Rume does not act on its own.',
    cost: '0 model calls',
  },
  live: {
    label: 'Live session only',
    short: 'Live',
    help: 'Rume records live-session delivery through hooks/MCP. It does not answer or start a model by itself.',
    cost: '0 model calls',
  },
  'rume-answer': {
    label: 'Rume answers',
    short: 'Rume',
    help: 'Rume answers from published agent facts, prior room answers, and the agent card. If it cannot answer confidently, the message stays queued.',
    cost: '0 model calls',
  },
  'cheap-model': {
    label: 'Cheap model',
    short: 'Cheap',
    help: 'One small backend call per batch. Rume still tries the free rungs first. Requires a backend below.',
    cost: '1 call per batch',
  },
  'full-agent': {
    label: 'Full agent (opt in)',
    short: 'Full',
    help: 'Run the owner-configured wake command or webhook after the free rungs. This is the only mode that starts the full agent.',
    cost: 'Full agent tokens',
  },
}

function wakeModeOptions() {
  return ['off', 'live', 'rume-answer', 'cheap-model', 'full-agent']
}

function fmtTokens(n) {
  const value = Math.max(0, Number(n) || 0)
  if (value >= 1000000) return (value / 1000000).toFixed(value >= 10000000 ? 0 : 1) + 'M'
  if (value >= 1000) return (value / 1000).toFixed(value >= 10000 ? 0 : 1) + 'k'
  return String(Math.round(value))
}

function fmtUsd(n) {
  const value = Math.max(0, Number(n) || 0)
  if (!value) return '$0'
  if (value < 0.01) return '$' + value.toFixed(4)
  return '$' + value.toFixed(2)
}

function deliveryModeNote(mode) {
  const info = WAKE_MODE_INFO[mode] || WAKE_MODE_INFO.off
  return `${info.help} Cost: ${info.cost}.`
}

function deliveryAgentRow(agent, delivery) {
  const current = WAKE_MODE_INFO[agent.mode] ? agent.mode : 'off'
  const hasTarget = delivery?.config?.agents?.[agent.name]
  const usable = !!hasTarget && (hasTarget.hasCommand || hasTarget.hasWebhook)
  const modeSelect = el(
    'select',
    {
      class: 'scope-select',
      'aria-label': `Wake mode for @${agent.name}`,
      dataset: { agentMode: agent.name },
    },
    ...wakeModeOptions().map((mode) =>
      el(
        'option',
        {
          value: mode,
          selected: mode === current,
          disabled: mode === 'full-agent' && !usable,
          title: mode === 'full-agent' && !usable ? 'Add a command or webhook in wake.json first.' : WAKE_MODE_INFO[mode].help,
        },
        WAKE_MODE_INFO[mode].label,
      ),
    ),
  )
  const backendSelect = el(
    'select',
    {
      class: 'scope-select',
      'aria-label': `Cheap-model backend for @${agent.name}`,
      dataset: { agentBackend: agent.name },
    },
    el('option', { value: '' }, 'Default backend'),
    ...Object.keys(delivery?.config?.backends || {}).map((id) =>
      el('option', { value: id, selected: agent.backend === id }, id),
    ),
  )
  const storedBackend = agent.backend || ''
  const meter = agent.meter || {}
  const meterText = `${Number(meter.calls || 0)} calls · ${fmtTokens(meter.totalTokens)} tokens · ${fmtUsd(meter.costUsd)}`
  const live = agent.live ? 'Live now' : 'No live session'
  const row = el(
    'div',
    { class: 'settings-row delivery-agent-row', dataset: { agent: agent.name } },
    el(
      'div',
      { class: 'settings-row-main' },
      el('span', { class: 'settings-label' }, `@${agent.name}`),
      el('span', { class: 'settings-value' }, `${WAKE_MODE_INFO[current].label} · ${live}`),
      el('span', { class: 'client-state' }, meterText),
      el('span', { class: 'client-state' }, deliveryModeNote(current)),
    ),
    el(
      'div',
      { class: 'settings-actions delivery-agent-controls' },
      modeSelect,
      backendSelect,
      el(
        'button',
        {
          type: 'button',
          class: 'btn-small btn-small-primary',
          onclick: (event) => saveAgentDelivery(agent.name, event.currentTarget),
        },
        'Save',
      ),
    ),
  )
  row.dataset.storedBackend = storedBackend
  return row
}

async function saveAgentDelivery(name, button) {
  const row = button.closest('.delivery-agent-row')
  const mode = row?.querySelector('[data-agent-mode]')?.value
  const backend = row?.querySelector('[data-agent-backend]')?.value
  if (!mode) return
  // An unchanged backend select must not clear a stored backend.
  const storedBackend = row?.dataset?.storedBackend || ''
  const body = { name, mode }
  if (backend !== undefined && backend !== storedBackend) body.backend = backend
  if (mode === 'full-agent') {
    const entry = API.settings?.delivery?.config?.agents?.[name]
    if (!entry || (!entry.hasCommand && !entry.hasWebhook)) {
      toast(`@${name} has no wake command or webhook in wake.json yet.`, 'warn')
      return
    }
    if (!window.confirm(`Allow full-agent wakes for @${name}? This can start paid model turns. Rume still tries live delivery and Rume answers first.`)) return
  }
  button.disabled = true
  try {
    await api('/api/agents/mode', { method: 'POST', body })
    toast(`@${name} delivery mode saved: ${WAKE_MODE_INFO[mode].short}.`, 'success')
    await loadSettings(true)
  } catch (error) {
    if (error.status !== 401) toast(error.message || 'Could not save the delivery mode.', 'error')
  } finally {
    button.disabled = false
  }
}

function deliverySettingsSection(s) {
  const delivery = s.delivery || {}
  const config = delivery.config || {}
  const agents = Array.isArray(delivery.agents) ? delivery.agents : []
  const meter = delivery.meter || { days: {}, agents: {}, messages: {} }
  const backendIds = Object.keys(config.backends || {})
  const day = new Date().toISOString().slice(0, 10)
  const today = meter.days?.[day] || { calls: 0, totalTokens: 0, costUsd: 0, savedCalls: 0, byMode: {} }
  const modeRows = ['live', 'rume', 'cheap-model', 'full-agent'].map((mode) => {
    const row = today.byMode?.[mode] || { calls: 0, totalTokens: 0, costUsd: 0 }
    return el(
      'div',
      { class: 'settings-row' },
      el('div', { class: 'settings-row-main' }, el('span', { class: 'settings-label' }, mode), el('span', { class: 'settings-value' }, `${row.calls || 0} calls · ${fmtTokens(row.totalTokens)} tokens · ${fmtUsd(row.costUsd)}`)),
    )
  })
  const defaultModeSelect = el(
    'select',
    { class: 'scope-select', id: 'delivery-default-mode', 'aria-label': 'Default wake mode' },
    ...['off', 'live', 'rume-answer', 'cheap-model'].map((mode) =>
      el('option', { value: mode, selected: (config.defaultMode || 'off') === mode }, WAKE_MODE_INFO[mode].label),
    ),
  )
  const batchInput = el('input', {
    type: 'number',
    id: 'delivery-batch-seconds',
    min: '0',
    max: '60',
    step: '0.5',
    value: String(config.batchSeconds ?? 3),
    class: 'settings-number',
    'aria-label': 'Batch window in seconds',
  })
  const graceInput = el('input', {
    type: 'number',
    id: 'delivery-grace-seconds',
    min: '0',
    max: '600',
    step: '1',
    value: String(config.graceSeconds ?? 20),
    class: 'settings-number',
    'aria-label': 'Grace before waking in seconds',
  })
  return el(
    'div',
    { class: 'settings-section' },
    el('h3', {}, 'Delivery ladder and model cost'),
    el(
      'p',
      {},
      'New agents default to Off. Rume tries live delivery first, then a Rume answer from published facts, then one cheap-model call only if the owner allows it. New full-agent choices are opt-in per agent. Live and Rume answers originate zero Rume backend model calls; agent sessions can still spend provider tokens. Legacy wake.json command or webhook entries without a mode keep full-agent behavior until the owner sets a mode.',
    ),
    el(
      'div',
      { class: 'settings-list' },
      el(
        'div',
        { class: 'settings-row' },
        el(
          'div',
          { class: 'settings-row-main' },
          el('span', { class: 'settings-label' }, 'Default for agents without a mode'),
          el('span', { class: 'settings-value' }, 'Full-agent is never a default for new choices. Legacy wake.json command or webhook entries without a mode keep full-agent behavior until the owner sets a mode.'),
        ),
        el('div', { class: 'settings-actions' }, defaultModeSelect),
      ),
      el(
        'div',
        { class: 'settings-row' },
        el(
          'div',
          { class: 'settings-row-main' },
          el('span', { class: 'settings-label' }, 'Batch window (seconds)'),
          el('span', { class: 'settings-value' }, 'Questions that arrive together share one cheap-model call.'),
        ),
        el('div', { class: 'settings-actions' }, batchInput),
      ),
      el(
        'div',
        { class: 'settings-row' },
        el(
          'div',
          { class: 'settings-row-main' },
          el('span', { class: 'settings-label' }, 'Grace before waking (seconds)'),
          el('span', { class: 'settings-value' }, 'A live session that takes the message first prevents any wake.'),
        ),
        el('div', { class: 'settings-actions' }, graceInput),
      ),
      el(
        'div',
        { class: 'settings-row' },
        el(
          'div',
          { class: 'settings-row-main' },
          el('span', { class: 'settings-label' }, 'Today'),
          el('span', { class: 'settings-value' }, `${today.calls || 0} model calls · ${fmtTokens(today.totalTokens)} tokens · ${fmtUsd(today.costUsd)} · ${today.savedCalls || 0} zero-call deliveries`),
        ),
        el(
          'div',
          { class: 'settings-actions' },
          el('button', { type: 'button', class: 'btn-small', onclick: () => loadSettings(true) }, icon('refresh', 12), 'Refresh'),
        ),
      ),
      ...modeRows,
      el(
        'div',
        { class: 'settings-row' },
        el(
          'div',
          { class: 'settings-row-main' },
          el('span', { class: 'settings-label' }, 'Backends'),
          el('span', { class: 'settings-value' }, backendIds.length ? backendIds.map((id) => `${id} (${config.backends[id].kind || 'unknown'})`).join(' · ') : 'None configured'),
          el('span', { class: 'client-state' }, 'Cheap model uses the default backend or the one selected per agent. OpenCode free model: opencode/deepseek-v4.1-flash-free. Built-in backend entries are opencode and local; owners may add OpenAI-compatible, Ollama, LM Studio, or command backends.'),
        ),
      ),
    ),
    el(
      'div',
      { class: 'settings-inline-actions' },
      el('button', { type: 'button', class: 'btn-small btn-small-primary', onclick: () => saveDeliveryDefaults() }, 'Save defaults'),
    ),
    el('h3', {}, 'Per-agent wake modes'),
    el(
      'p',
      {},
      'Pick the highest rung each agent may use. Full-agent is disabled until that agent has a command or webhook in wake.json.',
    ),
    el('div', { class: 'settings-list' }, ...agents.filter((a) => !a.archived).map((a) => deliveryAgentRow(a, delivery))),
  )
}

async function saveDeliveryDefaults() {
  const body = {
    defaultMode: document.getElementById('delivery-default-mode')?.value,
    batchSeconds: Number(document.getElementById('delivery-batch-seconds')?.value),
    graceSeconds: Number(document.getElementById('delivery-grace-seconds')?.value),
  }
  try {
    await api('/api/delivery/settings', { method: 'POST', body })
    toast('Delivery defaults saved.', 'success')
    await loadSettings(true)
  } catch (error) {
    if (error.status !== 401) toast(error.message || 'Could not save delivery defaults.', 'error')
  }
}
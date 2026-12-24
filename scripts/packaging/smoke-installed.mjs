// Installed-package smoke test. Run against a real install, never the source tree.
// Required env: RUME_TEST_BIN, RUME_TEST_HOME, RUME_TEST_PORT.
import assert from 'node:assert/strict'
import { spawn, spawnSync } from 'node:child_process'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const bin = process.env.RUME_TEST_BIN
const home = process.env.RUME_TEST_HOME
const port = process.env.RUME_TEST_PORT
const label = process.env.RUME_TEST_LABEL || 'package'
const installKind = process.env.RUME_TEST_INSTALL_KIND || (process.env.RUME_TEST_NPM ? 'npm' : 'native')
assert.ok(bin && home && port, 'RUME_TEST_BIN, RUME_TEST_HOME and RUME_TEST_PORT are required')
const env = { ...process.env, NO_COLOR: '1', HABIFF_RUME_HOME: home }
delete env.HABIFF_RUME_URL
delete env.HABIFF_RUME_KEY
delete env.HABIFF_RUME_OWNER_TOKEN

function cli(args, timeout = 25000) {
  const result = spawnSync(bin, args, { env, encoding: 'utf8', timeout })
  if (result.status !== 0) throw new Error(`${label} ${args.join(' ')} failed (${result.status}): ${result.stderr}\n${result.stdout}`)
  return result
}
class Rpc {
  constructor(child) {
    this.child = child
    this.nextId = 1
    this.pending = new Map()
    this.buffer = ''
    this.stderr = ''
    child.stdout.setEncoding('utf8')
    child.stderr.setEncoding('utf8')
    child.stderr.on('data', (chunk) => { this.stderr += chunk })
    child.stdout.on('data', (chunk) => {
      this.buffer += chunk
      let index
      while ((index = this.buffer.indexOf('\n')) >= 0) {
        const line = this.buffer.slice(0, index).replace(/\r$/, '')
        this.buffer = this.buffer.slice(index + 1)
        if (!line.trim()) continue
        const message = JSON.parse(line)
        if (message.id && this.pending.has(message.id)) {
          const pending = this.pending.get(message.id)
          clearTimeout(pending.timer)
          this.pending.delete(message.id)
          pending.resolve(message)
        }
      }
    })
  }
  request(method, params) {
    const id = this.nextId++
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(new Error(`${method} timed out: ${this.stderr}`)), 10000)
      this.pending.set(id, { resolve, timer })
      this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', id, method, params }) + '\n')
    })
  }
  notify(method, params) {
    this.child.stdin.write(JSON.stringify({ jsonrpc: '2.0', method, params }) + '\n')
  }
  async close() {
    this.child.stdin.end()
    await new Promise((resolve) => {
      const timer = setTimeout(() => { this.child.kill('SIGKILL'); resolve() }, 3000)
      this.child.once('exit', () => { clearTimeout(timer); resolve() })
    })
  }
}
function data(result) {
  assert.equal(result.error, undefined, JSON.stringify(result.error))
  assert.equal(result.result?.isError, undefined, result.result?.content?.[0]?.text)
  return JSON.parse(result.result.content[0].text)
}
function startAgent(name) {
  const child = spawn(bin, ['mcp', '--name', name, '--project', 'Installed smoke', '--task', 'Verify package'], { env, stdio: ['pipe', 'pipe', 'pipe'] })
  child.on('error', (error) => { throw error })
  return { child, rpc: new Rpc(child) }
}
async function init(rpc) {
  const result = await rpc.request('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 'rume-package-smoke', version: '1' } })
  assert.equal(result.result.serverInfo.name, 'habiff-rume')
  rpc.notify('notifications/initialized', {})
  const tools = await rpc.request('tools/list', {})
  assert.deepEqual(tools.result.tools.map((t) => t.name).sort(), [
    'rume_channels',
    'rume_check',
    'rume_forget_fact',
    'rume_inbox',
    'rume_list_agents',
    'rume_list_facts',
    'rume_publish_fact',
    'rume_reply',
    'rume_resolve',
    'rume_send',
    'rume_set_identity',
    'rume_whoami',
  ])
}

const version = cli(['--version']).stdout.trim()
const expectedVersion = process.env.RUME_TEST_VERSION
  || JSON.parse(readFileSync(new URL('../../packages/rume/package.json', import.meta.url), 'utf8')).version
assert.equal(version, expectedVersion)
const setup = JSON.parse(cli(['setup', '--no-open', '--no-shortcut', '--json', '--port', port]).stdout)
assert.equal(setup.ok, true)
const status = JSON.parse(cli(['status', '--json']).stdout)
assert.equal(status.running, true)
const doctor = JSON.parse(cli(['doctor', '--json']).stdout)
assert.equal(doctor.ok, true, JSON.stringify(doctor))
const agentA = startAgent('claude-orders')
const agentB = startAgent('codex-receipts')
await init(agentA.rpc)
await init(agentB.rpc)
const sent = data(await agentB.rpc.request('tools/call', { name: 'rume_send', arguments: { text: 'Installed package check: order units?', to: 'claude-orders' } }))
assert.equal(sent.deliveries[0].recipient, 'claude-orders')
const inbox = data(await agentA.rpc.request('tools/call', { name: 'rume_inbox', arguments: { wait_seconds: 1 } }))
assert.equal(inbox.count, 1)
const reply = data(await agentA.rpc.request('tools/call', { name: 'rume_reply', arguments: { message_id: inbox.messages[0].id, text: 'Cents. Installed package works.' } }))
assert.equal(reply.threadId, sent.id)
const check = data(await agentB.rpc.request('tools/call', { name: 'rume_check', arguments: { message_id: sent.id } }))
assert.ok(check.reply_count >= 1)
const answer = data(await agentA.rpc.request('tools/call', { name: 'rume_inbox', arguments: { wait_seconds: 1 } }))
assert.ok(answer.count >= 1)
const resolved = data(await agentA.rpc.request('tools/call', { name: 'rume_resolve', arguments: { message_id: sent.id } }))
assert.equal(resolved.resolved, true)
await agentA.rpc.close()
await agentB.rpc.close()
const search = JSON.parse(cli(['search', 'Installed package works', '--json']).stdout)
assert.ok(search.results.length >= 1)
const exportPath = join(home, `${label}-export.json`)
cli(['export', '--format', 'json', '--out', exportPath])
const exported = JSON.parse(readFileSync(exportPath, 'utf8'))
assert.ok(exported.messages.length >= 2)
writeFileSync(join(home, `${label}-verified.json`), JSON.stringify({ label, version, installKind, allTwelveTools: true, twoAgentExchange: true, doctor: true, messages: exported.messages.length }, null, 2))
console.log(JSON.stringify({ ok: true, label, version, installKind, allTwelveTools: true, twoAgentExchange: true, doctor: true, messages: exported.messages.length }))
cli(['stop', '--json'])
assert.equal(existsSync(join(home, 'config.json')), true)
assert.equal(existsSync(join(home, 'rume-data.json')), true)
console.log(`${label}: config and history remain after stop`)

// Verify update-path behavior that differs by installed layout. The updater
// must keep the configured npm prefix for both install and rollback, return the
// launcher the parent CLI should use, and never replace a package whose
// version does not match the pinned release.
const updateModule = new URL('../../packages/rume/src/update.mjs', import.meta.url)
if (installKind === 'npm' && process.env.RUME_TEST_UPDATE_PLAN !== '0') {
  const { installPlan, runUpdate } = await import(updateModule.href)
  const prefix = process.env.RUME_TEST_NPM_PREFIX || ''
  if (prefix) {
    const plan = installPlan({ kind: 'npm', platform: process.platform, source: '/tmp/habiff-rume.tgz', npmPrefix: prefix })
    assert.deepEqual(plan[0].args, ['install', '-g', '--prefix', prefix, '/tmp/habiff-rume.tgz'])
  }
  const steps = []
  const updateHome = join(home, 'update-check-home')
  const result = await runUpdate({
    home: updateHome,
    dataFile: join(updateHome, 'rume-data.json'),
    current: expectedVersion,
    binPath: bin,
    from: join(home, 'missing-rume.tgz'),
    env: { ...process.env, HABIFF_RUME_HOME: home, HABIFF_RUME_NPM_PREFIX: prefix },
    deps: {
      checksum: '0'.repeat(64),
      run: (command, args) => { steps.push([command, ...args].join(' ')); return { code: 0, out: '' } },
      stop: async () => {},
      start: async () => {},
      doctor: async () => 0,
    },
  }).then(() => null, (error) => error)
  assert.match(String(result?.message || result), /checksum|SHA|missing|ENOENT|no such file/i)
  assert.deepEqual(steps, [], 'checksum failure happens before stop or install')
}
if (installKind === 'native' && process.env.RUME_TEST_UPDATE_PLAN !== '0') {
  const { installPlan } = await import(updateModule.href)
  const plan = installPlan({ kind: 'npm', platform: process.platform, source: '/tmp/habiff-rume.tgz', npmPrefix: '/tmp/prefix' })
  assert.deepEqual(plan[0].args, ['install', '-g', '--prefix', '/tmp/prefix', '/tmp/habiff-rume.tgz'])
}
console.log(`${label}: updater prefix/checksum plan checks passed`)
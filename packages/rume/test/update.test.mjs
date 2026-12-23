// Tests for "habiff-rume update" and the owner-room update notice.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { cachedUpdateCheck, compareVersions, detectInstall, installPlan, jobWriter, pickAsset, readUpdateJob, runUpdate } from '../src/update.mjs'
import { startRumeServer } from '../src/server.mjs'

const release = (version, assets = []) => async () => ({
  ok: true,
  status: 200,
  json: async () => ({ tag_name: `v${version}`, html_url: `https://github.com/Habiff/rume/releases/tag/v${version}`, assets }),
})
const ASSETS = [
  { name: 'Rume-0.3.0-windows-x64-setup.exe', browser_download_url: 'https://dl/Rume-0.3.0-windows-x64-setup.exe' },
  { name: 'habiff-rume.tgz', browser_download_url: 'https://dl/habiff-rume.tgz' },
  { name: 'Rume-0.3.0-macos-arm64.pkg', browser_download_url: 'https://dl/mac.pkg' },
]

function home() {
  const dir = mkdtempSync(join(tmpdir(), 'rume-upd-'))
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ port: 4177, host: '127.0.0.1', ownerToken: 'o', agentKey: 'a' }))
  writeFileSync(join(dir, 'rume-data.json'), JSON.stringify({ version: 1, messages: ['keep me'] }))
  return dir
}

test('versions compare with pre-releases below releases', () => {
  assert.equal(compareVersions('0.3.0', '0.2.0'), 1)
  assert.equal(compareVersions('v0.2.0', '0.2.0'), 0)
  assert.equal(compareVersions('0.3.0-rc.1', '0.3.0'), -1)
  assert.equal(compareVersions('0.2.9', '0.10.0'), -1)
})

test('install kind is detected from where the launcher lives', () => {
  assert.equal(detectInstall({ binPath: 'C:/Users/V/AppData/Local/Programs/Rume/app/bin/habiff-rume.mjs', env: {} }).kind, 'native')
  assert.equal(detectInstall({ binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs', env: {} }).kind, 'npm')
  const src = detectInstall({ binPath: '/src/rume/packages/rume/bin/habiff-rume.mjs', env: {}, exists: (p) => p.endsWith('.git') })
  assert.equal(src.kind, 'source')
  assert.equal(pickAsset(ASSETS, { kind: 'native', platform: 'win32' }).name, 'Rume-0.3.0-windows-x64-setup.exe')
  assert.equal(pickAsset(ASSETS, { kind: 'npm' }).name, 'habiff-rume.tgz')
  assert.deepEqual(installPlan({ kind: 'native', platform: 'win32', source: 'C:/t/setup.exe' })[0].args, ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER'])
  assert.deepEqual(installPlan({ kind: 'npm', platform: 'linux', source: '/t/habiff-rume.tgz' })[0], { command: 'npm', args: ['install', '-g', '/t/habiff-rume.tgz'] })
  assert.equal(installPlan({ kind: 'source', source: 'C:/x/reach.bundle', root: '/r' })[0].args[2], 'fetch')
})

test('update --check reports an available release without touching anything', async () => {
  const dir = home()
  try {
    const r = await runUpdate({ home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs', check: true, deps: { fetchImpl: release('0.3.0', ASSETS), stop: () => assert.fail('no stop'), start: () => assert.fail('no start'), doctor: () => assert.fail('no doctor') } })
    assert.deepEqual([r.available, r.latest, r.kind], [true, '0.3.0', 'npm'])
    assert.ok(!existsSync(join(dir, 'backups')))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('update backs up, stops, installs the npm package, restarts and passes doctor', async () => {
  const dir = home()
  const steps = []
  try {
    const r = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
      binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
      deps: {
        fetchImpl: release('0.3.0', ASSETS),
        download: async (url) => { steps.push(`download ${url}`); return '/tmp/habiff-rume.tgz' },
        run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
        stop: async () => steps.push('stop'),
        start: async () => steps.push('start'),
        doctor: async () => (steps.push('doctor'), 0),
      },
    })
    assert.equal(r.updated, true)
    assert.deepEqual(steps, ['download https://dl/habiff-rume.tgz', 'stop', 'npm install -g /tmp/habiff-rume.tgz', 'start', 'doctor'])
    assert.ok(existsSync(join(r.backup, 'config.json')))
    assert.match(readFileSync(join(r.backup, 'rume-data.json'), 'utf8'), /keep me/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a failed doctor rolls back: previous package, restored files, server restarted', async () => {
  const dir = home()
  const steps = []
  try {
    const r = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
      binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
      deps: {
        fetchImpl: release('0.3.0', ASSETS),
        download: async () => '/tmp/habiff-rume.tgz',
        run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
        stop: async () => {
          steps.push('stop')
          writeFileSync(join(dir, 'rume-data.json'), 'broken by the new version')
        },
        start: async () => steps.push('start'),
        doctor: async () => 1,
      },
    })
    assert.equal(r.rolledBack, true)
    assert.ok(steps.includes('npm install -g https://github.com/Habiff/rume/releases/download/v0.2.0/habiff-rume.tgz'))
    assert.equal(steps.filter((s) => s === 'start').length, 2)
    assert.match(readFileSync(join(dir, 'rume-data.json'), 'utf8'), /keep me/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a failed install step rolls back before restart; up-to-date does nothing', async () => {
  const dir = home()
  try {
    const failing = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'win32',
      binPath: 'C:/Users/V/AppData/Local/Programs/Rume/app/bin/habiff-rume.mjs',
      deps: { fetchImpl: release('0.3.0', ASSETS), download: async () => 'C:/t/setup.exe', run: () => ({ code: 5, out: '' }), stop: async () => {}, start: async () => {}, doctor: async () => 0 },
    })
    assert.equal(failing.rolledBack, true)
    assert.match(failing.reason, /exited 5/)
    const same = await runUpdate({ home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.3.0', binPath: '/usr/lib/node_modules/habiff-rume/bin/x.mjs', deps: { fetchImpl: release('0.3.0', ASSETS), stop: () => assert.fail() } })
    assert.equal(same.updated, false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('the release check is cached once a day and can be turned off', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'rume-upd-cache-'))
  let calls = 0
  const fetchImpl = async (...a) => (calls++, release('0.3.0')(...a))
  try {
    const first = await cachedUpdateCheck({ home: dir, current: '0.2.0', fetchImpl, now: 1_000 })
    assert.deepEqual([first.available, first.latest], [true, '0.3.0'])
    await cachedUpdateCheck({ home: dir, current: '0.2.0', fetchImpl, now: 1_000 + 3_600_000 })
    assert.equal(calls, 1)
    await cachedUpdateCheck({ home: dir, current: '0.2.0', fetchImpl, now: 1_000 + 25 * 3_600_000 })
    assert.equal(calls, 2)
    const off = await cachedUpdateCheck({ home: dir, current: '0.2.0', fetchImpl, enabled: false })
    assert.equal(off.enabled, false)
    assert.equal(calls, 2)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('owner room endpoint serves the cached notice and respects updateCheck:false', async () => {
  for (const updateCheck of [true, false]) {
    const dir = mkdtempSync(join(tmpdir(), 'rume-upd-srv-'))
    const server = await startRumeServer({ home: dir, port: 0, host: '127.0.0.1', ownerToken: 'owner-upd-0123456789', agentKey: 'agent-upd-0123456789', wake: false, updateCheck, fetchImpl: release('9.9.9') })
    try {
      const res = await fetch(server.url + '/api/update', { headers: { Authorization: 'Bearer owner-upd-0123456789' } })
      const json = await res.json()
      if (updateCheck) assert.deepEqual([json.available, json.latest], [true, '9.9.9'])
      else assert.equal(json.enabled, false)
      const agent = await fetch(server.url + '/api/update', { headers: { Authorization: 'Bearer agent-upd-0123456789' } })
      assert.equal(agent.status, 403)
    } finally {
      await server.close()
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('Settings > Updates API: version, commit, Check now, daily toggle saved to config.json, Update starts the updater', async () => {
  const dir = home()
  writeFileSync(join(dir, 'config.json'), JSON.stringify({ port: 4177, host: '127.0.0.1', ownerToken: 'owner-upd-0123456789', agentKey: 'agent-upd-0123456789' }))
  let calls = 0
  const spawned = []
  const fetchImpl = async (...a) => (calls++, release('9.9.9')(...a))
  const updateSpawn = (cmd, args, opts) => {
    spawned.push({ cmd, args, opts })
    return { on() {}, unref() {} }
  }
  const server = await startRumeServer({ home: dir, port: 0, host: '127.0.0.1', ownerToken: 'owner-upd-0123456789', agentKey: 'agent-upd-0123456789', wake: false, updateCheck: false, commit: 'abc1234', fetchImpl, updateSpawn, version: '0.3.0' })
  const call = async (method, path, body, token = 'owner-upd-0123456789') => {
    const res = await fetch(server.url + path, { method, headers: { Authorization: `Bearer ${token}`, ...(body ? { 'Content-Type': 'application/json' } : {}) }, body: body ? JSON.stringify(body) : undefined })
    return { status: res.status, json: await res.json() }
  }
  try {
    // Daily check off: the panel loads without going to GitHub.
    let r = await call('GET', '/api/update')
    assert.equal(r.status, 200)
    assert.deepEqual([r.json.current, r.json.commit, r.json.dailyCheck, r.json.checkedAt, calls], ['0.3.0', 'abc1234', false, null, 0])
    // Check now always asks GitHub and records when.
    r = await call('POST', '/api/update/check', {})
    assert.deepEqual([r.json.latest, r.json.available, calls], ['9.9.9', true, 1])
    assert.ok(r.json.checkedAt)
    // Toggle the daily check: saved in config.json, tokens kept.
    r = await call('POST', '/api/update/settings', { dailyCheck: true })
    assert.equal(r.json.dailyCheck, true)
    let cfg = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'))
    assert.equal(cfg.updateCheck, undefined)
    assert.equal(cfg.ownerToken, 'owner-upd-0123456789')
    r = await call('POST', '/api/update/settings', { dailyCheck: false })
    cfg = JSON.parse(readFileSync(join(dir, 'config.json'), 'utf8'))
    assert.deepEqual([r.json.dailyCheck, cfg.updateCheck], [false, false])
    assert.equal((await call('POST', '/api/update/settings', { dailyCheck: 'yes' })).status, 400)
    // Update: runs "habiff-rume update --job-file" detached and reports progress.
    r = await call('POST', '/api/update/run', {})
    assert.equal(r.status, 202)
    assert.equal(spawned.length, 1)
    assert.ok(spawned[0].args.includes('update') && spawned[0].args.includes('--job-file'))
    assert.equal(spawned[0].opts.detached, true)
    assert.equal(r.json.job.state, 'running')
    assert.equal((await call('POST', '/api/update/run', {})).status, 409)
    // The updater's progress shows up in the panel.
    const writer = jobWriter(join(dir, 'update-job.json'))
    writer.start({ from: '0.3.0' })
    writer.step('Stopping Rume')
    writer.finish({ ok: false, rolledBack: true, reason: 'doctor reported a failure', backup: '/b' })
    r = await call('GET', '/api/update')
    assert.equal(r.json.job.state, 'failed')
    assert.equal(r.json.job.steps[0].text, 'Stopping Rume')
    // Agents cannot see or drive updates.
    assert.equal((await call('POST', '/api/update/run', {}, 'agent-upd-0123456789')).status, 403)
    assert.equal((await call('POST', '/api/update/check', {}, 'agent-upd-0123456789')).status, 403)
  } finally {
    await server.close()
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a stale running job is reported as failed so the Update button comes back', () => {
  const dir = mkdtempSync(join(tmpdir(), 'rume-upd-job-'))
  try {
    let t = 0
    const w = jobWriter(join(dir, 'update-job.json'), { now: () => t })
    w.start()
    assert.equal(readUpdateJob(dir, 1000).state, 'running')
    assert.equal(readUpdateJob(dir, 21 * 60 * 1000).state, 'failed')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

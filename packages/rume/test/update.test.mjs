// Tests for "habiff-rume update" and the owner-room update notice.
import assert from 'node:assert/strict'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import { cachedUpdateCheck, compareVersions, detectInstall, installPlan, pickAsset, runUpdate } from '../src/update.mjs'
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

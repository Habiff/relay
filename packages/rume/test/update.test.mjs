// Tests for "habiff-rume update" and the owner-room update notice.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import test from 'node:test'
import {
  backupFiles,
  cachedUpdateCheck,
  compareVersions,
  defaultDownload,
  detectInstall,
  detectPackageManager,
  installPlan,
  jobWriter,
  npmLauncherPath,
  parseSha256Sums,
  pickAsset,
  readUpdateJob,
  runUpdate,
  verifyFileSha256,
} from '../src/update.mjs'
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
const LINUX_ASSETS = [
  { name: 'Rume-0.3.0-linux-x64.deb', browser_download_url: 'https://dl/rume.deb' },
  { name: 'Rume-0.3.0-linux-x64.rpm', browser_download_url: 'https://dl/rume.rpm' },
  { name: 'Rume-0.3.0-linux-x64.AppImage', browser_download_url: 'https://dl/rume.AppImage' },
  { name: 'habiff-rume.tgz', browser_download_url: 'https://dl/habiff-rume.tgz' },
]
const sha256 = (text) => createHash('sha256').update(text).digest('hex')
// Tests that exercise install/rollback after verification use this explicit
// checksum hook; release-verification tests use real digest/SHA256SUMS checks.
const NO_VERIFY = { verify: () => true, checksum: '0'.repeat(64) }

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
  assert.deepEqual(installPlan({ kind: 'native', platform: 'darwin', source: '/t/Rume.pkg' })[0], { command: 'installer', args: ['-pkg', '/t/Rume.pkg', '-target', '/'] })
  assert.deepEqual(installPlan({ kind: 'npm', platform: 'linux', source: '/t/habiff-rume.tgz' })[0], { command: 'npm', args: ['install', '-g', '/t/habiff-rume.tgz'] })
  assert.deepEqual(
    installPlan({ kind: 'npm', platform: 'linux', source: '/t/habiff-rume.tgz', npmPrefix: '/opt/rume/npm' })[0],
    { command: 'npm', args: ['install', '-g', '--prefix', '/opt/rume/npm', '/t/habiff-rume.tgz'] },
  )
  assert.equal(npmLauncherPath({ prefix: '/opt/rume/npm', platform: 'linux' }), '/opt/rume/npm/bin/habiff-rume')
  assert.equal(npmLauncherPath({ prefix: 'C:/rume/npm', platform: 'win32' }), 'C:/rume/npm/habiff-rume.cmd')
  assert.equal(installPlan({ kind: 'source', source: 'C:/x/reach.bundle', root: '/r' })[0].args[2], 'fetch')
  assert.throws(() => installPlan({ kind: 'native', platform: 'darwin', source: '/t/Rume.dmg' }), /need a \.pkg/)
  assert.throws(() => installPlan({ kind: 'native', platform: 'linux', source: '/t/habiff-rume.tgz' }), /need a \.deb or \.rpm/)
})

test('linux package selection follows the detected distro and never guesses for an unknown one', () => {
  const deb = detectPackageManager({ platform: 'linux', osRelease: 'ID=ubuntu\nID_LIKE=debian\n' })
  const rpm = detectPackageManager({ platform: 'linux', osRelease: 'ID=fedora\nID_LIKE="rhel centos fedora"\n' })
  const suse = detectPackageManager({ platform: 'linux', osRelease: 'ID=opensuse-tumbleweed\nID_LIKE="opensuse suse"\n' })
  assert.equal(deb, 'deb')
  assert.equal(rpm, 'rpm')
  assert.equal(suse, 'zypper')
  assert.equal(detectPackageManager({ platform: 'linux', osRelease: 'ID=arch\n' }), null)
  assert.equal(pickAsset(LINUX_ASSETS, { kind: 'native', platform: 'linux', packageManager: 'deb' }).name, 'Rume-0.3.0-linux-x64.deb')
  assert.equal(pickAsset(LINUX_ASSETS, { kind: 'native', platform: 'linux', packageManager: 'rpm' }).name, 'Rume-0.3.0-linux-x64.rpm')
  assert.equal(pickAsset(LINUX_ASSETS, { kind: 'native', platform: 'linux', packageManager: 'zypper' }).name, 'Rume-0.3.0-linux-x64.rpm')
  // Unknown package manager: no .deb guess, so the caller must choose.
  assert.equal(pickAsset(LINUX_ASSETS, { kind: 'native', platform: 'linux', packageManager: null }), null)
  // A known distro never falls back to the other package format.
  assert.equal(pickAsset([LINUX_ASSETS[0], LINUX_ASSETS[2]], { kind: 'native', platform: 'linux', packageManager: 'rpm' }), null)
  assert.equal(pickAsset(LINUX_ASSETS, { kind: 'native', platform: 'linux' }), null)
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

test('update backs up wake.json, verifies, stops, installs the npm package, restarts and passes doctor', async () => {
  const dir = home()
  writeFileSync(join(dir, 'wake.json'), JSON.stringify({ agent: 'wake me' }))
  const steps = []
  const payload = 'verified npm package'
  const digest = `sha256:${sha256(payload)}`
  const pkg = join(dir, 'habiff-rume.tgz')
  writeFileSync(pkg, payload)
  try {
    const r = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
      binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
      deps: {
        fetchImpl: release('0.3.0', [{ name: 'habiff-rume.tgz', browser_download_url: 'https://dl/habiff-rume.tgz', digest }]),
        download: async (url) => { steps.push(`download ${url}`); return pkg },
        run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
        stop: async () => steps.push('stop'),
        start: async () => steps.push('start'),
        doctor: async () => (steps.push('doctor'), 0),
      },
    })
    assert.equal(r.updated, true)
    assert.deepEqual(steps, ['download https://dl/habiff-rume.tgz', 'stop', `npm install -g ${pkg}`, 'start', 'doctor'])
    assert.ok(existsSync(join(r.backup, 'config.json')))
    assert.match(readFileSync(join(r.backup, 'rume-data.json'), 'utf8'), /keep me/)
    assert.match(readFileSync(join(r.backup, 'wake.json'), 'utf8'), /wake me/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('checksum verification fails closed on a mismatched download or missing metadata', async () => {
  for (const mode of ['mismatch', 'missing']) {
    const dir = home()
    const pkg = join(dir, 'habiff-rume.tgz')
    writeFileSync(pkg, 'new package bytes')
    const steps = []
    try {
      const asset = mode === 'missing'
        ? { name: 'habiff-rume.tgz', browser_download_url: 'https://dl/habiff-rume.tgz' }
        : { name: 'habiff-rume.tgz', browser_download_url: 'https://dl/habiff-rume.tgz', digest: `sha256:${'0'.repeat(64)}` }
      await assert.rejects(
        runUpdate({
          home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
          binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
          deps: {
            fetchImpl: release('0.3.0', [asset]),
            download: async () => pkg,
            run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
            stop: async () => steps.push('stop'),
            start: async () => steps.push('start'),
            doctor: async () => 0,
          },
        }),
        mode === 'mismatch' ? /SHA-256 mismatch/ : /no SHA-256 digest/,
      )
      assert.deepEqual(steps, [], 'nothing is installed or stopped when verification fails')
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  }
})

test('SHA256SUMS is used when the release asset has no digest', async () => {
  const dir = home()
  const payload = 'from the sums file'
  const pkg = join(dir, 'habiff-rume.tgz')
  writeFileSync(pkg, payload)
  const asset = { name: 'habiff-rume.tgz', browser_download_url: 'https://dl/habiff-rume.tgz' }
  try {
    const r = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
      binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
      deps: {
        fetchImpl: release('0.3.0', [asset, { name: 'SHA256SUMS', browser_download_url: 'https://dl/SHA256SUMS' }]),
        download: async () => pkg,
        fetchText: async () => `${sha256(payload)}  habiff-rume.tgz\n`,
        run: () => ({ code: 0, out: '' }),
        stop: async () => {},
        start: async () => {},
        doctor: async () => 0,
      },
    })
    assert.equal(r.updated, true)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('native update verification failure stops before install', async () => {
  const dir = home()
  const setup = join(dir, 'Rume-0.3.0-windows-x64-setup.exe')
  writeFileSync(setup, 'not really an installer')
  const steps = []
  try {
    await assert.rejects(
      runUpdate({
        home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'win32',
        binPath: 'C:/Users/V/AppData/Local/Programs/Rume/app/bin/habiff-rume.mjs',
        deps: {
          fetchImpl: release('0.3.0', [{ ...ASSETS[0], digest: `sha256:${'1'.repeat(64)}` }]),
          download: async () => setup,
          run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
          stop: async () => steps.push('stop'),
          start: async () => steps.push('start'),
          doctor: async () => 0,
        },
      }),
      /SHA-256 mismatch/,
    )
    assert.deepEqual(steps, [])
    assert.equal(existsSync(join(dir, 'backups')), false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a failed doctor rolls back npm, preserves new writes by default, and restarts', async () => {
  const dir = home()
  const steps = []
  try {
    const r = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
      binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
      deps: {
        fetchImpl: release('0.3.0', ASSETS),
        download: async () => '/tmp/habiff-rume.tgz',
        ...NO_VERIFY,
        run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
        stop: async () => {
          steps.push('stop')
          writeFileSync(join(dir, 'rume-data.json'), 'written by the new version')
        },
        start: async () => steps.push('start'),
        doctor: async () => 1,
      },
    })
    assert.equal(r.rolledBack, true)
    assert.equal(r.dataRestored, false)
    assert.ok(steps.includes('npm install -g https://github.com/Habiff/rume/releases/download/v0.2.0/habiff-rume.tgz'))
    assert.equal(steps.filter((s) => s === 'start').length, 2)
    assert.match(readFileSync(join(dir, 'rume-data.json'), 'utf8'), /written by the new version/)
    assert.match(readFileSync(join(r.backup, 'rume-data.json'), 'utf8'), /keep me/)
    assert.match(readFileSync(join(r.postFailure, 'rume-data.json'), 'utf8'), /written by the new version/)
    assert.equal(r.recovery, undefined)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('explicit restoreData restores pre-update files after preserving the failed writes', async () => {
  const dir = home()
  try {
    const r = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
      binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
      deps: {
        fetchImpl: release('0.3.0', ASSETS),
        download: async () => '/tmp/habiff-rume.tgz',
        ...NO_VERIFY,
        restoreData: true,
        run: () => ({ code: 0, out: '' }),
        stop: async () => writeFileSync(join(dir, 'rume-data.json'), 'written by the new version'),
        start: async () => {},
        doctor: async () => 1,
      },
    })
    assert.equal(r.rolledBack, true)
    assert.equal(r.dataRestored, true)
    assert.match(readFileSync(join(dir, 'rume-data.json'), 'utf8'), /keep me/)
    assert.match(readFileSync(join(r.postFailure, 'rume-data.json'), 'utf8'), /written by the new version/)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('native rollback never claims success and gives manual recovery', async () => {
  const dir = home()
  const steps = []
  try {
    const r = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'win32',
      binPath: 'C:/Users/V/AppData/Local/Programs/Rume/app/bin/habiff-rume.mjs',
      deps: {
        fetchImpl: release('0.3.0', ASSETS),
        download: async () => 'C:/t/setup.exe',
        ...NO_VERIFY,
        run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
        stop: async () => {},
        start: async () => { steps.push('start') },
        doctor: async () => 1,
      },
    })
    assert.equal(r.rolledBack, false)
    assert.equal(r.updated, false)
    assert.equal(r.dataRestored, false)
    assert.match(r.reason, /previous installer is not tracked/)
    assert.match(r.recovery, /Reinstall the previous Rume package manually/)
    assert.ok(existsSync(join(r.backup, 'rume-data.json')))
    assert.ok(existsSync(join(r.postFailure, 'rume-data.json')))
    assert.deepEqual(steps, ['C:/t/setup.exe /VERYSILENT /SUPPRESSMSGBOXES /NORESTART /CURRENTUSER', 'start'], 'native rollback never reruns an installer or reports a restart as a rollback')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('a failed install step reports rollback failure honestly; up-to-date does nothing', async () => {
  const dir = home()
  try {
    const failing = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
      binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
      deps: {
        fetchImpl: release('0.3.0', ASSETS),
        download: async () => '/tmp/habiff-rume.tgz',
        ...NO_VERIFY,
        run: () => ({ code: 5, out: '' }),
        stop: async () => {},
        start: async () => {},
        doctor: async () => 0,
      },
    })
    assert.equal(failing.rolledBack, false)
    assert.match(failing.reason, /exited 5/)
    assert.match(failing.reason, /Rollback failed/)
    assert.match(failing.recovery, /Reinstall the previous npm package/)
    const same = await runUpdate({ home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.3.0', binPath: '/usr/lib/node_modules/habiff-rume/bin/x.mjs', deps: { fetchImpl: release('0.3.0', ASSETS), stop: () => assert.fail() } })
    assert.equal(same.updated, false)
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('--from tgz selects npm even from a native install, and native never receives a tarball', async () => {
  const dir = home()
  const steps = []
  try {
    const r = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'win32',
      binPath: 'C:/Users/V/AppData/Local/Programs/Rume/app/bin/habiff-rume.mjs',
      from: 'C:/downloads/habiff-rume-0.3.0.tgz',
      env: { HABIFF_RUME_NPM_PREFIX: 'C:/rume/npm' },
      deps: {
        verify: () => true,
        checksum: '0'.repeat(64),
        run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
        stop: async () => {},
        start: async () => {},
        doctor: async () => 0,
      },
    })
    assert.equal(r.updated, true)
    assert.equal(r.kind, 'npm')
    assert.equal(r.fromKind, 'native')
    assert.deepEqual(steps, ['npm.cmd install -g --prefix C:/rume/npm C:/downloads/habiff-rume-0.3.0.tgz'])
    assert.equal(r.targetLauncher, npmLauncherPath({ prefix: 'C:/rume/npm', platform: 'win32' }))
    assert.equal(r.targetVersion, null)
    assert.ok(!steps.some((s) => /setup\.exe|\.tgz.*VERYSILENT/i.test(s)))
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('--from fails closed without a valid checksum and does not stop or install', async () => {
  const dir = home()
  const steps = []
  try {
    await assert.rejects(
      runUpdate({
        home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
        binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
        from: '/tmp/habiff-rume.tgz',
        deps: {
          run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
          stop: async () => steps.push('stop'),
          start: async () => steps.push('start'),
          doctor: async () => 0,
        },
      }),
      /valid --checksum SHA-256 is required/,
    )
    assert.deepEqual(steps, [])
    assert.equal(existsSync(join(dir, 'backups')), false)
    await assert.rejects(
      runUpdate({
        home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
        binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
        from: '/tmp/habiff-rume.tgz',
        deps: { checksum: 'not-a-hash', stop: async () => steps.push('stop') },
      }),
      /valid --checksum SHA-256 is required/,
    )
    assert.deepEqual(steps, [])
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('npm update install and rollback both use the configured prefix and return the target launcher', async () => {
  const dir = home()
  const steps = []
  try {
    const r = await runUpdate({
      home: dir, dataFile: join(dir, 'rume-data.json'), current: '0.2.0', platform: 'linux',
      binPath: '/usr/lib/node_modules/habiff-rume/bin/habiff-rume.mjs',
      env: { HABIFF_RUME_NPM_PREFIX: '/opt/rume/npm' },
      deps: {
        fetchImpl: release('0.3.0', ASSETS),
        download: async () => '/tmp/habiff-rume.tgz',
        ...NO_VERIFY,
        run: (cmd, args) => { steps.push(`${cmd} ${args.join(' ')}`); return { code: 0, out: '' } },
        stop: async () => {},
        start: async () => {},
        doctor: async () => 1,
      },
    })
    assert.equal(r.rolledBack, true)
    assert.equal(r.targetLauncher, '/opt/rume/npm/bin/habiff-rume')
    assert.equal(r.targetVersion, '0.3.0')
    const installs = steps.filter((s) => s.startsWith('npm install'))
    assert.ok(installs.length >= 2)
    for (const command of installs) assert.match(command, /--prefix \/opt\/rume\/npm/)
    assert.ok(installs.some((s) => s.includes('/v0.2.0/habiff-rume.tgz')), 'rollback uses the same prefix')
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('checksum helpers parse common formats and downloads are bounded', async () => {
  assert.equal(parseSha256Sums(`${'a'.repeat(64)}  habiff-rume.tgz\n`)['habiff-rume.tgz'], 'a'.repeat(64))
  assert.equal(parseSha256Sums(`SHA256 (Rume.pkg) = ${'b'.repeat(64)}\n`)['Rume.pkg'], 'b'.repeat(64))
  const dir = mkdtempSync(join(tmpdir(), 'rume-upd-sum-'))
  const file = join(dir, 'asset.bin')
  const payload = 'checksum me'
  writeFileSync(file, payload)
  try {
    assert.deepEqual(verifyFileSha256(file, sha256(payload)), { algorithm: 'sha256', expected: sha256(payload), actual: sha256(payload) })
    assert.throws(() => verifyFileSha256(file, '0'.repeat(64)), /SHA-256 mismatch/)
    await assert.rejects(
      defaultDownload('https://dl/huge.bin', async () => ({ ok: true, arrayBuffer: async () => new Uint8Array(100).buffer }), { maxBytes: 10 }),
      /too large|exceeded/,
    )
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('backup helper includes wake.json', () => {
  const dir = home()
  writeFileSync(join(dir, 'wake.json'), '{"agent":"wake me"}')
  try {
    const backup = backupFiles({ home: dir, dataFile: join(dir, 'rume-data.json'), now: new Date('2026-01-02T03:04:05Z') })
    assert.match(readFileSync(join(backup.dir, 'wake.json'), 'utf8'), /wake me/)
    assert.deepEqual(backup.saved.map((s) => s.from).sort(), [join(dir, 'config.json'), join(dir, 'rume-data.json'), join(dir, 'wake.json')].sort())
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
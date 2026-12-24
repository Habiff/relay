// Self-update for Rume: check the latest GitHub release, back up, stop,
// install, restart on the same host and port, run doctor, roll back on failure.
// Every side effect goes through `deps` so the flow is testable.
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { closeSync, copyFileSync, existsSync, mkdirSync, openSync, readFileSync, rmSync, writeFileSync, writeSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { basename, dirname, join, resolve, sep } from 'node:path'
import { childProcessEnv } from './backends.mjs'

export const REPO = 'Habiff/rume'
export const RELEASES_API = `https://api.github.com/repos/${REPO}/releases/latest`
export const CHECK_INTERVAL_MS = 24 * 60 * 60 * 1000

export function parseVersion(v) {
  const m = /^v?(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?/.exec(String(v || '').trim())
  if (!m) return null
  return { major: +m[1], minor: +m[2], patch: +m[3], pre: m[4] || '' }
}

/** -1, 0, 1. A pre-release sorts below its release. */
export function compareVersions(a, b) {
  const x = parseVersion(a)
  const y = parseVersion(b)
  if (!x || !y) return 0
  for (const k of ['major', 'minor', 'patch']) if (x[k] !== y[k]) return x[k] < y[k] ? -1 : 1
  if (x.pre === y.pre) return 0
  if (!x.pre) return 1
  if (!y.pre) return -1
  return x.pre < y.pre ? -1 : 1
}

/** Which kind of install is this code running from? */
export function detectInstall({ binPath, env = process.env, platform = process.platform, exists = existsSync } = {}) {
  const p = resolve(String(binPath || ''))
  const launcher = env.HABIFF_RUME_LAUNCHER || ''
  const native =
    (launcher && exists(launcher)) ||
    /[\\/]Programs[\\/]Rume[\\/]/i.test(p) ||
    /Rume\.app[\\/]/.test(p) ||
    /[\\/]opt[\\/]rume[\\/]/i.test(p)
  if (native) return { kind: 'native', platform }
  if (p.split(sep).includes('node_modules') || /[\\/]node_modules[\\/]habiff-rume[\\/]/.test(p)) return { kind: 'npm', platform }
  // packages/rume/bin/habiff-rume.mjs inside a git checkout
  const root = resolve(dirname(p), '..', '..', '..')
  if (exists(join(root, '.git'))) return { kind: 'source', platform, root }
  return { kind: 'unknown', platform }
}

export function detectPackageManager({ platform = process.platform, exists = existsSync, readFile = readFileSync, osRelease } = {}) {
  if (platform !== 'linux') return null
  let text = osRelease
  if (text === undefined || text === null) {
    try {
      if (!exists('/etc/os-release')) return null
      text = readFile('/etc/os-release', 'utf8')
    } catch {
      return null
    }
  }
  const fields = {}
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^(ID|ID_LIKE)=(.*)$/.exec(line.trim())
    if (m) fields[m[1]] = m[2].replace(/^["']|["']$/g, '').toLowerCase()
  }
  const ids = `${fields.ID || ''} ${fields.ID_LIKE || ''}`
  if (/(^|\s)(debian|ubuntu|linuxmint|pop|elementary|zorin|kali|raspbian)(\s|$)/.test(ids)) return 'deb'
  if (/(^|\s)(suse|opensuse|sles)(\s|$)/.test(ids)) return 'zypper'
  if (/(^|\s)(fedora|rhel|centos|rocky|almalinux|ol|amzn|mageia)(\s|$)/.test(ids)) return 'rpm'
  return null
}

export function pickAsset(assets = [], { kind, platform = process.platform, arch = process.arch, packageManager = null } = {}) {
  const names = assets.map((a) => a.name)
  const find = (re) => assets.find((a) => re.test(a.name)) || null
  if (kind === 'npm') return find(/^habiff-rume.*\.tgz$/i)
  if (kind !== 'native') return null
  if (platform === 'win32') return find(/windows-x64-setup\.exe$/i)
  if (platform === 'darwin') return find(new RegExp(`macos.*(${arch === 'arm64' ? 'arm64' : 'x64'}|universal).*\\.(pkg|dmg)$`, 'i')) || find(/macos.*\.(pkg|dmg)$/i)
  if (platform === 'linux') {
    if (packageManager === 'deb') return find(/\.deb$/i)
    if (packageManager === 'rpm' || packageManager === 'zypper') return find(/\.rpm$/i)
    // Unknown distro/package manager: do not guess .deb; let the caller choose.
    return null
  }
  void names
  return null
}

export async function fetchLatestRelease({ fetchImpl = fetch, timeoutMs = 8000 } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  try {
    const res = await fetchImpl(RELEASES_API, {
      headers: { Accept: 'application/vnd.github+json', 'User-Agent': 'habiff-rume-updater' },
      signal: controller.signal,
    })
    if (!res.ok) throw new Error(`GitHub answered ${res.status}`)
    const json = await res.json()
    return {
      version: String(json.tag_name || '').replace(/^v/, ''),
      tag: json.tag_name,
      url: json.html_url,
      assets: (json.assets || []).map((a) => ({ name: a.name, url: a.browser_download_url, digest: typeof a.digest === 'string' ? a.digest : null })),
    }
  } finally {
    clearTimeout(timer)
  }
}

/** Cached once-a-day check used by the owner room. Never throws. */
export async function cachedUpdateCheck({ home, current, fetchImpl = fetch, now = Date.now(), enabled = true, force = false } = {}) {
  if (!enabled) return { enabled: false, current }
  const file = join(home, 'update-check.json')
  let cache = null
  try {
    cache = JSON.parse(readFileSync(file, 'utf8'))
  } catch {
    cache = null
  }
  if (!force && cache && now - Number(cache.checkedAtMs || 0) < CHECK_INTERVAL_MS) {
    return { enabled: true, current, latest: cache.latest || null, url: cache.url || null, checkedAt: cache.checkedAt, available: !!cache.latest && compareVersions(cache.latest, current) > 0 }
  }
  try {
    const rel = await fetchLatestRelease({ fetchImpl })
    cache = { latest: rel.version, url: rel.url, checkedAtMs: now, checkedAt: new Date(now).toISOString() }
  } catch (error) {
    cache = { ...(cache || {}), checkedAtMs: now, checkedAt: new Date(now).toISOString(), error: String(error?.message || error) }
  }
  try {
    mkdirSync(home, { recursive: true })
    writeFileSync(file, JSON.stringify(cache, null, 2) + '\n')
  } catch {
    // Cache is best effort.
  }
  return { enabled: true, current, latest: cache.latest || null, url: cache.url || null, checkedAt: cache.checkedAt, error: cache.error || null, available: !!cache.latest && compareVersions(cache.latest, current) > 0 }
}

/** Last time Rume checked, from the cache, without going to GitHub. */
export function readUpdateCache(home) {
  try {
    return JSON.parse(readFileSync(join(home, 'update-check.json'), 'utf8'))
  } catch {
    return null
  }
}

// --- Update job (the owner room's Update button) -------------------------
// The update runs in its own detached "habiff-rume update" process, because
// it stops and restarts the server. That process writes its progress here and
// the restarted server reads it back for the Settings panel.
export const JOB_FILE = 'update-job.json'
export const JOB_STALE_MS = 20 * 60 * 1000

export function readUpdateJob(home, now = Date.now()) {
  let job
  try {
    job = JSON.parse(readFileSync(join(home, JOB_FILE), 'utf8'))
  } catch {
    return null
  }
  if (job && job.state === 'running' && now - Date.parse(job.updatedAt || job.startedAt || 0) > JOB_STALE_MS) {
    job = { ...job, state: 'failed', result: { ok: false, reason: 'The update stopped reporting progress.' } }
  }
  return job
}

/** A small progress log: start(), step(text), finish(result). Never throws. */
export function jobWriter(file, { now = () => Date.now() } = {}) {
  let job = null
  const save = () => {
    try {
      mkdirSync(dirname(file), { recursive: true })
      writeFileSync(file, JSON.stringify(job, null, 2) + '\n')
    } catch {
      // Progress is best effort; the CLI result still prints.
    }
  }
  return {
    start(extra = {}) {
      const at = new Date(now()).toISOString()
      job = { state: 'running', startedAt: at, updatedAt: at, steps: [], result: null, ...extra }
      save()
      return job
    },
    step(text) {
      if (!job) this.start()
      const at = new Date(now()).toISOString()
      job.steps.push({ at, text: String(text).slice(0, 400) })
      job.updatedAt = at
      save()
    },
    finish(result) {
      if (!job) this.start()
      job.state = result?.ok ? (result.updated ? 'done' : 'up-to-date') : 'failed'
      job.result = result
      job.updatedAt = new Date(now()).toISOString()
      save()
      return job
    },
  }
}

/** Short git commit of a source checkout, or a commit baked into the package. */
export function buildCommit({ binPath, env = process.env, run } = {}) {
  if (env.HABIFF_RUME_COMMIT) return String(env.HABIFF_RUME_COMMIT).slice(0, 12)
  try {
    const baked = JSON.parse(readFileSync(resolve(dirname(String(binPath || '')), '..', 'build.json'), 'utf8'))
    if (baked?.commit) return String(baked.commit).slice(0, 12)
  } catch {
    // No baked build info.
  }
  const install = detectInstall({ binPath, env })
  if (install.kind !== 'source') return null
  const r = (run || defaultRun)('git', ['-C', install.root, 'rev-parse', '--short', 'HEAD'])
  return r.code === 0 ? r.out.trim().split(/\s+/)[0] || null : null
}

export function backupFiles({ home, dataFile, now = new Date() }) {
  const stamp = now.toISOString().replace(/[:.]/g, '-')
  const dir = join(home, 'backups', `update-${stamp}`)
  mkdirSync(dir, { recursive: true })
  const saved = []
  for (const file of [join(home, 'config.json'), dataFile, join(home, 'wake.json')]) {
    if (file && existsSync(file)) {
      const name = file.endsWith('config.json') ? 'config.json' : file.endsWith('wake.json') ? 'wake.json' : 'rume-data.json'
      const target = join(dir, name)
      copyFileSync(file, target)
      saved.push({ from: file, to: target })
    }
  }
  return { dir, saved }
}

export function restoreFiles(backup, files = null) {
  let restored = 0
  for (const { from, to } of backup.saved) {
    if (files && !files.includes(from)) continue
    copyFileSync(to, from)
    restored++
  }
  return restored
}

/** Copy the failed version's current files before any explicit restore. */
export function preservePostFailure({ home, dataFile, backup }) {
  const dir = join(backup.dir, 'post-failure')
  mkdirSync(dir, { recursive: true })
  const saved = []
  for (const file of [join(home, 'config.json'), dataFile, join(home, 'wake.json')]) {
    if (file && existsSync(file)) {
      const name = file.endsWith('config.json') ? 'config.json' : file.endsWith('wake.json') ? 'wake.json' : 'rume-data.json'
      const target = join(dir, name)
      copyFileSync(file, target)
      saved.push({ from: file, to: target })
    }
  }
  return { dir, saved }
}

/** Absolute launcher/command an npm --prefix install creates. */
export function npmLauncherPath({ prefix, platform = process.platform } = {}) {
  const raw = String(prefix || '')
  if (platform === 'win32') {
    const sep = raw.includes('\\') && !raw.includes('/') ? '\\' : '/'
    return `${raw.replace(/[\\/]+$/, '')}${sep}habiff-rume.cmd`
  }
  return `${raw.replace(/\/+$/, '')}/bin/habiff-rume`
}

/** The install command for one kind and source. Pure, for tests and --dry-run. */
export function installPlan({ kind, platform = process.platform, source, root, packageManager = null, npmPrefix = '' }) {
  const has = (ext) => new RegExp(`\\.${ext}(?:$|[?#])`, 'i').test(String(source))
  if (kind === 'npm') {
    if (!has('tgz')) throw new Error(`npm installs need a .tgz package, not ${source}.`)
    const args = ['install', '-g']
    if (npmPrefix) args.push('--prefix', npmPrefix)
    args.push(source)
    return [{ command: platform === 'win32' ? 'npm.cmd' : 'npm', args }]
  }
  if (kind === 'native') {
    if (platform === 'win32') {
      if (!has('exe')) throw new Error(`Native Windows updates need a .exe installer, not ${source}.`)
      return [{ command: source, args: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER'] }]
    }
    if (platform === 'darwin') {
      if (!has('pkg')) throw new Error(`Native macOS updates need a .pkg installer, not ${source}.`)
      // The package installs /Applications/Rume.app. Target / to match that
      // location; installer(8) will report the error when run without admin
      // rights. Do not silently elevate with sudo.
      return [{ command: 'installer', args: ['-pkg', source, '-target', '/'] }]
    }
    if (platform === 'linux' && has('deb')) return [{ command: 'pkexec', args: ['apt-get', 'install', '-y', source] }]
    if (platform === 'linux' && has('rpm') && packageManager === 'zypper') {
      return [{ command: 'pkexec', args: ['zypper', '--non-interactive', 'install', source] }]
    }
    if (platform === 'linux' && has('rpm')) {
      return [{ command: 'pkexec', args: ['dnf', 'install', '-y', source] }]
    }
    if (platform === 'linux') throw new Error(`Native Linux updates need a .deb or .rpm package, not ${source}.`)
    throw new Error(`Rume cannot install ${source} by itself on ${platform}. Install it by hand, then run "habiff-rume start".`)
  }
  if (kind === 'source') {
    if (/\.(?:exe|pkg|dmg|deb|rpm|tgz)(?:$|[?#])/i.test(String(source))) {
      throw new Error(`Source updates need a git branch or a .bundle file, not ${source}.`)
    }
    if (has('bundle')) {
      return [
        { command: 'git', args: ['-C', root, 'fetch', source, '+refs/heads/*:refs/remotes/rume-update/*'] },
        { command: 'git', args: ['-C', root, 'checkout', '--detach', 'FETCH_HEAD'] },
      ]
    }
    return [
      { command: 'git', args: ['-C', root, 'fetch', 'origin', source] },
      { command: 'git', args: ['-C', root, 'checkout', '--detach', 'FETCH_HEAD'] },
    ]
  }
  throw new Error('Rume could not tell how it was installed. Reinstall from https://github.com/Habiff/rume/releases.')
}

function defaultRun(command, args) {
  const r = spawnSync(command, args, {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 10 * 60 * 1000,
    env: childProcessEnv(process.env),
    shell: false,
  })
  return { code: r.status ?? 1, out: `${r.stdout || ''}${r.stderr || ''}`.slice(-2000), error: r.error?.message }
}

export const MAX_DOWNLOAD_BYTES = 256 * 1024 * 1024
export const MAX_CHECKSUM_BYTES = 1024 * 1024

export async function defaultDownload(url, fetchImpl = fetch, { timeoutMs = 120000, maxBytes = MAX_DOWNLOAD_BYTES } = {}) {
  const controller = new AbortController()
  const timer = setTimeout(() => controller.abort(), timeoutMs)
  let file = null
  let fd = null
  try {
    let res
    try {
      res = await fetchImpl(url, { headers: { 'User-Agent': 'habiff-rume-updater' }, signal: controller.signal })
    } catch (error) {
      throw new Error(`Download failed: ${url}: ${error?.message || error}`)
    }
    if (!res.ok) throw new Error(`Download failed: ${res.status} ${url}`)
    const length = Number(res.headers?.get?.('content-length') || 0)
    if (Number.isFinite(length) && length > maxBytes) {
      throw new Error(`Download is too large (${length} bytes; limit ${maxBytes}): ${url}`)
    }
    const name = basename(String(url).split(/[?#]/)[0]) || 'asset'
    file = join(tmpdir(), `rume-update-${process.pid}-${Date.now()}-${name}`)
    if (res.body && typeof res.body.getReader === 'function') {
      const reader = res.body.getReader()
      fd = openSync(file, 'w')
      let total = 0
      while (true) {
        const { done, value } = await reader.read()
        if (done) break
        const chunk = Buffer.from(value)
        total += chunk.length
        if (total > maxBytes) {
          try { await reader.cancel() } catch { /* Stop the body. */ }
          throw new Error(`Download exceeded ${maxBytes} bytes: ${url}`)
        }
        writeSync(fd, chunk, 0, chunk.length)
      }
      closeSync(fd)
      fd = null
    } else if (typeof res.arrayBuffer === 'function') {
      const body = Buffer.from(await res.arrayBuffer())
      if (body.length > maxBytes) throw new Error(`Download exceeded ${maxBytes} bytes: ${url}`)
      writeFileSync(file, body)
    } else if (typeof res.text === 'function') {
      const body = await res.text()
      if (Buffer.byteLength(body) > maxBytes) throw new Error(`Download exceeded ${maxBytes} bytes: ${url}`)
      writeFileSync(file, body)
    } else {
      throw new Error(`Download returned no readable body: ${url}`)
    }
    return file
  } catch (error) {
    if (fd !== null) {
      try { closeSync(fd) } catch { /* Already closed. */ }
    }
    if (file) {
      try { rmSync(file, { force: true }) } catch { /* Best effort cleanup. */ }
    }
    if (error?.name === 'AbortError') throw new Error(`Download timed out: ${url}`)
    throw error
  } finally {
    clearTimeout(timer)
  }
}

export function normalizeSha256(value) {
  const text = String(value || '').trim()
  let m = /^sha256:([a-f0-9]{64})$/i.exec(text)
  if (m) return m[1].toLowerCase()
  if (/^[a-f0-9]{64}$/i.test(text)) return text.toLowerCase()
  return null
}

export function parseSha256Sums(text) {
  const sums = {}
  for (const line of String(text || '').split(/\r?\n/)) {
    let m = /^([a-f0-9]{64})\s+\*?(.+?)\s*$/i.exec(line.trim())
    if (m) {
      sums[basename(m[2])] = m[1].toLowerCase()
      continue
    }
    m = /^SHA256\s*\((.+?)\)\s*=\s*([a-f0-9]{64})$/i.exec(line.trim())
    if (m) sums[basename(m[1])] = m[2].toLowerCase()
  }
  return sums
}

export function verifyFileSha256(file, checksum) {
  const expected = normalizeSha256(checksum)
  if (!expected) throw new Error(`No valid SHA-256 checksum was provided for ${basename(file)}.`)
  let actual
  try {
    actual = createHash('sha256').update(readFileSync(file)).digest('hex')
  } catch (error) {
    throw new Error(`Could not read downloaded package ${file}: ${error?.message || error}`)
  }
  if (actual !== expected) {
    throw new Error(`SHA-256 mismatch for ${basename(file)}: expected ${expected}, got ${actual}. The download will not be installed.`)
  }
  return { algorithm: 'sha256', expected, actual }
}

async function expectedAssetChecksum({ asset, assets, fetchImpl, checksum, sha256sums, fetchText }) {
  if (checksum !== undefined && checksum !== null && checksum !== '') {
    const expected = normalizeSha256(checksum)
    if (!expected) throw new Error('The supplied checksum is not a valid SHA-256 value.')
    return expected
  }
  if (asset.digest) {
    const expected = normalizeSha256(asset.digest)
    if (!expected) throw new Error(`Release digest for ${asset.name} is not a supported SHA-256 digest.`)
    return expected
  }
  const sumsAsset = assets.find((a) => /^SHA256SUMS(?:\.txt)?$/i.test(a.name))
  if (!sumsAsset) {
    throw new Error(`Release has no SHA-256 digest for ${asset.name} and no SHA256SUMS file. Refusing to install an unverified download.`)
  }
  let text = sha256sums
  if (text === undefined || text === null) {
    const readSums = fetchText || (async (url) => {
      const file = await defaultDownload(url, fetchImpl, { timeoutMs: 10000, maxBytes: MAX_CHECKSUM_BYTES })
      try {
        return readFileSync(file, 'utf8')
      } finally {
        rmSync(file, { force: true })
      }
    })
    try {
      text = await readSums(sumsAsset.url)
    } catch (error) {
      throw new Error(`Could not read ${sumsAsset.name} to verify ${asset.name}: ${error?.message || error}`)
    }
  }
  const expected = parseSha256Sums(text)[basename(asset.name)]
  if (!expected) throw new Error(`${sumsAsset.name} has no SHA-256 entry for ${asset.name}. Refusing to install.`)
  return expected
}

async function verifyDownloadedAsset({ file, asset, assets, fetchImpl, deps }) {
  const expected = await expectedAssetChecksum({
    asset,
    assets,
    fetchImpl,
    checksum: deps.checksum,
    sha256sums: deps.sha256sums,
    fetchText: deps.fetchText,
  })
  if (typeof deps.verify === 'function') {
    // Test hook: return true only after checking `file` against `expected`.
    const ok = await deps.verify(file, expected)
    if (ok !== true) throw new Error(`Checksum verification failed for ${asset.name}.`)
  } else {
    verifyFileSha256(file, expected)
  }
  return expected
}

/**
 * Run the update. deps: { fetchImpl, run, download, verify, checksum, stop,
 * start, doctor, log, now, exists, readFile, osRelease, packageManager,
 * restoreData }. stop/start/doctor are async functions supplied by the CLI.
 * download must return the downloaded file path. restoreData defaults to
 * false so new writes are never overwritten unless explicitly requested.
 */
export async function runUpdate({ home, dataFile, current, binPath, from, check = false, env = process.env, platform = process.platform, deps = {} }) {
  const log = deps.log || (() => {})
  const run = deps.run || defaultRun
  const fetchImpl = deps.fetchImpl || fetch
  const install = detectInstall({ binPath, env, platform, exists: deps.exists || existsSync })
  let kind = install.kind
  const originalKind = kind
  let source = from || ''
  let target = null
  let packageManager = null
  if (kind === 'native' && platform === 'linux') {
    packageManager = deps.packageManager !== undefined
      ? deps.packageManager
      : detectPackageManager({ platform, exists: deps.exists || existsSync, readFile: deps.readFile || readFileSync, osRelease: deps.osRelease })
  }

  if (!from || check) {
    const rel = await fetchLatestRelease({ fetchImpl })
    target = rel.version
    const available = compareVersions(rel.version, current) > 0
    if (check) return { ok: true, check: true, current, latest: rel.version, available, kind, url: rel.url }
    if (!available) return { ok: true, updated: false, current, latest: rel.version, kind, reason: 'up-to-date' }
    const asset = pickAsset(rel.assets, { kind, platform, arch: deps.arch, packageManager })
    if (kind === 'source') source = rel.tag
    else if (!asset) throw new Error(`Release ${rel.tag} has no ${kind} package for ${platform}. Download it from ${rel.url}.`)
    else {
      const download = deps.download || defaultDownload
      source = await download(asset.url, fetchImpl)
      try {
        const expected = await verifyDownloadedAsset({ file: source, asset, assets: rel.assets, fetchImpl, deps })
        log(`Verified ${asset.name} (SHA-256 ${expected.slice(0, 12)}…)`)
      } catch (error) {
        if (source && source !== from) {
          try { rmSync(source, { force: true }) } catch { /* best effort */ }
        }
        throw error
      }
    }
  } else {
    // A .tgz is always an npm package. Choosing it on a native install is an
    // explicit migration, not something to feed to the native installer.
    if (/\.tgz(?:$|[?#])/i.test(from)) kind = 'npm'
    if (kind === 'unknown') throw new Error('Rume could not tell how it was installed, so it cannot apply --from.')
    const expected = normalizeSha256(deps.checksum)
    if (!expected) throw new Error('A valid --checksum SHA-256 is required with --from. No install was attempted.')
    if (typeof deps.verify === 'function') {
      const ok = await deps.verify(source, expected)
      if (ok !== true) throw new Error(`Checksum verification failed for ${source}.`)
    } else {
      verifyFileSha256(source, expected)
    }
  }

  const npmPrefix = deps.npmPrefix || env.HABIFF_RUME_NPM_PREFIX || ''
  const plan = installPlan({ kind, platform, source, root: install.root, packageManager, npmPrefix })
  const targetBinPath = kind === 'npm' && npmPrefix ? npmLauncherPath({ prefix: npmPrefix, platform }) : binPath
  const targetEnv = npmPrefix ? { ...env, HABIFF_RUME_NPM_PREFIX: npmPrefix } : env
  let previous = ''
  if (kind === 'source') {
    const rev = run('git', ['-C', install.root, 'rev-parse', 'HEAD'])
    if (rev.code !== 0) throw new Error(`Could not read the current source revision before update: ${rev.out || rev.error || 'git failed'}`)
    previous = String(rev.out || '').trim().split(/\s+/)[0] || ''
    if (!previous) throw new Error('Could not read the current source revision before update.')
  } else {
    previous = current
  }
  const rollbackNpm = installPlan({ kind: 'npm', platform, source: `https://github.com/${REPO}/releases/download/v${previous}/habiff-rume.tgz`, root: install.root, npmPrefix })[0]
  // The parent CLI uses this to restart the launcher just installed. A prefix
  // installed command must not be resolved from the old global PATH.
  const targetLauncher = kind === 'npm' && npmPrefix ? npmLauncherPath({ prefix: npmPrefix, platform }) : null
  const targetVersion = target || null
  const backup = backupFiles({ home, dataFile, now: deps.now ? new Date(deps.now()) : new Date() })
  log(`Backed up config, wake.json and data to ${backup.dir}`)

  await deps.stop()
  const rollback = async (why) => {
    log(`Update failed (${why}). Preserving the current data before rollback.`)
    try {
      await deps.stop()
    } catch {
      // Already stopped.
    }

    let postFailure
    try {
      postFailure = preservePostFailure({ home, dataFile, backup })
    } catch (error) {
      postFailure = { dir: null, saved: [], error: error?.message || String(error) }
    }
    const restoreRequested = deps.restoreData === true
    let dataRestored = false
    let restoreError = null
    const restore = () => {
      if (!restoreRequested || dataRestored) return
      if (postFailure.error) {
        restoreError = `Could not preserve the failed version's files, so pre-update data was not restored: ${postFailure.error}`
        return
      }
      try {
        restoreFiles(backup)
        dataRestored = backup.saved.some(({ from }) => from === dataFile)
      } catch (error) {
        restoreError = error?.message || String(error)
      }
    }
    const recovery = (extra = '') => [
      `Pre-update files are in ${backup.dir}.`,
      postFailure.dir ? `Files written by the failed version are in ${postFailure.dir}.` : '',
      restoreRequested ? (dataRestored ? 'Pre-update data was restored as requested.' : `Pre-update data was not restored${restoreError ? `: ${restoreError}` : '.'}`)
        : 'New data was left in place; restore the pre-update files only if the old version cannot read it.',
      extra,
    ].filter(Boolean).join(' ')

    if (kind === 'native') {
      restore()
      const manual = `Automatic native rollback is unavailable because the previous installer is not tracked. Reinstall the previous Rume package manually, then run "habiff-rume start". ${recovery()}`
      log(manual)
      return {
        ok: false,
        updated: false,
        rolledBack: false,
        reason: `${why}. ${manual}`,
        recovery: manual,
        backup: backup.dir,
        postFailure: postFailure.dir,
        dataRestored,
        current,
        kind,
        fromKind: originalKind,
        targetLauncher,
        targetVersion,
      }
    }

    let rollbackOk = true
    let rollbackError = ''
    if (kind === 'source' && previous) {
      const r = run('git', ['-C', install.root, 'checkout', '--detach', previous])
      if (r.code !== 0) {
        rollbackOk = false
        rollbackError = `git checkout of ${previous} exited ${r.code}`
      }
    } else if (kind === 'npm') {
      if (!previous) {
        rollbackOk = false
        rollbackError = 'The previous npm version is unknown.'
      } else {
        const r = run(rollbackNpm.command, rollbackNpm.args)
        if (r.code !== 0) {
          rollbackOk = false
          rollbackError = `npm install of ${previous} exited ${r.code}`
        }
      }
    }

    restore()
    let restarted = false
    let startError = null
    if (rollbackOk) {
      try {
        await deps.start({ binPath, env })
        restarted = true
      } catch (error) {
        startError = error?.message || String(error)
      }
    }
    const rolledBack = rollbackOk && restarted
    const result = {
      ok: false,
      updated: false,
      rolledBack,
      reason: rolledBack ? why : `${why}. Rollback failed${rollbackError ? `: ${rollbackError}` : ''}${startError ? `; restart failed: ${startError}` : ''}.`,
      backup: backup.dir,
      postFailure: postFailure.dir,
      dataRestored,
      current,
      kind,
      fromKind: originalKind,
      targetLauncher,
      targetVersion,
    }
    if (!rolledBack) result.recovery = `Reinstall the previous ${kind} package manually, then run "habiff-rume start". ${recovery()}`
    return result
  }

  for (const step of plan) {
    const r = run(step.command, step.args)
    if (r.code !== 0) return rollback(`${step.command} exited ${r.code}${r.error ? `: ${r.error}` : ''}`)
  }
  try {
    await deps.start({ binPath: targetBinPath, env: targetEnv })
  } catch (error) {
    return rollback(`restart failed: ${error?.message || error}`)
  }
  const doctorCode = await deps.doctor({ binPath: targetBinPath, env: targetEnv })
  if (doctorCode !== 0) return rollback('doctor reported a failure')
  return { ok: true, updated: true, from: current, to: target || source, kind, fromKind: originalKind, targetLauncher, targetVersion, backup: backup.dir }
}

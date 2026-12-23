// Self-update for Rume: check the latest GitHub release, back up, stop,
// install, restart on the same host and port, run doctor, roll back on failure.
// Every side effect goes through `deps` so the flow is testable.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve, sep } from 'node:path'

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

export function pickAsset(assets = [], { kind, platform = process.platform, arch = process.arch } = {}) {
  const names = assets.map((a) => a.name)
  const find = (re) => assets.find((a) => re.test(a.name)) || null
  if (kind === 'npm') return find(/^habiff-rume.*\.tgz$/i)
  if (kind !== 'native') return null
  if (platform === 'win32') return find(/windows-x64-setup\.exe$/i)
  if (platform === 'darwin') return find(new RegExp(`macos.*(${arch === 'arm64' ? 'arm64' : 'x64'}|universal).*\\.(pkg|dmg)$`, 'i')) || find(/macos.*\.(pkg|dmg)$/i)
  if (platform === 'linux') return find(/\.(deb|rpm|AppImage|tar\.gz)$/i)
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
      assets: (json.assets || []).map((a) => ({ name: a.name, url: a.browser_download_url })),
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
  for (const file of [join(home, 'config.json'), dataFile]) {
    if (file && existsSync(file)) {
      const target = join(dir, file.endsWith('config.json') ? 'config.json' : 'rume-data.json')
      copyFileSync(file, target)
      saved.push({ from: file, to: target })
    }
  }
  return { dir, saved }
}

export function restoreFiles(backup) {
  for (const { from, to } of backup.saved) copyFileSync(to, from)
}

/** The install command for one kind and source. Pure, for tests and --dry-run. */
export function installPlan({ kind, platform = process.platform, source, root }) {
  if (kind === 'npm') return [{ command: platform === 'win32' ? 'npm.cmd' : 'npm', args: ['install', '-g', source] }]
  if (kind === 'native') {
    if (platform === 'win32') return [{ command: source, args: ['/VERYSILENT', '/SUPPRESSMSGBOXES', '/NORESTART', '/CURRENTUSER'] }]
    if (platform === 'darwin' && /\.pkg$/i.test(source)) return [{ command: 'installer', args: ['-pkg', source, '-target', 'CurrentUserHomeDirectory'] }]
    if (platform === 'linux' && /\.deb$/i.test(source)) return [{ command: 'pkexec', args: ['apt-get', 'install', '-y', source] }]
    if (platform === 'linux' && /\.rpm$/i.test(source)) return [{ command: 'pkexec', args: ['dnf', 'install', '-y', source] }]
    throw new Error(`Rume cannot install ${source} by itself on ${platform}. Install it by hand, then run "habiff-rume start".`)
  }
  if (kind === 'source') {
    if (/\.bundle$/i.test(source)) {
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
  const r = spawnSync(command, args, { encoding: 'utf8', windowsHide: true, timeout: 10 * 60 * 1000 })
  return { code: r.status ?? 1, out: `${r.stdout || ''}${r.stderr || ''}`.slice(-2000), error: r.error?.message }
}

async function defaultDownload(url, fetchImpl = fetch) {
  const res = await fetchImpl(url, { headers: { 'User-Agent': 'habiff-rume-updater' } })
  if (!res.ok) throw new Error(`Download failed: ${res.status} ${url}`)
  const file = join(tmpdir(), `rume-update-${Date.now()}-${url.split('/').pop()}`)
  writeFileSync(file, Buffer.from(await res.arrayBuffer()))
  return file
}

/**
 * Run the update. deps: { fetchImpl, run, download, stop, start, doctor, log, now }
 * stop/start/doctor are async functions supplied by the CLI.
 */
export async function runUpdate({ home, dataFile, current, binPath, from, check = false, env = process.env, platform = process.platform, deps = {} }) {
  const log = deps.log || (() => {})
  const run = deps.run || defaultRun
  const install = detectInstall({ binPath, env, platform, exists: deps.exists || existsSync })
  let kind = install.kind
  let source = from || ''
  let target = null

  if (!from || check) {
    const rel = await fetchLatestRelease({ fetchImpl: deps.fetchImpl || fetch })
    target = rel.version
    const available = compareVersions(rel.version, current) > 0
    if (check) return { ok: true, check: true, current, latest: rel.version, available, kind, url: rel.url }
    if (!available) return { ok: true, updated: false, current, latest: rel.version, kind, reason: 'up-to-date' }
    const asset = pickAsset(rel.assets, { kind, platform })
    if (kind === 'source') source = rel.tag
    else if (!asset) throw new Error(`Release ${rel.tag} has no ${kind} package for ${platform}. Download it from ${rel.url}.`)
    else source = await (deps.download || defaultDownload)(asset.url, deps.fetchImpl)
  } else {
    // --from: a .tgz (npm), an installer (native), or a branch / .bundle (source checkout)
    if (/\.tgz$/i.test(from)) kind = kind === 'source' || kind === 'unknown' ? 'npm' : kind
    if (kind === 'unknown') throw new Error('Rume could not tell how it was installed, so it cannot apply --from.')
  }

  const plan = installPlan({ kind, platform, source, root: install.root })
  const previous = kind === 'source' ? run('git', ['-C', install.root, 'rev-parse', 'HEAD']).out.trim() : current
  const backup = backupFiles({ home, dataFile, now: deps.now ? new Date(deps.now()) : new Date() })
  log(`Backed up config and data to ${backup.dir}`)

  await deps.stop()
  const rollback = async (why) => {
    log(`Update failed (${why}). Rolling back.`)
    try {
      await deps.stop()
    } catch {
      // Already stopped.
    }
    if (kind === 'source' && previous) run('git', ['-C', install.root, 'checkout', '--detach', previous])
    else if (kind === 'npm') run(platform === 'win32' ? 'npm.cmd' : 'npm', ['install', '-g', `https://github.com/${REPO}/releases/download/v${previous}/habiff-rume.tgz`])
    restoreFiles(backup)
    await deps.start()
    return { ok: false, updated: false, rolledBack: true, reason: why, backup: backup.dir, current, kind }
  }

  for (const step of plan) {
    const r = run(step.command, step.args)
    if (r.code !== 0) return rollback(`${step.command} exited ${r.code}${r.error ? `: ${r.error}` : ''}`)
  }
  try {
    await deps.start()
  } catch (error) {
    return rollback(`restart failed: ${error?.message || error}`)
  }
  const doctorCode = await deps.doctor()
  if (doctorCode !== 0) return rollback('doctor reported a failure')
  return { ok: true, updated: true, from: current, to: target || source, kind, backup: backup.dir }
}

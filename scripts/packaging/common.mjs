// Shared release packaging helpers. No third-party dependencies.
// Build scripts never delete files: each run uses a fresh, unique work directory.
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, readFileSync } from 'node:fs'
import { chmod, copyFile, cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { get } from 'node:https'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { pipeline } from 'node:stream/promises'
import { spawnSync } from 'node:child_process'

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..')
export const NODE_VERSION = '22.22.1'
export const NODE_BASE = `https://nodejs.org/dist/v${NODE_VERSION}`
export const DIST = join(ROOT, 'dist-installers')
export const CACHE = join(DIST, 'cache')

export function parseArgs(argv = process.argv.slice(2)) {
  const out = {}
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]
    if (!arg.startsWith('--')) continue
    const key = arg.slice(2)
    const next = argv[i + 1]
    if (!next || next.startsWith('--')) out[key] = true
    else {
      out[key] = next
      i++
    }
  }
  return out
}

export function packageVersion() {
  return JSON.parse(readFileSync(join(ROOT, 'packages', 'rume', 'package.json'), 'utf8')).version
}

function gitOutput(args) {
  const result = spawnSync('git', ['-C', ROOT, ...args], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000,
  })
  if (result.error || result.status !== 0) return null
  return String(result.stdout || '').trim()
}

function fullSha(value) {
  const text = String(value || '').trim()
  return /^[0-9a-f]{40}$/i.test(text) ? text.toLowerCase() : null
}

/** Current Git commit/tree and whether the working tree has any changes. */
export function sourceState() {
  const commit = fullSha(gitOutput(['rev-parse', 'HEAD']))
  const tree = fullSha(gitOutput(['rev-parse', 'HEAD^{tree}']))
  const status = gitOutput(['status', '--porcelain'])
  return {
    commit,
    tree,
    dirty: status === null ? null : status.length > 0,
  }
}

export function sourceCommit() {
  const commit = sourceState().commit
  return commit ? commit.slice(0, 12) : null
}

/** Compare package versions across the workspace and lockfile. */
export function versionConsistency(expected = packageVersion()) {
  let root = {}
  let lock = {}
  try {
    root = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'))
  } catch {
    root = {}
  }
  try {
    lock = JSON.parse(readFileSync(join(ROOT, 'package-lock.json'), 'utf8'))
  } catch {
    lock = {}
  }
  const checks = [
    { file: 'packages/rume/package.json', version: expected },
    { file: 'package.json', version: root.version ?? null },
    { file: 'package-lock.json', version: lock.version ?? null },
    { file: 'package-lock.json#packages[""].version', version: lock.packages?.['']?.version ?? null },
    { file: 'package-lock.json#packages["packages/rume"].version', version: lock.packages?.['packages/rume']?.version ?? null },
  ]
  const mismatches = checks.filter((check) => check.version !== expected)
  return { version: expected, matches: mismatches.length === 0, checks, mismatches }
}

/**
 * Build provenance written to app/build.json. Dirty and version mismatch are
 * always recorded; release builds can require a clean, consistent source.
 */
export function createBuildMetadata({ env = process.env, requireClean = false } = {}) {
  const git = sourceState()
  const versions = versionConsistency()
  const metadata = {
    schema: 1,
    version: versions.version,
    commit: git.commit,
    tree: git.tree,
    dirty: git.dirty,
    clean: git.dirty === false,
    versionMatches: versions.matches,
    versionMismatches: versions.mismatches,
  }
  if (env.HABIFF_RUME_ACCEPTED_SHA) metadata.acceptedSha = String(env.HABIFF_RUME_ACCEPTED_SHA)
  if (env.HABIFF_RUME_ACCEPTED_TREE) metadata.acceptedTree = String(env.HABIFF_RUME_ACCEPTED_TREE)
  if (env.HABIFF_RUME_ACCEPTED_MANIFEST_SHA256) metadata.acceptedManifestSha256 = String(env.HABIFF_RUME_ACCEPTED_MANIFEST_SHA256)
  if (env.HABIFF_RUME_SOURCE) metadata.source = String(env.HABIFF_RUME_SOURCE)
  if (requireClean) {
    const problems = []
    if (git.dirty !== false) problems.push(git.dirty === null ? 'Git working-tree state is unavailable' : 'Git working tree is dirty')
    if (!versions.matches) {
      problems.push(`version mismatch: ${versions.mismatches.map((m) => `${m.file}=${m.version ?? 'missing'}`).join(', ')}`)
    }
    if (metadata.acceptedSha && metadata.acceptedSha !== git.commit) problems.push('accepted SHA does not match the checkout')
    if (metadata.acceptedTree && metadata.acceptedTree !== git.tree) problems.push('accepted tree does not match the checkout')
    if (problems.length) throw new Error(`Release build metadata is not clean: ${problems.join('; ')}.`)
  }
  return metadata
}

export async function download(url, destination) {
  await mkdir(dirname(destination), { recursive: true })
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      await new Promise((resolveDownload, rejectDownload) => {
        const request = get(url, { headers: { 'user-agent': 'rume-release-builder' } }, (response) => {
          if (response.statusCode >= 300 && response.statusCode < 400 && response.headers.location) {
            response.resume()
            download(new URL(response.headers.location, url).href, destination).then(resolveDownload, rejectDownload)
            return
          }
          if (response.statusCode !== 200) {
            response.resume()
            rejectDownload(new Error(`GET ${url} returned ${response.statusCode}`))
            return
          }
          pipeline(response, createWriteStream(destination)).then(resolveDownload, rejectDownload)
        })
        request.on('error', rejectDownload)
      })
      return destination
    } catch (error) {
      if (attempt === 3) throw error
      await new Promise((r) => setTimeout(r, 1000 * attempt))
    }
  }
}

export async function sha256(path) {
  const hash = createHash('sha256')
  for await (const chunk of createReadStream(path)) hash.update(chunk)
  return hash.digest('hex')
}

export async function verifySha256(path, expected) {
  const actual = await sha256(path)
  if (actual.toLowerCase() !== expected.toLowerCase()) {
    throw new Error(`Checksum mismatch for ${path}: expected ${expected}, got ${actual}`)
  }
  return actual
}

export async function loadNodeShasums() {
  const path = join(CACHE, `SHASUMS256-${process.pid}-${Date.now()}.txt`)
  await download(`${NODE_BASE}/SHASUMS256.txt`, path)
  const text = await readFile(path, 'utf8')
  return Object.fromEntries(
    text
      .trim()
      .split(/\r?\n/)
      .map((line) => line.trim().split(/\s+/))
      .filter((parts) => parts.length >= 2)
      .map(([sum, name]) => [name.replace(/^\*/, ''), sum]),
  )
}

export async function downloadNode({ archiveName, shasums }) {
  const expected = shasums[archiveName]
  if (!expected) throw new Error(`No published checksum for ${archiveName}`)
  const destination = join(CACHE, archiveName)
  try {
    await verifySha256(destination, expected)
  } catch {
    // Overwrite the existing cache entry; verifySha256 below proves the bytes.
    await download(`${NODE_BASE}/${archiveName}`, destination)
    await verifySha256(destination, expected)
  }
  return destination
}

export async function stageApp(destination, { env = process.env } = {}) {
  const app = join(destination, 'app')
  await mkdir(app, { recursive: true })
  for (const entry of ['bin', 'src', 'public', 'skill']) {
    await cp(join(ROOT, 'packages', 'rume', entry), join(app, entry), { recursive: true })
  }
  for (const entry of ['package.json', 'README.md', 'LICENSE', 'LICENSE-FULL', 'COMMERCIAL.md']) {
    await cp(join(ROOT, 'packages', 'rume', entry), join(app, entry))
  }
  // Native builds carry their version, source tree, dirty state and version
  // consistency so Settings > Updates and release checks identify the build.
  // Set RUME_REQUIRE_CLEAN=1 in release jobs to fail closed on dirty/mismatched
  // source; local builds still succeed and record the facts.
  await writeFile(
    join(app, 'build.json'),
    `${JSON.stringify(createBuildMetadata({ env, requireClean: env.RUME_REQUIRE_CLEAN === '1' }), null, 2)}\n`,
  )
  return app
}

/**
 * Stage the npm package in a temp directory so build.json can be added to the
 * published file list without dirtying the source tree, then pack both the
 * versioned tarball and the stable habiff-rume.tgz name.
 */
export async function packNpmPackage(destination, { env = process.env, requireClean = false } = {}) {
  const metadata = createBuildMetadata({ env, requireClean })
  const work = join(tmpdir(), `rume-npm-pack-${process.pid}-${Date.now()}`)
  const stage = join(work, 'package')
  await mkdir(stage, { recursive: true })
  for (const entry of ['bin', 'src', 'public', 'skill']) {
    await cp(join(ROOT, 'packages', 'rume', entry), join(stage, entry), { recursive: true })
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'packages', 'rume', 'package.json'), 'utf8'))
  for (const entry of ['package.json', 'README.md', 'LICENSE', 'LICENSE-FULL', 'COMMERCIAL.md']) {
    await cp(join(ROOT, 'packages', 'rume', entry), join(stage, entry))
  }
  const files = new Set([...(pkg.files || []), 'build.json'])
  pkg.files = [...files]
  await writeFile(join(stage, 'package.json'), `${JSON.stringify(pkg, null, 2)}\n`)
  await writeFile(join(stage, 'build.json'), `${JSON.stringify(metadata, null, 2)}\n`)
  const out = resolve(destination)
  await mkdir(out, { recursive: true })
  run(process.platform === 'win32' ? 'npm.cmd' : 'npm', ['pack', stage, '--pack-destination', out])
  const versioned = join(out, `${pkg.name}-${metadata.version}.tgz`)
  const stable = join(out, 'habiff-rume.tgz')
  await copyFile(versioned, stable)
  return { dir: stage, metadata, versioned, stable }
}

export async function makeExecutable(path) {
  await chmod(path, 0o755)
}

export async function writeExecutable(path, content) {
  await writeFile(path, content, { mode: 0o755 })
  await makeExecutable(path)
}

export function run(command, args, options = {}) {
  const result = globalThis.process.getBuiltinModule('node:child_process').spawnSync(command, args, {
    cwd: ROOT,
    stdio: 'inherit',
    ...options,
  })
  if (result.status !== 0) {
    throw new Error(`${command} ${args.join(' ')} exited with ${result.status ?? result.signal}`)
  }
}
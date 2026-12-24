// Shared release packaging helpers. No third-party dependencies.
// Build scripts never delete files: each run uses a fresh, unique work directory.
import { createHash } from 'node:crypto'
import { createReadStream, createWriteStream, readFileSync } from 'node:fs'
import { chmod, cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { get } from 'node:https'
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

export function sourceCommit() {
  const result = spawnSync('git', ['-C', ROOT, 'rev-parse', '--short=12', 'HEAD'], {
    encoding: 'utf8',
    windowsHide: true,
    timeout: 5000,
  })
  if (result.error || result.status !== 0) return null
  const commit = String(result.stdout || '').trim().split(/\s+/)[0] || ''
  return /^[0-9a-f]{7,40}$/i.test(commit) ? commit : null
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

export async function stageApp(destination) {
  const app = join(destination, 'app')
  await mkdir(app, { recursive: true })
  for (const entry of ['bin', 'src', 'public', 'skill']) {
    await cp(join(ROOT, 'packages', 'rume', entry), join(app, entry), { recursive: true })
  }
  for (const entry of ['package.json', 'README.md', 'LICENSE', 'LICENSE-FULL', 'COMMERCIAL.md']) {
    await cp(join(ROOT, 'packages', 'rume', entry), join(app, entry))
  }
  // Native builds carry their version and, when built from git, the source
  // commit so Settings > Updates can identify the installed build. Local and
  // non-git builds still stage successfully with a null commit.
  await writeFile(
    join(app, 'build.json'),
    `${JSON.stringify({ version: packageVersion(), commit: sourceCommit() }, null, 2)}\n`,
  )
  return app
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
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DIST, NODE_VERSION, ROOT, downloadNode, loadNodeShasums, packageVersion, run, stageApp } from './common.mjs'

const version = packageVersion()
const work = join(DIST, 'windows', `build-${Date.now()}`)
const stage = join(work, 'stage')
const shasums = await loadNodeShasums()
run('node', [join(ROOT, 'scripts', 'packaging', 'build-icons.mjs')])
const archive = await downloadNode({ archiveName: `node-v${NODE_VERSION}-win-x64.zip`, shasums })
await stageApp(stage)
await mkdir(join(stage, 'runtime'), { recursive: true })
await mkdir(join(stage, 'bin'), { recursive: true })
const unpack = join(work, 'runtime')
await mkdir(unpack, { recursive: true })
run('tar', ['-xf', archive, '-C', unpack])
await cp(join(unpack, `node-v${NODE_VERSION}-win-x64`, 'node.exe'), join(stage, 'runtime', 'node.exe'))
await cp(join(unpack, `node-v${NODE_VERSION}-win-x64`, 'LICENSE'), join(stage, 'runtime', 'LICENSE'))
await cp(join(ROOT, 'scripts', 'packaging', 'windows', 'rume.cmd'), join(stage, 'bin', 'habiff-rume.cmd'))
await cp(join(ROOT, 'scripts', 'packaging', 'windows', 'rume-root.cmd'), join(stage, 'rume.cmd'))
await cp(join(ROOT, 'scripts', 'packaging', 'windows', 'rume.ico'), join(stage, 'rume.ico'))

// Build two small native launchers: a console launcher for MCP/CLI and a
// GUI launcher for shortcuts. They avoid cmd.exe quoting and console flashes.
const goSource = join(ROOT, 'scripts', 'packaging', 'windows', 'launcher.go')
const goEnv = { ...process.env, GOOS: 'windows', GOARCH: 'amd64', CGO_ENABLED: '0' }
run('go', ['build', '-trimpath', '-ldflags', '-s -w', '-o', join(stage, 'bin', 'habiff-rume.exe'), goSource], { env: goEnv })
run('go', ['build', '-trimpath', '-ldflags', '-s -w -H=windowsgui', '-o', join(stage, 'rume.exe'), goSource], { env: goEnv })

await writeFile(join(stage, 'INSTALL-README.txt'), `Rume ${version}\r\n\r\nOpen Rume from the Start Menu or run: rume open\r\nCommand line: habiff-rume --help\r\n\r\nPersonal and noncommercial use is free under PolyForm Noncommercial 1.0.0.\r\nCommercial use requires a separate license: victor@habiff.si\r\n`)
const iscc = process.env.ISCC || join(process.env.LOCALAPPDATA || join(process.env.USERPROFILE || '', 'AppData', 'Local'), 'Programs', 'Inno Setup 6', 'ISCC.exe')
const outputDir = join(work, 'output')
await mkdir(outputDir, { recursive: true })
run(iscc, [
  '/Qp',
  `/DMyAppVersion=${version}`,
  `/DStageDir=${stage}`,
  `/DOutputDir=${outputDir}`,
  join(ROOT, 'scripts', 'packaging', 'windows', 'rume.iss'),
])
const built = join(outputDir, `Rume-${version}-windows-x64-setup.exe`)
const destination = join(DIST, `Rume-${version}-windows-x64-setup.exe`)
await cp(built, destination)
console.log(`Built ${destination}`)

const launcher = await readFile(join(ROOT, 'scripts', 'packaging', 'windows', 'rume.cmd'), 'utf8')
if (!launcher.includes('habiff-rume.exe')) throw new Error('Windows launcher must prefer the native executable')

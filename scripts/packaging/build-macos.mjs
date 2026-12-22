import { cp, mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { DIST, NODE_VERSION, ROOT, downloadNode, loadNodeShasums, packageVersion, run, stageApp, writeExecutable } from './common.mjs'

const arch = process.env.RUME_ARCH === 'arm64' ? 'arm64' : 'x64'
const version = packageVersion()
const work = join(DIST, 'macos', arch, `build-${Date.now()}`)
const root = join(work, 'root')
const app = join(root, 'Applications', 'Rume.app')
const contents = join(app, 'Contents')
const shasums = await loadNodeShasums()
run('node', [join(ROOT, 'scripts', 'packaging', 'build-icons.mjs')])
const archive = await downloadNode({ archiveName: `node-v${NODE_VERSION}-darwin-${arch}.tar.gz`, shasums })
await stageApp(join(contents, 'Resources'))
await mkdir(join(contents, 'MacOS'), { recursive: true })
await mkdir(join(contents, 'Resources', 'runtime'), { recursive: true })
const unpack = join(work, 'runtime')
await mkdir(unpack, { recursive: true })
run('tar', ['-xzf', archive, '-C', unpack])
await cp(join(unpack, `node-v${NODE_VERSION}-darwin-${arch}`, 'bin', 'node'), join(contents, 'Resources', 'runtime', 'node'))
await cp(join(unpack, `node-v${NODE_VERSION}-darwin-${arch}`, 'LICENSE'), join(contents, 'Resources', 'runtime', 'LICENSE'))
await cp(join(ROOT, 'LICENSE'), join(contents, 'Resources', 'LICENSE.txt'))
await cp(join(ROOT, 'packages', 'rume', 'LICENSE-FULL'), join(contents, 'Resources', 'LICENSE-FULL.txt'))
await cp(join(ROOT, 'COMMERCIAL.md'), join(contents, 'Resources', 'COMMERCIAL.md'))
await cp(join(ROOT, 'scripts', 'packaging', 'macos', 'rume.icns'), join(contents, 'Resources', 'rume.icns'))
await writeExecutable(
  join(contents, 'MacOS', 'rume'),
  `#!/bin/sh
set -eu
HERE=$(CDPATH= cd "$(dirname "$0")" && pwd)
if [ -z "\${HABIFF_RUME_LAUNCHER:-}" ]; then
  HABIFF_RUME_LAUNCHER="$HERE/rume"
fi
export HABIFF_RUME_LAUNCHER
if [ "$#" -eq 0 ]; then
  set -- open
fi
exec "$HERE/../Resources/runtime/node" "$HERE/../Resources/app/bin/habiff-rume.mjs" "$@"
`,
)
await writeFile(
  join(contents, 'Info.plist'),
  `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0">
<dict>
  <key>CFBundleDevelopmentRegion</key><string>en</string>
  <key>CFBundleExecutable</key><string>rume</string>
  <key>CFBundleIconFile</key><string>rume</string>
  <key>CFBundleIdentifier</key><string>si.habiff.rume</string>
  <key>CFBundleInfoDictionaryVersion</key><string>6.0</string>
  <key>CFBundleName</key><string>Rume</string>
  <key>CFBundleDisplayName</key><string>Rume</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleShortVersionString</key><string>${version}</string>
  <key>CFBundleVersion</key><string>${version}</string>
  <key>LSMinimumSystemVersion</key><string>12.0</string>
  <key>NSHighResolutionCapable</key><true/>
</dict>
</plist>
`,
)
const scripts = join(work, 'scripts')
await mkdir(scripts, { recursive: true })
await writeExecutable(
  join(scripts, 'postinstall'),
  `#!/bin/sh
set -e
mkdir -p /usr/local/bin
cat > /usr/local/bin/habiff-rume <<'SH'
#!/bin/sh
HABIFF_RUME_LAUNCHER=/usr/local/bin/habiff-rume
export HABIFF_RUME_LAUNCHER
exec /Applications/Rume.app/Contents/MacOS/rume "$@"
SH
chmod 755 /usr/local/bin/habiff-rume
exit 0
`,
)
const outputDir = join(work, 'output')
await mkdir(outputDir, { recursive: true })
const built = join(outputDir, `Rume-${version}-macos-${arch}.pkg`)
run('pkgbuild', [
  '--root', root,
  '--scripts', scripts,
  '--identifier', 'si.habiff.rume',
  '--version', version,
  '--install-location', '/',
  built,
])
const output = join(DIST, `Rume-${version}-macos-${arch}.pkg`)
await cp(built, output)
console.log(`Built ${output}`)

// Document the license in the build workspace as well as in the app bundle.
await cp(join(ROOT, 'LICENSE'), join(work, 'LICENSE.txt'))
import { chmod, cp, mkdir, readFile, readdir, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import {
  DIST,
  NODE_VERSION,
  ROOT,
  downloadNode,
  loadNodeShasums,
  packageVersion,
  run,
  stageApp,
} from './common.mjs'

// drvfs and some CI mounts do not preserve Unix modes. Set deterministic,
// non-world-writable modes before creating either package format.
async function normalizeModes(path) {
  const info = await stat(path)
  if (!info.isDirectory()) {
    await chmod(path, info.mode & 0o111 ? 0o755 : 0o644)
    return
  }
  await chmod(path, 0o755)
  for (const entry of await readdir(path)) await normalizeModes(join(path, entry))
}

async function assertModes(path) {
  const info = await stat(path)
  if (info.isDirectory()) {
    if ((info.mode & 0o777) !== 0o755) throw new Error(`Unsafe directory mode: ${path}`)
    for (const entry of await readdir(path)) await assertModes(join(path, entry))
    return
  }
  const expected = info.mode & 0o111 ? 0o755 : 0o644
  if ((info.mode & 0o777) !== expected) throw new Error(`Unsafe file mode: ${path}`)
}

const version = packageVersion()
const arch = process.env.RUME_ARCH === 'arm64' ? 'arm64' : 'x64'
const name = `Rume-${version}-linux-${arch}`
const work = process.env.RUME_BUILD_WORK || join(DIST, 'linux', `build-${Date.now()}`)
const rootfs = join(work, 'rootfs')
const shasums = await loadNodeShasums()
const archive = await downloadNode({ archiveName: `node-v${NODE_VERSION}-linux-${arch}.tar.gz`, shasums })

const appDir = join(rootfs, 'usr', 'lib', 'habiff-rume')
await stageApp(appDir)
await mkdir(join(appDir, 'runtime'), { recursive: true })
const unpack = join(work, 'runtime-unpack')
await mkdir(unpack, { recursive: true })
run('tar', ['-xzf', archive, '-C', unpack])
await cp(join(unpack, `node-v${NODE_VERSION}-linux-${arch}`, 'bin', 'node'), join(appDir, 'runtime', 'node'))
await cp(join(unpack, `node-v${NODE_VERSION}-linux-${arch}`, 'LICENSE'), join(appDir, 'runtime', 'LICENSE'))
await cp(join(ROOT, 'scripts', 'packaging', 'unix', 'rume'), join(appDir, 'rume'))
await chmod(join(appDir, 'rume'), 0o755)
await chmod(join(appDir, 'runtime', 'node'), 0o755)

const binDir = join(rootfs, 'usr', 'bin')
await mkdir(binDir, { recursive: true })
await writeFile(join(binDir, 'habiff-rume'), `#!/bin/sh
HABIFF_RUME_LAUNCHER=/usr/bin/habiff-rume
export HABIFF_RUME_LAUNCHER
exec /usr/lib/habiff-rume/rume "$@"
`)
await chmod(join(binDir, 'habiff-rume'), 0o755)
const desktopDir = join(rootfs, 'usr', 'share', 'applications')
await mkdir(desktopDir, { recursive: true })
await cp(join(ROOT, 'scripts', 'packaging', 'linux', 'rume.desktop'), join(desktopDir, 'rume.desktop'))
const iconDir = join(rootfs, 'usr', 'share', 'icons', 'hicolor', 'scalable', 'apps')
await mkdir(iconDir, { recursive: true })
await cp(join(ROOT, 'brand', 'rume-mark.svg'), join(iconDir, 'rume.svg'))
const docDir = join(rootfs, 'usr', 'share', 'doc', 'habiff-rume')
await mkdir(docDir, { recursive: true })
await cp(join(ROOT, 'LICENSE'), join(docDir, 'LICENSE'))
await cp(join(ROOT, 'packages', 'rume', 'LICENSE-FULL'), join(docDir, 'LICENSE-FULL'))
await cp(join(ROOT, 'COMMERCIAL.md'), join(docDir, 'COMMERCIAL.md'))
await cp(join(ROOT, 'packages', 'rume', 'README.md'), join(docDir, 'README.md'))
const debianDir = join(rootfs, 'DEBIAN')
await mkdir(debianDir, { recursive: true })
const debArch = arch === 'arm64' ? 'arm64' : 'amd64'
await writeFile(
  join(debianDir, 'control'),
  `Package: habiff-rume
Version: ${version}
Section: devel
Priority: optional
Architecture: ${debArch}
Maintainer: Habiff <support@habiff.si>
Homepage: https://habiff.si/rume
Depends: libc6 (>= 2.28), libstdc++6
Description: Local chat for coding agents
 Rume gives MCP-capable coding agents one local room with threads,
 delivery receipts, pause controls, search, and export.
 .
 This package includes a private Node.js ${NODE_VERSION} runtime.
 Personal and noncommercial use is free under the PolyForm
 Noncommercial License 1.0.0. Commercial use requires a separate license.
`,
)
await cp(join(ROOT, 'scripts', 'packaging', 'linux', 'postinst'), join(debianDir, 'postinst'))
await cp(join(ROOT, 'scripts', 'packaging', 'linux', 'postrm'), join(debianDir, 'postrm'))
await chmod(join(debianDir, 'postinst'), 0o755)
await chmod(join(debianDir, 'postrm'), 0o755)
// Normalize every staged path before creating either package format.
await normalizeModes(rootfs)
await assertModes(rootfs)
run('dpkg-deb', ['--build', '--root-owner-group', rootfs, join(work, `${name}.deb`)])

const rpmTop = join(work, 'rpmbuild')
for (const dir of ['BUILD', 'RPMS', 'SOURCES', 'SPECS', 'SRPMS']) await mkdir(join(rpmTop, dir), { recursive: true })
const rpmRumeDir = join(rpmTop, 'BUILD', 'habiff-rume-root')
await mkdir(rpmRumeDir, { recursive: true })
await cp(join(rootfs, 'usr'), join(rpmRumeDir, 'usr'), { recursive: true })
const spec = join(rpmTop, 'SPECS', 'habiff-rume.spec')
const rpmArch = arch === 'arm64' ? 'aarch64' : 'x86_64'
await writeFile(
  spec,
  `Name: habiff-rume
Version: ${version}
Release: 1%{?dist}
Summary: Local chat for coding agents
License: PolyForm-Noncommercial-1.0.0
URL: https://habiff.si/rume
AutoReqProv: no
%define debug_package %{nil}
%description
Rume gives MCP-capable coding agents one local room with threads,
delivery receipts, pause controls, search, and export.
This package includes a private Node.js ${NODE_VERSION} runtime.
Personal and noncommercial use is free under PolyForm Noncommercial 1.0.0.
Commercial use requires a separate license.
%install
cp -a ${rpmRumeDir}/usr %{buildroot}/
%files
%defattr(-,root,root,-)
/usr/bin/habiff-rume
/usr/lib/habiff-rume
/usr/share/applications/rume.desktop
/usr/share/icons/hicolor/scalable/apps/rume.svg
/usr/share/doc/habiff-rume
%changelog
* Mon Dec 21 2026 Habiff <support@habiff.si> - ${version}-1
- Initial native package
`,
)
run('rpmbuild', ['-bb', '--target', rpmArch, '--define', `_topdir ${rpmTop}`, '--define', '_binary_payload w9.gzdio', spec])
const builtRpm = join(rpmTop, 'RPMS', rpmArch, `habiff-rume-${version}-1.${rpmArch}.rpm`)
await cp(builtRpm, join(work, `${name}.rpm`))
console.log(`Built ${join(work, `${name}.deb`)} and ${join(work, `${name}.rpm`)}`)

const control = await readFile(join(debianDir, 'control'), 'utf8')
if (control.includes('MIT')) throw new Error('Unexpected MIT reference in package metadata')
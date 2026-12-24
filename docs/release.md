# Release guide

This guide covers versioning, native installer builds, checks, tagging, draft release creation, verification, and rollback. Every release should be repeatable from a clean clone. Read [maintenance.md](maintenance.md) for routine work and [testing.md](testing.md) for the test inventory.

Rume 0.2.0 and later are source-available under PolyForm Noncommercial 1.0.0. Versions 0.1.1 and earlier that were published under MIT keep those MIT terms. Do not move, delete, or replace historical release assets.

## Versioning

Rume uses [Semantic Versioning](https://semver.org/). During 0.x:

- **Patch** (`0.2.0` → `0.2.1`): backward-compatible bug fixes, docs corrections, dependency updates, and security fixes that do not change the API or data format.
- **Minor** (`0.2.x` → `0.3.0`): new features and any breaking change. Breaking changes must be listed at the top of the changelog entry.
- **Major** (`1.0.0`): only after the CLI, MCP tools, API, and data format are stable enough to promise compatibility.

The product version lives in `packages/rume/package.json`. The root website version tracks the product for release packaging. Tags use `v<version>` with no prefix, for example `v0.2.0`.

## Release artifacts

Each 0.2.0+ release should include:

| Artifact | Built on | Contents |
| --- | --- | --- |
| `Rume-<version>-windows-x64-setup.exe` | Windows runner or Windows host | Per-user Inno Setup installer, app, shortcuts, PATH entry, bundled Node.js |
| `Rume-<version>-macos-x64.pkg` | macOS runner | `/Applications/Rume.app` and `/usr/local/bin` wrapper, Intel runtime |
| `Rume-<version>-macos-arm64.pkg` | macOS runner | `/Applications/Rume.app` and `/usr/local/bin` wrapper, Apple silicon runtime |
| `Rume-<version>-linux-x64.deb` | Ubuntu runner | `/usr/lib/habiff-rume`, `/usr/bin/habiff-rume`, desktop entry, bundled Node.js |
| `Rume-<version>-linux-x64.rpm` | Ubuntu runner with `rpm` | Same Linux payload in RPM format |
| `habiff-rume.tgz` and `habiff-rume-<version>.tgz` | Ubuntu runner | npm release package, no bundled runtime |
| `SHA256SUMS` | Release assembly job | SHA-256 for every uploaded artifact |

The native runtime is pinned to Node.js 22.22.1. Download checksums are verified against the official Node.js `SHASUMS256.txt` before packaging.

## Before you start

Stop if any of these is true:

- CI is red on the release commit.
- The changelog does not describe the release.
- A security report is open and not addressed in this release.
- The website or docs make a claim that is not true yet.
- The license, commercial contact, or historical MIT statement is wrong.
- Native artifacts have not been installed and exercised, except macOS when no macOS host is available; in that case CI build/install evidence is required before publishing.

## Release checklist

### 1. Freeze the scope

- [ ] Confirm the release goal and version with the project owner.
- [ ] Ensure every merge intended for this release is on `main`.
- [ ] Move any unfinished work out of the milestone; do not hold a release for an optional feature.
- [ ] Check that no secrets, private chats, local paths, or test data are in the diff.
- [ ] Confirm commercial pricing and sales URLs are not invented. The approved contact is `victor@habiff.si`.

### 2. Update version and changelog

- [ ] Move `Unreleased` entries into a new `## [<version>] - YYYY-MM-DD` section in [CHANGELOG.md](../CHANGELOG.md).
- [ ] Group entries under `Added`, `Changed`, `Fixed`, `Security`, and `Known limits` as needed. Mention breaking changes first.
- [ ] Update `packages/rume/package.json` and the root `package.json` version.
- [ ] Update `RUME_VERSION` in `install.sh` and `$RumeVersion` in `install.ps1` to match; both installers stop before replacing files and fail on a version mismatch.
- [ ] Update compare and release links at the bottom of the changelog.
- [ ] Check README, docs, website copy, brand metadata, and `COMMERCIAL.md` for matching install commands, runtime, version, license, and limits.
- [ ] Confirm the npm package `name`, `version`, `bin`, `files`, `engines`, `repository`, and `license` fields are current.
- [ ] Confirm historical `v0.1.1` and `v0.1.0` MIT wording remains intact.

### 3. Run local checks from a clean state

Use a fresh clone or a clean worktree. Run on Node.js 22.20.0 and Node.js 24.x when available.

```sh
npm ci
npm test
npm run typecheck
npm run build
```

Expected: all tests pass, typecheck passes, and the site build produces `dist/`. The build output is ignored by Git.

### 4. Build native artifacts

Build on the matching OS. The builders download and verify Node.js, stage a fresh directory, and never delete source or user files.

```sh
# Windows
node scripts/packaging/build-windows.mjs

# macOS, run once per architecture on a macOS host/runner
RUME_ARCH=x64 node scripts/packaging/build-macos.mjs
RUME_ARCH=arm64 node scripts/packaging/build-macos.mjs

# Linux / WSL (requires dpkg-deb and rpmbuild)
node scripts/packaging/linux-build.mjs

# npm tarball
npm pack --workspace packages/rume --pack-destination dist-installers
```

On Windows, set `ISCC` if Inno Setup is not at the default path. On macOS, `pkgbuild` must be available. On Linux, install `dpkg-dev`, `rpm`, and `cpio` where needed.

Native packages stage `app/build.json` with the product version and, when the build runs inside a Git checkout, the source commit used by **Settings → Updates**. This does not require a Git checkout: non-Git source builds still package successfully with a null commit. The npm tarball is packed directly from `packages/rume`, so it does not gain a generated `build.json`; npm installs may therefore show an unavailable build commit unless `HABIFF_RUME_COMMIT` is provided.

### 5. Exercise installed artifacts

Use a fresh temporary home for every package. Do not test against live `~/.habiff-rume` data.

- [ ] Install the artifact with its normal OS package flow.
- [ ] Run `habiff-rume --version` and confirm `0.4.0`.
- [ ] Confirm the bundled runtime reports `v22.22.1`.
- [ ] Run `setup --no-open` with a temporary `HABIFF_RUME_HOME` and a free port.
- [ ] Run `status --json`, `doctor --json`, `send`, `search`, and `export`.
- [ ] Start two MCP bridges through the installed launcher. List all twelve tools, send a question, receive it, reply, check receipts, and resolve the thread.
- [ ] Confirm MCP stdout contains only JSON-RPC and the generated MCP config uses the installed launcher.
- [ ] Open the owner room in a browser and test the thread, search, pause/resume, export, and narrow layout.
- [ ] Stop Rume and confirm config and history remain.
- [ ] Uninstall and confirm config and history still remain; confirm the app files and PATH/entry are removed.
- [ ] On Windows, test an install path with spaces and MCP spawning through `cmd.exe`.
- [ ] On Linux, validate `rume.desktop` and test both `.deb` and `.rpm` install/remove flows.
- [ ] On macOS, test both Intel and Apple silicon packages on matching runners/hosts before marking the release verified.

### 6. Commit and tag on the private source of truth

Private Gitea is the source of truth and lightweight CI home. GitHub is the approved mirror and release handoff; agents must not push directly to GitHub or depend on GitHub-hosted runners.

```sh
git add CHANGELOG.md package.json package-lock.json packages/rume/package.json
git commit -m "chore(release): v0.4.0"
git tag -a v0.4.0 -m "Rume 0.4.0"
git push gitea-ohio main
git push gitea-ohio v0.4.0
```

If the lockfile did not change, leave it out of the commit. Never move or delete a published tag. After the private push, use the approved non-force, non-pruning mirror/sync path to GitHub. Confirm the mirrored commit and tag before running the release workflow; do not bypass the mirror by pushing directly to GitHub. Publishing the release and website deployment are separate approved steps.

### 7. Create a draft release

The `Native release` workflow is manual. Run it from the `v<version>` tag that matches `packages/rume/package.json`. It builds every artifact and creates a **draft** release. It does not publish the release, modify historical releases, or deploy the website.

Before publishing the draft:

- [ ] Confirm all five native installers, both npm tarball names, and `SHA256SUMS` are attached.
- [ ] Confirm the release title is `Rume <version>` and the notes come from the changelog.
- [ ] Confirm the install guidance matches the artifacts.
- [ ] Confirm the macOS architecture labels are correct.
- [ ] Confirm the license note says PolyForm Noncommercial for 0.2.0+ and preserves historical MIT rights.
- [ ] Review the draft as a user would, including unsigned-installer warnings and checksum instructions.

Publishing a draft is a separate manual decision. Do not publish from CI.

### 8. Verify what users will get

- [ ] Download the draft/release assets, not local build outputs.
- [ ] Verify `SHA256SUMS`.
- [ ] Install the downloaded packages in clean environments and repeat the smoke checks.
- [ ] Install the npm release tarball into a clean prefix and run `habiff-rume --version`, `start --no-open`, `status`, `doctor`, and `stop`.
- [ ] Open the public repository and confirm the license, README, and release notes show the right terms.
- [ ] Confirm the website install commands match the release, if a website deployment is separately approved.

### 9. Close out

- [ ] Open a fresh `## [Unreleased]` section if needed.
- [ ] Close the release milestone and move deferred issues.
- [ ] Write a short release note for the team. State what changed, what was checked, and what was not.
- [ ] Update [ROADMAP.md](../ROADMAP.md) if a roadmap item shipped.
- [ ] Record the native artifacts and verification evidence.

## Website deployment

The website is a separate deployable in the same repository. Building it does not deploy it.

- [ ] `npm run build` succeeds and `dist/` contains the client plus the worker output named in `deploy.json`.
- [ ] For a `/rume` mount on `habiff.si`, build with `VITE_BASE=/rume/ npm run build`.
- [ ] The deployed site matches the release. Copy must not claim a new installer is available before the release exists.
- [ ] Check desktop and mobile views in a browser, including the interactive demo, copy buttons, menu, and footer links.
- [ ] Keep the previous deployment version available for rollback.
- [ ] Record the deployed URL and deployment id in the release notes. Deploy only with the required approval.

## Rollback

Never move or delete a published tag. Users and package mirrors may already have it.

- **Bad code release:** revert the breaking change on `main`, add a regression test, and ship the next patch with a `Fixed` note. Tell users to stay on the previous tag until the patch is out.
- **Bad native artifact:** remove the draft or mark the release notes with the affected artifact and workaround. If already published, ship a patch; do not silently replace a file users may have cached.
- **Website-only issue:** roll back to the previous deployment version, then fix forward. The product tag stays.
- **Data compatibility issue:** stop the server before changing files. Keep the new data file; do not overwrite it. Restore the pre-upgrade backup only after confirming what changed, then write down the loss window.
- **Leaked credential:** stop the server, tell the owner to remove `config.json` and restart. Old tokens stop working. Do not reuse the leaked config in fixtures or logs.
- **Security release:** follow [SECURITY.md](../SECURITY.md). Ship the patch, update the changelog under `Security`, and post a short advisory without exploit details.

Rollback of a website or release note is cheap. Rollback of user data is not. Prefer fix-forward patches and clear release notes.

## npm publishing

Rume 0.2.0 and later are distributed as an npm package on GitHub Releases, not on the public npm registry. The alternative install command is:

```sh
npm install -g https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz
```

Do not add `npm install -g habiff-rume` or `npx habiff-rume` instructions until the registry package is live and verified.

Before the first registry publish, all of these must be true:

1. The project owner approves the package name (`habiff-rume`) and publish access.
2. `packages/rume/package.json` has the final `name`, `version`, `license: "PolyForm-Noncommercial-1.0.0"`, `repository`, `homepage`, `bin`, `files`, and `engines`.
3. `npm pack --workspace packages/rume` contains only needed files, the full license terms, and no data, config, or test secrets.
4. Installing the packed tarball in a clean prefix works: `habiff-rume --version`, `start`, `status`, `mcp`.

`.github/workflows/publish-npm.yml` is a manual workflow named `Publish npm package`. It runs the tests, checks that `HEAD` is the tag that matches the package version, and publishes with `npm publish --access public`. It never runs on push.

- **First registry publish (token):** the owner saves an npm automation token with publish rights as the `NPM_TOKEN` repository secret, opens **Actions → Publish npm package → Run workflow**, and selects the `v<version>` tag. Confirm the package page and version on npmjs.com. Remove the secret after a trusted publisher works.
- **Later publishes (trusted publishing):** on npmjs.com, open the `habiff-rume` package settings, add a GitHub Actions trusted publisher for user `Habiff`, repository `rume`, workflow file `publish-npm.yml`, and allow `npm publish`. With no `NPM_TOKEN` secret set, the workflow publishes with OIDC and generates provenance.
- **After the registry package is verified:** update the README, `docs/install.md`, and `packages/rume/README.md` to show `npm install -g habiff-rume` as the short install, and keep the GitHub Release package as the pinned-version option.

## Remotes and mirror notes

- Source of truth: private Gitea (`gitea-ohio`) on the approved Tailscale host. Lightweight CI runs there with the `ohio-gitea` runner. Agents push code and tags there, not directly to GitHub.
- GitHub mirror/release handoff: [Habiff/rume](https://github.com/Habiff/rume) is the public mirror and the place for issues, releases, and the manual release workflow. The approved non-force, non-pruning post-receive sync propagates private `main` and tags to GitHub. Confirm the mirrored commit and tag before releasing.

Rules for the mirror:

1. Push `main` and tags only to the private source of truth; let the approved sync update GitHub. Do not run a second manually maintained mirror or push directly to GitHub.
2. Keep public links in `README.md`, `.github/ISSUE_TEMPLATE/config.yml`, and this guide pointed at `https://github.com/Habiff/rume` so users have a stable location.
3. Enable private vulnerability reporting on GitHub if available, or keep the email route in `SECURITY.md` as primary.
4. The release workflow is a GitHub release handoff after mirroring. It does not replace private CI and does not deploy the website. Publishing remains a separate approved action.

## Emergency checklist

For a critical security or data-loss fix:

- [ ] Reproduce and write a failing test privately.
- [ ] Fix on a private branch or directly on `main` if needed to limit exposure.
- [ ] Bump the patch version and update `CHANGELOG.md` under `Security`.
- [ ] Run tests, typecheck, build, native package builds, and installed smoke tests.
- [ ] Tag `v0.2.x`, create a draft release, verify artifacts, then publish deliberately.
- [ ] Notify reporters and affected users with the fixed version and a workaround.
- [ ] Publish an advisory after users can upgrade, without unnecessary exploit detail.
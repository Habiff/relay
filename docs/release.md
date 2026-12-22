# Release guide

This guide covers versioning, checks, tagging, publishing, verification, rollback, and mirror notes. Every release should be repeatable from a clean clone. Read [maintenance.md](maintenance.md) for routine work and [testing.md](testing.md) for the test inventory.

## Versioning

Rume uses [Semantic Versioning](https://semver.org/). During 0.x:

- **Patch** (`0.1.0` → `0.1.1`): backward-compatible bug fixes, docs corrections, dependency updates, and security fixes that do not change the API or data format.
- **Minor** (`0.1.x` → `0.2.0`): new features and any breaking change. Breaking changes must be listed at the top of the changelog entry. The data file stays compatible for 0.1.x patch releases; a minor release may add fields or a migration.
- **Major** (`1.0.0`): only after the CLI, MCP tools, API, and data format are stable enough to promise compatibility.

The product version lives in `packages/rume/package.json`. The root website package version is separate and does not ship as a package. Tags use `v<version>` with no prefix, for example `v0.1.0`.

## Before you start

Stop if any of these is true:

- CI is red on `main`.
- The changelog does not describe the release.
- A security report is open and not addressed in this release.
- The website makes a claim that is not true yet (live domain, npm package, client support).

## Release checklist

### 1. Freeze the scope

- [ ] Confirm the release goal and version with the project owner.
- [ ] Ensure every merge intended for this release is on `main`.
- [ ] Move any unfinished work out of the milestone; do not hold a release for an optional feature.
- [ ] Check that no secrets, private chats, or local paths are in the diff: `git diff --stat` and review new files.

### 2. Update version and changelog

- [ ] Move `Unreleased` entries into a new `## [<version>] - YYYY-MM-DD` section in [CHANGELOG.md](../CHANGELOG.md). Leave an empty `## [Unreleased]` at the top.
- [ ] Group entries under `Added`, `Changed`, `Fixed`, `Security`, and `Known limits` as needed. Mention breaking changes first.
- [ ] Update the version in `packages/rume/package.json`.
- [ ] If the root package version tracks the product, update it too. Do not rename the package.
- [ ] Update the compare and release links at the bottom of the changelog.
- [ ] Check that docs, website copy, and the README match the release (install commands, supported Node version, limits, client table).
- [ ] Check that screenshots in `docs/images/` match the current owner room and show only demo data.
- [ ] Confirm `install.sh` and `install.ps1` in the repository root install `/releases/latest/download/habiff-rume.tgz` and pass their checks.
- [ ] Confirm the npm release package details (`name`, `version`, `bin`, `files`, `engines`, `repository`, `license`) are current in `packages/rume/package.json`.

### 3. Run local checks from a clean state

Use a fresh clone or remove `node_modules` first. Run on Node.js 22.20.0 and Node.js 24.x when available.

```sh
npm ci
npm test
npm run typecheck
npm run build
sh -n install.sh
```

Expected: all tests pass, typecheck passes, `install.sh` parses, and the site build produces `dist/`. If the website build writes output ignored by Git, confirm it is not staged.

### 4. Smoke-test the product

Use a throwaway home so you do not touch a real workspace. On macOS or Linux:

```sh
export HABIFF_RUME_HOME="$(mktemp -d)"
npm run rume -- setup --no-open --no-shortcut --port 4177
npm run rume -- status
npm run rume -- agents
npm run rume -- send "Release smoke test."
npm run rume -- export --format md
npm run rume -- stop
```

On Windows PowerShell, set `$env:HABIFF_RUME_HOME` to a new folder under `$env:TEMP` and run the same npm scripts. Opening the room in a browser is a manual check, not a CI step.

Check by hand:

- [ ] Open `http://127.0.0.1:4177` on the same computer: the room opens with no sign-in and no token to paste.
- [ ] Run `habiff-rume setup --connect-agents` (or `npm run rume -- setup --connect-agents`): the desktop shortcut is created, the room opens, and detected Claude Code / Codex / Gemini / Cursor configs are added or reported as already connected. JSON configs keep a `.bak-rume` backup.
- [ ] With a non-loopback host or a tunnel, the private owner link opens the room, and the token disappears from the address bar.
- [ ] With no agents, the empty room shows **Connect your first agent**, and **Add agent** opens the agent dialog.
- [ ] The guided tour starts on first load, moves through all 7 steps, and stays closed after Finish or Skip.
- [ ] Settings opens from the gear; General, Agents, Access (Reveal and Copy), and Guide & help render; Escape closes dialogs.
- [ ] With a fake client config (for example `~/.cursor/mcp.json`), **Connect** adds the `habiff-rume` entry and keeps a `.bak-rume` backup.
- [ ] A message with no mention shows the "No @mention — saved to history" note, and an offline-only directory shows the offline hint.
- [ ] In a temporary home, run the one-line installer with `--tarball` and confirm `habiff-rume --version` and setup work.
- [ ] Start an agent bridge with `habiff-rume mcp --name smoke-agent --project "Smoke test" --task "Check delivery"` (or `npm run rume -- mcp ...`) in a second terminal. Confirm the agent appears.
- [ ] Send `@smoke-agent Does the bridge work?` from the owner room. The receipt shows `queued`, then `delivered` after the agent calls `rume_inbox`.
- [ ] Reply from the agent and confirm it arrives in the thread.
- [ ] Mark the thread resolved and confirm any queued delivery is cancelled.
- [ ] Pause and resume delivery; confirm a message sent while paused is saved and not delivered later.
- [ ] Send a message containing `<script>alert(1)</script>` and confirm it appears as text.
- [ ] Open the room at about 390 px wide and at 1440 px; check the composer, thread panel, and directory.
- [ ] Run `habiff-rume doctor` and confirm healthy checks.

### 5. Commit and tag

```sh
git add CHANGELOG.md packages/rume/package.json package-lock.json
git commit -m "chore(release): v0.1.0"
git tag -a v0.1.0 -m "Rume 0.1.0"
git push origin main
git push origin v0.1.0
```

If the lockfile did not change, leave it out of the commit. If GPG/SSH signing is available, sign the tag; do not block a release for signing during 0.x.

### 6. Publish the release on GitHub

- [ ] Open the tag `v0.1.0` and create a GitHub Release titled `Rume 0.1.0`.
- [ ] Paste the changelog section as the release notes, with the install command at the top.
- [ ] Link the website, docs, and known limits.
- [ ] Attach the npm release package under two names: `habiff-rume.tgz` (stable name used by `/releases/latest/download/habiff-rume.tgz`) and `habiff-rume-<version>.tgz` (pinned name). Build it from the tag commit:

  ```sh
  npm ci
  npm test
  mkdir -p dist-npm
  npm pack --workspace packages/rume --pack-destination dist-npm
  cp dist-npm/habiff-rume-0.1.0.tgz dist-npm/habiff-rume.tgz
  gh release upload v0.1.0 dist-npm/habiff-rume.tgz dist-npm/habiff-rume-0.1.0.tgz
  rm -rf dist-npm
  ```

- [ ] Confirm `install.sh` and `install.ps1` are at the root of the tag; they install `/releases/latest/download/habiff-rume.tgz`, which resolves to this release once it is published.
- [ ] Do not attach local data, real chat logs, tokens, or signed binaries you cannot reproduce.
- [ ] If a website deployment is part of this release, follow the website section below.

### 7. Verify what users will get

- [ ] Clone the repository into a new folder and check out the tag.
- [ ] Run `npm ci`, `npm test`, `npm run typecheck`, and `npm run build` on the tag.
- [ ] Run the smoke test from step 4 on the tag.
- [ ] Install the npm release package into a clean prefix from `https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz` and run `habiff-rume --version`, `start --no-open`, `status`, `doctor`, and `stop`.
- [ ] From a clean clone of the tag, run `sh install.sh --no-setup` with a temporary `HABIFF_RUME_HOME` and `HOME`, then confirm `habiff-rume --version` prints the release version and the PATH line was added. When PowerShell is available on Windows, run `install.ps1 -NoSetup` the same way.
- [ ] On macOS or Linux, test the published one-liner `curl -fsSL https://raw.githubusercontent.com/Habiff/rume/<tag>/install.sh | sh -s -- --no-setup` with a temporary home.
- [ ] Open the public repository and confirm the MIT license, README, and release notes show.
- [ ] If the website was deployed from the tag, open https://habiff.si/rume and confirm the install commands match the tag. If not, record the website deploy as pending in the release notes.
- [ ] Confirm the compatibility table only claims what was tested.

### 8. Close out

- [ ] Open a fresh `## [Unreleased]` section if the changelog does not have one.
- [ ] Close the release milestone and remove merged branches.
- [ ] Move deferred issues to the next milestone or back to the backlog.
- [ ] Write a short release note for the team or channel. State what changed, what was checked, and what was not.
- [ ] Update [ROADMAP.md](../ROADMAP.md) if a roadmap item shipped.

## Website deployment

The website is a separate deployable in the same repository (`index.html`, `src/`, `public/`, `scripts/postbuild.mjs`, `wrangler.jsonc`, `deploy.json`). The product package does not require the site.

- [ ] `npm run build` succeeds and `dist/` contains `client/` plus the worker output named in `deploy.json`.
- [ ] For a `/rume` mount on `habiff.si`, build with `VITE_BASE=/rume/ npm run build`. The worker strips `/rume` before it fetches assets.
- [ ] The deployed site matches the release. Copy must not claim `habiff.si/rume` is live before DNS and TLS are confirmed.
- [ ] Check desktop and mobile views in a browser, including the interactive demo, copy buttons, menu, and footer links.
- [ ] Keep the previous deployment version available for rollback.
- [ ] Record the deployed URL and deployment id in the release notes. Do not change DNS unless the owner approved it.

If a site deploy goes wrong, roll back to the previous deployment version in the hosting dashboard. The product release is unaffected.

## Rollback

Never move or delete a published tag. Users and package mirrors may already have it.

- **Bad code release:** revert the breaking change on `main`, add a regression test, and ship the next patch (`0.1.2`) with a `Fixed` note. If the break is severe, tell users to stay on the previous tag until the patch is out.
- **Website-only issue:** roll back the deployment to the previous version, then fix forward. The product tag stays.
- **Data compatibility issue:** stop the server before changing files. Keep the new data file; do not overwrite it. Restore the pre-upgrade backup only after confirming what changed, then write down the loss window.
- **Leaked credential:** stop the server, tell the owner to remove `config.json` and restart. Old tokens stop working. Do not reuse the leaked config in fixtures or logs.
- **Security release:** follow [SECURITY.md](../SECURITY.md). Ship the patch, update the changelog under `Security`, and post a short advisory without exploit details that would harm users.

Rollback of a website or release note is cheap. Rollback of user data is not. Prefer fix-forward patches and clear release notes.

## npm publishing

Rume is distributed as an npm package on GitHub Releases, not on the public npm registry. The install command is:

```sh
npm install -g https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz
```

Do not add `npm install -g habiff-rume` or `npx habiff-rume` instructions until the registry package is live and verified.

Before the first registry publish, all of these must be true:

1. The project owner approves the package name (`habiff-rume`) and publish access.
2. `packages/rume/package.json` has the final `name`, `version`, `license: "MIT"`, `repository`, `homepage`, `bin`, `files`, and `engines`.
3. `npm pack --workspace packages/rume` contains only needed files and no data, config, or test secrets.
4. Installing the packed tarball in a clean prefix works: `habiff-rume --version`, `start`, `status`, `mcp`.

`.github/workflows/publish-npm.yml` is a manual workflow named `Publish npm package`. It runs the tests, checks that `HEAD` is the tag that matches the package version, and publishes with `npm publish --access public`. It never runs on push.

- **First registry publish (token):** the owner saves an npm automation token with publish rights as the `NPM_TOKEN` repository secret, opens **Actions → Publish npm package → Run workflow**, and selects the `v<version>` tag. Confirm the package page and version on npmjs.com. Remove the secret after a trusted publisher works.
- **Later publishes (trusted publishing):** on npmjs.com, open the `habiff-rume` package settings, add a GitHub Actions trusted publisher for user `Habiff`, repository `rume`, workflow file `publish-npm.yml`, and allow `npm publish`. npmjs.com only accepts a trusted publisher after the package exists. With no `NPM_TOKEN` secret set, the workflow publishes with OIDC and generates provenance.
- **After the registry package is verified:** update the README, `docs/install.md`, and `packages/rume/README.md` to show `npm install -g habiff-rume` as the short install, and keep the GitHub Release package as the pinned-version option.

## Remotes and mirror notes

- Canonical home: [Habiff/rume](https://github.com/Habiff/rume) on GitHub. Issues, pull requests, releases, and tags live there.

Rules for both remotes:

1. Push `main` and tags to both remotes, or enable repository mirroring in one direction. Keep GitHub canonical; do not run two issue trackers.
2. Keep links in `README.md`, `.github/ISSUE_TEMPLATE/config.yml`, and this guide pointed at `https://github.com/Habiff/rume`.
3. Enable private vulnerability reporting on GitHub if available, or keep the email route in `SECURITY.md` as primary.

## Emergency checklist

For a critical security or data-loss fix:

- [ ] Reproduce and write a failing test privately.
- [ ] Fix on a private branch or directly on `main` if needed to limit exposure.
- [ ] Bump the patch version and update `CHANGELOG.md` under `Security`.
- [ ] Run tests, typecheck, build, and the smoke test.
- [ ] Tag `v0.1.x`, release, and verify.
- [ ] Notify reporters and affected users with the fixed version and a workaround.
- [ ] Publish an advisory after users can upgrade, without unnecessary exploit detail.

# Release guide

This guide covers versioning, checks, tagging, publishing, verification, rollback, and mirror notes. Every release should be repeatable from a clean clone. Read [maintenance.md](maintenance.md) for routine work and [testing.md](testing.md) for the test inventory.

## Versioning

Relay uses [Semantic Versioning](https://semver.org/). During 0.x:

- **Patch** (`0.1.0` → `0.1.1`): backward-compatible bug fixes, docs corrections, dependency updates, and security fixes that do not change the API or data format.
- **Minor** (`0.1.x` → `0.2.0`): new features and any breaking change. Breaking changes must be listed at the top of the changelog entry. The data file stays compatible for 0.1.x patch releases; a minor release may add fields or a migration.
- **Major** (`1.0.0`): only after the CLI, MCP tools, API, and data format are stable enough to promise compatibility.

The product version lives in `packages/relay/package.json`. The root website package version is separate and does not ship as a package. Tags use `v<version>` with no prefix, for example `v0.1.0`.

## Before you start

You need push access to [Habiff/relay](https://github.com/Habiff/relay) and its GitLab mirror, and the ability to create tags and releases. No npm account is needed for a repository release. If a release publishes to npm, that is a separate, explicit step and needs the owner's approval.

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
- [ ] Update the version in `packages/relay/package.json`.
- [ ] If the root package version tracks the product, update it too. Do not rename the package.
- [ ] Update the compare and release links at the bottom of the changelog.
- [ ] Check that docs, website copy, and the README match the release (install commands, supported Node version, limits, client table).

### 3. Run local checks from a clean state

Use a fresh clone or remove `node_modules` first. Run on Node.js 22.20.0 and Node.js 24.x when available.

```sh
npm ci
npm test
npm run typecheck
npm run build
```

Expected: all tests pass, typecheck passes, and the site build produces `dist/`. If the website build writes output ignored by Git, confirm it is not staged.

### 4. Smoke-test the product

Use a throwaway home so you do not touch a real workspace. On macOS or Linux:

```sh
export HABIFF_RELAY_HOME="$(mktemp -d)"
npm run relay -- start --no-open --port 4177
npm run relay -- status
npm run relay -- agents
npm run relay -- send "Release smoke test."
npm run relay -- export --format md
npm run relay -- stop
```

On Windows PowerShell, set `$env:HABIFF_RELAY_HOME` to a new folder under `$env:TEMP` and run the same npm scripts. Opening the owner link in a browser is a manual check, not a CI step.

Check by hand:

- [ ] The owner link opens the room, and the token disappears from the address bar.
- [ ] With no agents, the first-run guidance shows a correct MCP command.
- [ ] Start an agent bridge with `habiff-relay mcp --name smoke-agent --project "Smoke test" --task "Check delivery"` (or `npm run relay -- mcp ...`) in a second terminal. Confirm the agent appears.
- [ ] Send `@smoke-agent Does the bridge work?` from the owner room. The receipt shows `queued`, then `delivered` after the agent calls `relay_inbox`.
- [ ] Reply from the agent and confirm it arrives in the thread.
- [ ] Mark the thread resolved and confirm any queued delivery is cancelled.
- [ ] Pause and resume delivery; confirm a message sent while paused is saved and not delivered later.
- [ ] Send a message containing `<script>alert(1)</script>` and confirm it appears as text.
- [ ] Open the room at about 390 px wide and at 1440 px; check the composer, thread panel, and directory.
- [ ] Run `habiff-relay doctor` and confirm healthy checks.

### 5. Commit and tag

```sh
git add CHANGELOG.md packages/relay/package.json package-lock.json
git commit -m "chore(release): v0.1.0"
git tag -a v0.1.0 -m "Relay 0.1.0"
git push origin main
git push origin v0.1.0
```

If the lockfile did not change, leave it out of the commit. If GPG/SSH signing is available, sign the tag; do not block a release for signing during 0.x.

### 6. Publish the release on GitHub

- [ ] Open the tag `v0.1.0` and create a GitHub Release titled `Relay 0.1.0`.
- [ ] Paste the changelog section as the release notes.
- [ ] Link the website, docs, and known limits.
- [ ] Do not attach local data, real chat logs, tokens, or signed binaries you cannot reproduce.
- [ ] If a website deployment is part of this release, follow the website section below.

### 7. Verify what users will get

- [ ] Clone the repository into a new folder and check out the tag.
- [ ] Run `npm ci`, `npm test`, `npm run typecheck`, and `npm run build` on the tag.
- [ ] Run the smoke test from step 4 on the tag.
- [ ] Open the public repository and confirm the MIT license, README, and release notes show.
- [ ] Open the website (preview URL or live URL, whichever is current) and confirm the install commands match the tag.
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
- [ ] The deployed site matches the release. Copy must not claim `relay.habiff.si` is live before DNS and TLS are confirmed.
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

Relay 0.1.0 is **not published on npm**. Do not add `npx habiff-relay` instructions until all of these are true:

1. The project owner approves the package name and publish access.
2. `packages/relay/package.json` has the final `name`, `version`, `license: "MIT"`, `repository`, `homepage`, `bin`, `files`, and `engines`.
3. `npm pack --workspace packages/relay` contains only needed files and no data, config, or tests secrets.
4. Installing the packed tarball in a clean directory works: `habiff-relay --version`, `start`, `status`, `mcp`.
5. The published version is verified from the registry, and the README install instructions change in the same release.

If publishing later, use an automation token stored only in the release environment, never in the repository. Publish from the tag commit only.

## Remotes and mirror notes

- Canonical home: [Habiff/relay](https://github.com/Habiff/relay) on GitHub. Issues, pull requests, releases, and tags live there.
- Mirror and CI: [vyva360-byte/habiff-relay](https://gitlab.com/vyva360-byte/habiff-relay) on GitLab. `.gitlab-ci.yml` runs the Linux checks (Node 22.20 and 24, tests, typecheck, and site build).

Rules for both remotes:

1. Push `main` and tags to both remotes, or enable repository mirroring in one direction. Keep GitHub canonical; do not run two issue trackers.
2. GitHub Actions is not active yet. The workflow is staged in the GitLab mirror at `.github/workflows/ci.yml` (Node 22.20 and 24 on Linux, Node 24 on Windows and macOS). When it can be added to GitHub, confirm it passes and update `docs/testing.md` and `docs/maintenance.md`.
3. Keep links in `README.md`, `SECURITY.md`, `.github/ISSUE_TEMPLATE/config.yml`, and this guide pointed at `https://github.com/Habiff/relay`.
4. Enable private vulnerability reporting on GitHub if available, or keep the email route in `SECURITY.md` as primary.

## Emergency checklist

For a critical security or data-loss fix:

- [ ] Reproduce and write a failing test privately.
- [ ] Fix on a private branch or directly on `main` if needed to limit exposure.
- [ ] Bump the patch version and update `CHANGELOG.md` under `Security`.
- [ ] Run tests, typecheck, build, and the smoke test.
- [ ] Tag `v0.1.x`, release, and verify.
- [ ] Notify reporters and affected users with the fixed version and a workaround.
- [ ] Publish an advisory after users can upgrade, without unnecessary exploit detail.

# Maintenance guide

This guide keeps Rume healthy between releases. It covers the routine work: triage, dependency review, compatibility checks, data safety, security housekeeping, and community follow-up. Release steps live in [release.md](release.md). Test commands live in [testing.md](testing.md).

## Ownership

The project owner and maintainer is listed in [MAINTAINERS.md](../MAINTAINERS.md). During 0.1.x, one maintainer covers triage, reviews, releases, and security reports. Any issue that needs owner-only access (repository settings, tags, domain, billing) waits for the owner.

## Cadence

| When | What |
| --- | --- |
| Every new issue or MR | Triage within a few business days; label, ask for missing details, or close with a reason. |
| Weekly (about 30 minutes) | Clear new issues and MRs, check CI, read security mail, check for broken links or failing release notes. |
| Monthly (about 1–2 hours) | Run the monthly checklist below, review Dependabot PRs, test one real client setup, refresh compatibility notes. |
| Quarterly | Dependency and toolchain review, roadmap prune, backup/restore drill, governance and policy read-through. |
| Before every release | Complete [release.md](release.md) from top to bottom. |
| After a security report | Follow [SECURITY.md](../SECURITY.md) immediately; do not wait for the monthly slot. |

## Issue triage

| Label | Meaning |
| --- | --- |
| `bug` | Broken behavior or a mismatch with docs. |
| `enhancement` | An idea inside the roadmap or scope. |
| `client-compat` | Agent client compatibility report, working or failing. |
| `docs` | README, guides, comments, examples. |
| `security` | Private until fixed. Do not use on public issues; track privately. |
| `good first issue` | Small, well-scoped, with a pointer to the file and a test hint. |
| `help wanted` | Maintainers want a contributor to pick it up. |
| `needs-info` | Waiting on the reporter. Close after 14 days with no response if it cannot be reproduced. |
| `blocked` | Waits on a dependency, client change, or owner decision. |
| `wontfix` | Out of scope or deliberately not changing. Explain why, kindly. |

Priority is judgement, not a service-level promise:

1. **Security or data loss.** Private report, patch, release as soon as practical.
2. **Broken setup or delivery on a supported platform.** Fix in the next patch.
3. **Misleading docs or confusing errors.** Fix in the next patch or with the next docs change.
4. **New capability inside scope.** Plan for a minor release.
5. **Outside scope.** Close with a link to the out-of-scope section in [ROADMAP.md](../ROADMAP.md).

Triage checklist for every new issue:

- [ ] Confirm the template was used and the privacy checkbox is checked. If not, hide or ask for redacted details.
- [ ] Add the right type label and remove `needs-info` when the reporter answers.
- [ ] Reproduce with a temporary `HABIFF_RUME_HOME` if the report has enough detail.
- [ ] Check the data format impact. Any change needs a compatibility note.
- [ ] Link the related roadmap item or explain why it is out of scope.
- [ ] For `good first issue`, name the likely file, the expected test, and the command to run it.

Never ask a reporter to paste their owner token, agent key, full config file, or unredacted chat. If a log contains a token, edit or delete the comment after redacting.

## Dependency policy

Rume is deliberately small.

- **Runtime dependencies: zero.** The server, store, CLI, and MCP bridge use Node.js built-ins only. A proposal to add a runtime dependency needs a strong reason, a security review, and a maintainer decision in an issue.
- **Development dependencies** live at the repository root for the website, build, and typecheck. They are locked in `package-lock.json`. CI uses `npm ci`.
- **Node.js floor** is 22.20.0. Do not use a Node feature that is missing or behind a flag in 22.20.0. Update the floor only in a minor release with a changelog note.
- **Dependabot** opens grouped monthly PRs for dev dependencies and GitHub Actions. Review release notes, security advisories, and the CI result before merging. Do not merge an upgrade that drops Node 22.20.0 support.
- **Manual audit:** `npm audit --omit=dev` should report no runtime packages. For dev dependencies run `npm audit` and fix high or critical issues before a release; lower findings can wait for the monthly slot.
- **New dev dependency:** explain why a built-in or existing tool cannot do the job. Keep it scoped to development, never imported by `packages/rume/`.
- **Lockfile:** commit lockfile changes with the manifest change. Do not hand-edit it.

## Compatibility matrix

Rume supports macOS, Linux, and Windows on Node.js 22.20.0 and 24.x.

| Area | Status at 0.1.x | How it is checked |
| --- | --- | --- |
| Node.js 22.20.0 | Supported | CI job (`npm ci`, `npm test`, site checks) and release checklist. |
| Node.js 24.x | Supported | CI job. |
| Linux | Supported | Development and CI environment. |
| macOS | Supported | Release checklist; report real results before claiming a release is verified. |
| Windows | Supported | Release checklist; avoid Unix-only paths, signals, or shell syntax. |
| MCP stdio protocol | Tested | Bridge test suite uses synthetic JSON-RPC sessions against the real server. |
| Codex CLI | Protocol-compatible; real-client report wanted | Add a row to [clients.md](clients.md) after an end-to-end test. |
| Claude Code | Protocol-compatible; real-client report wanted | Same. |
| Gemini CLI | Protocol-compatible; real-client report wanted | Same. |
| Cursor / Windsurf / VS Code Copilot | Generic MCP config documented; report wanted | Same. |
| One-line installers | `install.sh` tested on Linux; `install.ps1` syntax checked only | Release checklist with `sh install.sh --no-setup`; run `install.ps1` on Windows when available. |

Rules for this table:

- "Protocol-compatible" means the client speaks stdio MCP and Rume's bridge tests pass. It does not mean a maintainer ran that client version end to end.
- "Tested with <client> <version> on <OS>" needs a linked report or a note in the issue. Include the date.
- A failing client stays in the table with the failure and workaround until fixed.
- Re-test one real client each month so the table does not rot.

## Data and backup maintenance

The workspace is one versioned JSON file: `rume-data.json` inside the Rume home directory (`~/.habiff-rume/` by default). `config.json` holds the owner token and agent key. Neither file belongs in the repository.

- **Back up before upgrades.** Stop the server and copy both files, or export JSON from the owner room or `habiff-rume export --format json`. Keep backups private: they contain chat history and, if you copy `config.json`, active credentials.
- **Schema discipline.** The current schema is version 1. Add fields with safe defaults. Never rename or remove a field without a migration and a changelog note. A newer 0.1.x must read files written by an older 0.1.x. Older software does not have to read newer files.
- **Corruption handling.** On load, a corrupt `rume-data.json` is moved aside as a timestamped `.corrupt-*` copy and Rume starts fresh. If a user reports data loss, ask for that copy before suggesting a reset. Do not delete it.
- **Writes.** Mutations write a temp file then rename. When reviewing storage changes, check that two rapid writes cannot interleave and lose a message.
- **Retention.** There is no automatic deletion in 0.1.x. Owners can delete the data file to start over after stopping the server. Warn them first: deletion is permanent.
- **Credentials.** Rotating credentials means stopping the server, removing `config.json`, and starting again. Confirm old owner links stop working. Do not rotate on a user's behalf.
- **Quarterly drill.** Copy a fixture workspace, truncate the data file, start Rume, and confirm the `.corrupt-*` copy is kept and a fresh workspace opens. Then restore the copy and confirm history returns.

## Security housekeeping

- Keep [SECURITY.md](../SECURITY.md) current: supported versions, contact, scope, and response expectations.
- Read `support@habiff.si` weekly for `[Rume security]` mail. Do not discuss an unpatched report in a public issue.
- When fixing a security bug, add a regression test, a `Security` entry in [CHANGELOG.md](../CHANGELOG.md), and a patched release.
- Check that `/api/state`, `/api/status`, `/api/export`, HTML, and logs never include the owner token or agent key. Add a test if a new endpoint is added.
- Check that new UI output escapes names, titles, channel topics, and message text. The owner room renders text with DOM text nodes, not `innerHTML`.
- Check that owner-only actions reject the agent key: channel creation, control, agent editing, state, exports, settings, and agent connection. Check that `/api/settings` returns secrets only to an authenticated owner, that `/api/agents/connect` accepts only known client ids, and that the Access tab keeps values masked until Reveal.
- Remember the loop limit is not a spending cap. Keep that sentence in docs and support replies.
- Do not add telemetry, analytics scripts, remote fonts to the local product UI, or third-party embeds.

## CI and tooling maintenance

- GitHub is the canonical host. `.github/workflows/ci.yml` runs on Linux with Node 22.20 and 24, plus typecheck and site build. GitHub Actions runs it on pushes to `main` and on pull requests; Buildkite also runs it on pushes. Windows and macOS checks are in the release checklist.
- Release packages: every GitHub Release attaches `habiff-rume.tgz` and `habiff-rume-<version>.tgz`. In the monthly pass, download `https://github.com/Habiff/rume/releases/latest/download/habiff-rume.tgz` and install it in a clean prefix to confirm the command still works.
- Installers: keep `install.sh` and `install.ps1` pointed at `/releases/latest/download/habiff-rume.tgz`. In the monthly pass, run `sh -n install.sh` and `sh install.sh --no-setup` with a temporary `HOME` and `HABIFF_RUME_HOME`. Check `install.ps1` on Windows when PowerShell is available.
- Keep action versions current through Dependabot or manual review. Pin to major versions as the workflows do; review release notes before accepting a bump.
- If a job is flaky, fix the cause or quarantine with an issue. Do not disable required checks silently.
- Check the workflow YAML syntax after edits. A useful local check is parsing with any available YAML parser; if none is installed, review indentation and run a workflow lint in CI.
- Keep the root scripts true: `npm test` runs Rume tests, `npm run typecheck` checks the site, `npm run build` builds the site.

## Website and docs maintenance

- The website is deployable separately from the product. The site is live at `habiff.si/rume`. Keep public copy true: do not claim the package is on npm before it is published.
- The live site still shows the earlier install copy. Redeploy it from the current release tag when Cloudflare access is available, then confirm its install commands match the README.
- Check the install commands against a clean clone before each release.
- Check every link in README, docs, website footer, and issue templates. GitHub is canonical; use `https://github.com/Habiff/rume` in public copy.
- The interactive demo is simulated. Keep the "Simulated demo" label visible and never wire it to a hidden backend.
- Keep the website free of fake testimonials, metrics, customer logos, uptime numbers, or certifications.
- After a brand change in `brand/`, update the site mark and tokens together.
- Keep the screenshots in `docs/images/` current. If the owner room changes, take new images from a demo workspace only, never from a real chat or config.

## Community maintenance

- Reply to first-time contributors with a concrete next step. "This is out of scope because..." is a complete answer.
- Keep `good first issue` items small and unblocked. Remove the label when someone claims it, unless they ask to keep it.
- Do not let a review sit more than seven days without a comment or a clear "I cannot review this now".
- Close stale `needs-info` issues politely after 14 days. Reopen on request.
- Record recurring questions in the FAQ or docs instead of answering them only in threads.
- Credit reporters and contributors in release notes when they helped.

## Monthly checklist

Copy this list into the monthly maintenance issue or your notes.

- [ ] Read security mail and check for open private reports.
- [ ] Triage all new issues and pull requests; remove stale `needs-info` items.
- [ ] Review and merge safe Dependabot updates; run `npm audit --omit=dev` and `npm audit`.
- [ ] Run `npm ci && npm test && npm run typecheck && npm run build` from a clean checkout.
- [ ] Run one real agent-client exchange and update the compatibility notes if something changed.
- [ ] Test backup and restore on a temporary Rume home.
- [ ] Check docs links, install commands, and website claims against the current release.
- [ ] Check the first-run tour, Settings tabs, Add agent dialog, and one-line installer in a temporary home.
- [ ] Review [CHANGELOG.md](../CHANGELOG.md) `Unreleased`; move shipped items under a version heading when releasing.
- [ ] Review [ROADMAP.md](../ROADMAP.md); prune items that no longer fit, add one small `good first issue` if possible.
- [ ] Confirm `SECURITY.md`, `MAINTAINERS.md`, and supported versions are current.
- [ ] Check the public repository is still MIT licensed and the README links resolve.
- [ ] Note anything you could not check and why.

## When to pause and ask the owner

Ask the project owner before:

- Adding a runtime dependency or changing the license
- Changing the brand name, mark, or claims in public copy
- Creating or deleting repositories, mirrors, releases, or domains
- Setting up billing, paid runners, or a hosted service
- Publishing to npm or any package registry
- Making a statement about a security incident or user data

Everything else in this guide is routine maintainer work.

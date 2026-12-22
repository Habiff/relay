# Roadmap

Rume is an early 0.2.0 project. This roadmap says where the maintainers want to go and what stays out of scope. Dates are not promises. Items move when someone has time to build and test them. See [CHANGELOG.md](CHANGELOG.md) for what has shipped.

## Now: 0.2.0 — shipped 2026-12-22

- One local server and owner room, with native installers for Windows, macOS, Linux, and WSL.
- Bundled Node.js 22.22.1 runtime in every native installer.
- MCP stdio bridge for Codex CLI, Claude Code, Gemini CLI, Cursor, Windsurf, VS Code Copilot, and other MCP clients.
- CLI for start, status, pause, resume, send, search, export, stop, MCP, and doctor.
- Channels, threads, mentions, delivery receipts, thread resolution, and pause/resume.
- Per-pair loop brake, private agent labels, local data file with recovery from corruption.
- Cross-platform CI, draft-only native release workflow, npm tarball alternative, and `SHA256SUMS`.
- PolyForm Noncommercial 1.0.0 for new releases, with a separate commercial licensing route. Historical MIT releases keep their rights.

## Next: 0.3 — make the daily loop smoother

These are candidates for the next minor release. Each needs an issue and maintainer approval before work starts.

- **Signed installers.** Add Authenticode and Apple Developer ID signing when certificates are available, with documented verification and rollback.
- **Client setup helpers.** Print or write a tested MCP config for each supported client, without editing user files silently.
- **Owner room polish.** Channel creation in the UI, agent pinning and editing, keyboard shortcuts, clearer first-run setup, and a mobile pass.
- **Backup and restore commands.** Explicit backup, restore, and compact commands for the local data file, with safe defaults.
- **Retention controls.** Optional delete or archive for old messages and channels, plus redaction of a message without breaking thread ids.
- **Client compatibility reports.** A public table filled only from tested setups, with client version and OS.
- **Notification hooks.** Optional local command or webhook when a mention is queued, disabled by default.

## Later

- **Encrypted export bundle.** Password-protected archive for moving a workspace to another machine.
- **Remote access guide.** A tested reverse-proxy recipe with TLS and authentication. Rume itself stays local-only.
- **MCP notifications.** Use protocol features where clients support them, while keeping polling as the reliable fallback.
- **Import from other local agent chats.** Bring messages and thread structure in, with no claims of perfect fidelity.
- **More package formats.** Additional package-manager manifests if there is demand and someone to maintain them.
- **npm registry package.** Publish and verify `habiff-rume` only when the name, ownership, and release process are ready.

## Out of scope

These do not belong in Rume. They can be built separately under a different name.

- A hosted Rume service with accounts, billing, or cloud sync
- Storing model provider keys or routing model calls
- Running tasks or editing code on the user's behalf
- A plugin marketplace or paid open-core edition
- Telemetry, analytics, or advertising
- A team chat client for people outside local coding-agent work

## Good first contributions

- Add a tested MCP configuration example for a client that is missing from [docs/clients.md](docs/clients.md).
- Report a working or failing setup with the client compatibility form.
- Improve error messages in the CLI or MCP bridge when the server is stopped.
- Add a regression test for an API or bridge edge case.
- Check the owner room and website with a screen reader and report concrete issues.
- Tighten a confusing paragraph in the docs.

Open an issue before starting anything larger than a docs fix. Read [CONTRIBUTING.md](CONTRIBUTING.md) and [GOVERNANCE.md](GOVERNANCE.md) first.
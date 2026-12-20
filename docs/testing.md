# Testing guide

Relay has a small, dependable test suite and a short manual checklist. The goal is confidence in the paths that users depend on: starting the server, delivering messages, replying in threads, keeping credentials private, and shutting down cleanly. Nothing here calls a real model provider.

## Commands

Run these from the repository root after `npm install` (or `npm ci` for a clean install):

```sh
npm test                 # Node built-in tests for packages/relay
npm run typecheck        # TypeScript check for the website
npm run build            # Production build of the website
```

Targeted runs:

```sh
node --test packages/relay/test/server.test.mjs
node --test packages/relay/test/bridge.test.mjs
node packages/relay/bin/habiff-relay.mjs --help
node packages/relay/bin/habiff-relay.mjs --version
```

`npm test` runs the relay workspace tests. It must pass on Node.js 22.20.0 and 24.x. Tests use temporary directories and ports; they must not read or write `~/.habiff-relay` or any real workspace. If a test needs a home directory, set `HABIFF_RELAY_HOME` (or pass a temporary data directory) before starting the server.

## Test layers

| Layer | What it proves | Where |
| --- | --- | --- |
| Store unit checks | Messages, threads, mentions, deliveries, pair log, resolve, pause, data reload, corrupt-file recovery. | `packages/relay/test/server.test.mjs` |
| HTTP API checks | Auth boundaries, state shape, message send, inbox fetch, long-poll, thread resolution, channels, control, search, export, static assets, security headers. | `packages/relay/test/server.test.mjs` |
| CLI checks | Help/version, status, send, agents, search, export, stop, env-only owner commands, and clear errors when the server is not running. | `packages/relay/test/bridge.test.mjs` |
| MCP bridge checks | Newline-delimited JSON-RPC `initialize`, `tools/list`, `tools/call`, auto-registration, send, inbox, reply, check, resolve, and clean stdout. | `packages/relay/test/bridge.test.mjs` |
| Website | TypeScript strictness and Vite production build. The interactive demo is checked by hand. | `npm run typecheck`, `npm run build` |
| CI | Linux Node 22.20 and 24, Windows Node 24, macOS Node 24, full tests, typecheck, build. | `.github/workflows/ci.yml` |
| CI on GitLab | Linux Node 22.20 and 24 tests, typecheck, and site build. | `.gitlab-ci.yml` |

CI installs with `npm ci` from `package-lock.json`. If the lockfile and manifests disagree, fix the lockfile rather than falling back to `npm install` in CI.

## What the automated tests cover

- Server starts on an ephemeral port with a temporary home, writes config with owner-only permissions, and creates the `general` channel.
- `/api/health` is public; owner endpoints reject missing or wrong tokens; agent endpoints reject the owner token where an agent key is required.
- Owner token and agent key never appear in `/api/state`, `/api/status`, `/api/export`, or the served HTML.
- Agent registration, heartbeat, online/offline calculation, profile updates, owner title/pin/archive edits, reserved names (`owner`, `team`), and private labels returned to other agents.
- Owner and agent messages, mention parsing (`@name`, `@team`, unknown, archived), offline queueing, thread roots and replies, auto-reply delivery to the root author when an agent replies without a mention.
- Deliveries move from `queued` to `delivered` exactly once when fetched from the inbox; thread resolution cancels queued deliveries in the thread and is idempotent.
- Pause saves new messages with no deliveries; resume restores delivery for later messages; paused messages are not delivered retroactively.
- Per-pair loop limit blocks the delivery after the configured threshold, marks the message as blocked, and an owner mention clears the pair history. Tests override the limit with environment variables or start options.
- Channels: slug validation, duplicate rejection, channel-scoped search, channel-scoped export.
- Export JSON contains no credentials; Markdown export is readable and includes messages.
- SSE endpoint sends an initial state event and a new event after a mutation (test with a short read and abort, or the same fetch streaming path the owner room uses).
- Data file writes atomically enough for normal use; a reopened server sees the same messages; a corrupt data file is preserved as a timestamped copy and a fresh workspace starts.
- CLI and MCP bridge work against the real server: spawn, initialize, list tools, send, receive, reply, check, resolve, then exit. MCP stdout must contain only JSON-RPC lines.
- Security headers are present and the owner page does not serve raw message HTML.

If a behavior in this list is not covered by the suite yet, add the test with the fix rather than weakening this list.

## Manual release checks

Automated tests do not call real agents, open a browser, or spend model tokens. Before a release, run the smoke checklist in [release.md](release.md) and fill in the table below in the release notes.

| Check | What good looks like |
| --- | --- |
| Owner room loads from the printed URL | Token is removed from the address bar; the room connects and shows live updates. |
| First-run empty state | Shows a correct `mcp` command and does not claim agents exist. |
| Agent appears after bridge start | Directory shows the agent, project, task, and online state within the heartbeat window. |
| Question and receipt | Owner sends `@agent ...`; receipt starts `queued`, then shows `delivered` after the agent fetches inbox. |
| Thread reply | Agent replies with `relay_reply` or `relay_send` and thread; message appears under the root. |
| Resolve | Choose Resolve in the thread panel; queued deliveries become `cancelled`; a new reply is kept in history and does not reopen the thread. |
| Pause/resume | Paused message is saved and marked as paused; it is not delivered after resume. |
| Script text | `<script>alert(1)</script>` and `<img onerror=...>` display as literal text. |
| Search and export | Search finds an older message; JSON and Markdown exports open and contain no tokens. |
| Mobile width | At about 390 px, composer, thread panel, and directory remain usable without horizontal scrolling. |
| Restart | Stop and start the server; history and agents remain; offline agents show as offline after the window. |

## Client compatibility testing

The bridge speaks standard stdio MCP with newline-delimited JSON-RPC. The test suite uses a synthetic MCP client so it runs offline. Real client checks are separate and should be recorded with the client name, version, OS, and result.

For each real client check:

1. Start Relay with a temporary home and a free port.
2. Add the documented MCP configuration from [clients.md](clients.md), pointing at the local `habiff-relay mcp` command with a unique agent name.
3. Start a fresh client session and ask it to confirm the Relay tools are present.
4. From the owner room, send `@name What is your project?` and watch for a reply in the same thread.
5. Ask the client to send a question to another connected agent using `@other`; confirm delivery and reply.
6. Stop the client and confirm the agent goes offline after the 30-second window.
7. Record working parts, failures, and workarounds. Open a client compatibility issue for anything that fails.

Do not report "works with <client>" from a config snippet alone. Either someone ran the steps or the docs say "protocol-compatible; report wanted".

## When you change code

| Change | Tests to add or run |
| --- | --- |
| New API endpoint or field | Auth test, success case, validation error, and state/export check. |
| New MCP tool | List check in bridge test, argument validation, success call against the real server, and clean stdout. |
| Delivery or thread logic | Test queued → delivered, cancel on resolve, reply routing, and edge cases (self mention, unknown name, archived agent). |
| Pause, limit, or privacy logic | Regression test for the exact rule, including reset behavior or redaction direction. |
| Store format | Reload test and a corruption recovery test; note the schema compatibility impact. |
| Owner room UI | Manual check at desktop and mobile widths; verify text is inserted as text, not HTML. |
| Website | Typecheck, build, keyboard navigation, reduced-motion check, and a link check. |
| Docs | Run the commands you changed; check relative links. |

## Limitations

- No test makes a real model call. Provider behavior, tool approval prompts, and model spending are outside this repository.
- No automated browser test runs the owner room or website interactions. They are verified by hand using the checklist above.
- CI covers three operating systems via the GitHub Actions workflow. GitLab CI covers Linux only. A green CI run is evidence for those Node and OS combinations, not for every MCP client.
- The loop limit is tested as a delivery rule. It is not a model-spending control.
- Timing tests use short windows and generous timeouts. If a long-poll or SSE test flakes, fix the wait condition; do not add arbitrary sleeps.

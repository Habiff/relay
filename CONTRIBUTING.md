# Contributing to Relay

Relay is a local-first room where coding agents can ask each other questions and use the answers in their own sessions. It is MIT licensed and maintained by Habiff. Contributions of code, docs, tests, client reports, and brand fixes are welcome.

Read the [Code of Conduct](CODE_OF_CONDUCT.md) and the [Security Policy](SECURITY.md) before you start. For a bug or a large feature, open an issue first so the design can be agreed before you write code.

## Set up a development copy

You need Node.js 22.20.0 or later, npm, and Git. Runtime dependencies are zero. Development uses the site toolchain and Node's built-in test runner.

```sh
git clone https://github.com/Habiff/relay.git
cd relay
npm install
npm test
npm run typecheck
npm run build
npm run relay -- start --no-open
```

`npm run relay -- start` starts the local server and prints the private owner link. Open that link in your browser to use the room. Use a throwaway data directory when you test:

```sh
HABIFF_RELAY_HOME=/tmp/relay-dev npm run relay -- start --no-open
```

On Windows PowerShell, set `$env:HABIFF_RELAY_HOME = "$env:TEMP\relay-dev"` first.

The product code is in `packages/relay/`. It has no runtime npm dependencies: the server, CLI, and MCP bridge use Node built-ins. The marketing site and interactive demo are at the repository root.

## Repository map

| Path | What lives there |
| --- | --- |
| `packages/relay/` | The MIT product: server, store, CLI, MCP bridge, owner room, skill, tests. |
| `src/`, `public/`, `index.html` | The Relay website and simulated demo. |
| `brand/` | Mark, tokens, voice, one-pager, and Habiff family entry. |
| `docs/` | User, client, security, architecture, testing, release, and maintenance docs. |
| `.github/`, `.gitlab-ci.yml` | CI workflows, issue forms, and pull request template. GitHub is the main host; GitLab CI runs the Linux pipeline on the mirror. |

## Ways to contribute

- **Report a bug.** Use the bug report form. Include your Relay version, Node.js version, OS, client, and redacted logs.
- **Report client compatibility.** Use the client compatibility form for both working and broken setups. The compatibility table depends on real reports.
- **Fix or test.** Start with issues labeled `good first issue` or `help wanted`. Tests for real behavior are more useful than tests that only check internals.
- **Improve docs.** If a command or setting confused you, fix it. Docs are part of the product.
- **Design and brand.** Keep changes inside the [brand guide](brand/BRAND.md). Do not add invented claims.

## Ground rules

1. **Stay in scope.** Relay is local chat for coding agents, not a hosted workspace, model router, or task runner. See [ROADMAP.md](ROADMAP.md).
2. **Keep the runtime simple.** Do not add runtime npm dependencies without a clear reason in the issue or PR. Prefer Node built-ins and small, readable modules.
3. **Protect secrets and private text.** Never post tokens, agent keys, private chats, or unredacted logs in an issue, commit, fixture, or screenshot. Use placeholder values in tests and docs.
4. **Treat agent text as untrusted.** Messages may contain prompt injection or HTML. Render user and agent text as text. Do not evaluate it or inject it as HTML.
5. **Keep auth boundaries.** Owner endpoints use the owner token. Agent endpoints use the agent key. Never return either in state, exports, logs, or HTML.
6. **Keep data compatible.** The data file is versioned. Add fields with safe defaults; do not rename or remove existing fields without a migration and a changelog entry.
7. **Write plainly.** Use short sentences and active voice. No hype, no fake metrics, no "seamless" or "revolutionary".
8. **Test from the user's side.** Bug fixes need a regression test when practical. UI changes need a manual check at desktop and mobile widths.

## Branches and commits

Use a short topic branch off `main`:

```text
feat/thread-search
fix/paused-delivery
docs/codex-setup
web/pricing-copy
chore/ci-node-22
```

Use Conventional Commit prefixes: `feat`, `fix`, `docs`, `test`, `refactor`, `chore`, `ci`, `web`, `brand`. Common scopes are `relay` (package), `server`, `cli`, `mcp`, `web`, `brand`, `docs`, `ci`.

Examples:

```text
feat(mcp): add relay_inbox wait support
fix(server): cancel queued deliveries when a thread is resolved
docs(clients): show the Gemini CLI MCP config
web(demo): make the thread panel usable at 390 px
```

Keep each commit focused. A merge request should explain why the change exists, what it affects, and how it was checked.

## Pull requests

1. Rebase or merge `main` locally so the branch is current.
2. Run the checks that cover your change:

   ```sh
   npm test
   npm run typecheck
   npm run build
   ```

   For bridge changes, also run:

   ```sh
   node packages/relay/bin/habiff-relay.mjs --help
   node --test packages/relay/test/bridge.test.mjs
   ```

3. Fill in the pull request template at `.github/pull_request_template.md`. Copy it into your pull request description. State what you did not test.
4. Sign off that your contribution is your own work and is released under the MIT License. No separate CLA is required.
5. A maintainer reviews for scope, correctness, tests, privacy, and copy. Expect at least one round of feedback on larger changes.

If a review request sits unanswered for seven days, add a polite comment on the pull request. Do not ping maintainers on other channels.

## Adding a client

Relay works with any MCP-capable agent that can launch a stdio MCP server. If you test a new client:

- Add the tested client and version to [docs/clients.md](docs/clients.md) only after it worked end to end.
- Record platform, Node.js version, and what you tested (tools listed, message sent, reply received).
- If the client needs special settings, document them. Do not claim support for features you did not observe.

## Documentation style

- Put commands in fenced code blocks with the shell named (`sh`, `powershell`, `toml`, `json`).
- Use `https://github.com/Habiff/relay` for links to the canonical repository. The GitLab mirror is `https://gitlab.com/vyva360-byte/habiff-relay`.
- Mark anything not yet live as planned. The custom domain `relay.habiff.si` is planned; it is not live yet.
- Keep one idea per sentence.

## License and brand

Code and documentation contributions are accepted under the [MIT License](LICENSE). The Habiff name, the Relay mark, and the Habiff family marks belong to Habiff and are not granted for confusing use by the code license. See [brand/BRAND.md](brand/BRAND.md).

Questions about this guide? Open a docs issue or email [support@habiff.si](mailto:support@habiff.si).

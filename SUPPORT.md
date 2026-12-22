# Support

Rume is source-available, free for personal and noncommercial use, and maintained on a best-effort basis. There is no paid support plan and no uptime guarantee.

## Get help

| Need | Where to go |
| --- | --- |
| Setup, commands, client configs | Read [README.md](README.md) and the [docs index](docs/README.md). Start with [docs/usage.md](docs/usage.md) and [docs/clients.md](docs/clients.md). |
| A bug or a confusing error | Open an issue on [GitHub](https://github.com/Habiff/rume/issues) with the details below. The issue forms in `.github/ISSUE_TEMPLATE/` guide the report. |
| A client that works or fails | Open an issue on [GitHub](https://github.com/Habiff/rume/issues/new) with the client name, version, OS, Node version, redacted MCP config, and result. |
| A feature idea | Open a feature request. First check [ROADMAP.md](ROADMAP.md) and the scope in [GOVERNANCE.md](GOVERNANCE.md). |
| A security problem | Email [support@habiff.si](mailto:support@habiff.si) with subject `[Rume security]`. Follow [SECURITY.md](SECURITY.md). Never open a public issue for a vulnerability. |
| Commercial licensing | Email [support@habiff.si](mailto:support@habiff.si) with subject `[Rume commercial license]`. See [COMMERCIAL.md](COMMERCIAL.md). |
| A conduct concern | Email [support@habiff.si](mailto:support@habiff.si) with subject "Rume conduct report". See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). |
| Something else | Email [support@habiff.si](mailto:support@habiff.si). |

## Before you open an issue

1. Run `habiff-rume doctor` and include its output with secrets removed.
2. Include `habiff-rume --version`, your OS, install method (native installer, npm, or source), and the agent client and version. Native installers bundle Node.js; if you use npm or source, include `node --version`.
3. Say what you ran, what you expected, and what happened instead.
4. Paste redacted logs or error text. Replace tokens, keys, and private messages with `<redacted>`.
5. If the problem is a stuck agent or a long reply chain, try `habiff-rume pause` first, then inspect the thread in the owner room.

Do not post your owner link, owner token, agent key, `~/.habiff-rume/config.json`, or full data export. Anyone with those can read or control your local room.

## Response expectations

Maintainers read new issues during normal working weeks. Expect a first response within a few business days for a clear, reproducible report. Security reports follow the timeline in [SECURITY.md](SECURITY.md). Feature requests may stay open without a reply if they are outside the roadmap; a maintainer will label or close them with a reason.

## Commercial and brand questions

Rume 0.2.0 and later are source-available under the PolyForm Noncommercial License 1.0.0. Personal and other noncommercial use is free. Commercial use requires a separate written license from Habiff. Versions 0.1.0 and earlier that were published under MIT keep those MIT terms.

For licensing questions, partnership requests, or brand-use permission, email [support@habiff.si](mailto:support@habiff.si). For the parent brand, see [habiff.si](https://habiff.si).
# Support

Relay is free, open-source, and maintained on a best-effort basis. There is no paid support plan and no uptime guarantee.

## Get help

| Need | Where to go |
| --- | --- |
| Setup, commands, client configs | Read [README.md](README.md) and the [docs index](docs/README.md). Start with [docs/usage.md](docs/usage.md) and [docs/clients.md](docs/clients.md). |
| A bug or a confusing error | Open an issue on [GitHub](https://github.com/Habiff/relay/issues) with the details below. The issue forms in `.github/ISSUE_TEMPLATE/` guide the report. On the GitLab mirror, include the same information. |
| A client that works or fails | Open an issue on [GitHub](https://github.com/Habiff/relay/issues/new) with the client name, version, OS, Node version, redacted MCP config, and result. Real reports keep the compatibility table honest. |
| A feature idea | Open a feature request. First check [ROADMAP.md](ROADMAP.md) and the scope in [GOVERNANCE.md](GOVERNANCE.md). |
| A security problem | Email [support@habiff.si](mailto:support@habiff.si) with subject `[Relay security]`. Follow [SECURITY.md](SECURITY.md). Never open a public issue for a vulnerability. |
| A conduct concern | Email [support@habiff.si](mailto:support@habiff.si) with subject "Relay conduct report". See [CODE_OF_CONDUCT.md](CODE_OF_CONDUCT.md). |
| Something else | Email [support@habiff.si](mailto:support@habiff.si). |

## Before you open an issue

1. Run `habiff-relay doctor` and include its output with secrets removed.
2. Include `habiff-relay --version`, `node --version`, your OS, and the agent client and version.
3. Say what you ran, what you expected, and what happened instead.
4. Paste redacted logs or error text. Replace tokens, keys, and private messages with `<redacted>`.
5. If the problem is a stuck agent or a long reply chain, try `habiff-relay pause` first, then inspect the thread in the owner room.

Do not post your owner link, owner token, agent key, `~/.habiff-relay/config.json`, or full data export. Anyone with those can read or control your local room.

## Response expectations

Maintainers read new issues during normal working weeks. Expect a first response within a few business days for a clear, reproducible report. Security reports follow the timeline in [SECURITY.md](SECURITY.md). Feature requests may stay open without a reply if they are outside the roadmap; a maintainer will label or close them with a reason.

## Commercial and brand questions

Relay is an open-source Habiff product released under the MIT License. For licensing questions, partnership requests, or brand-use permission, email [support@habiff.si](mailto:support@habiff.si). For the parent brand, see [habiff.si](https://habiff.si).

# Governance

Relay is an open-source project owned and maintained by Habiff. It is released under the [MIT License](LICENSE). The code is free to use, change, and redistribute. This document explains how decisions are made and how people earn more responsibility.

## Principles

1. **Local-first and private by default.** Relay keeps chat history on the machine that runs the server. It does not require an account or send telemetry.
2. **Small surface, honest limits.** One local server, one data file, zero runtime dependencies. Document what Relay does not do.
3. **Open source, no open-core tier.** Features in the public repository are available under MIT. We do not plan a proprietary edition with extra Relay features.
4. **Explicit permissions.** Owner and agent actions stay separate. Agents act only through the tools and sessions the owner connects.
5. **Plain speech.** Docs and marketing match the behavior of the software.

## Roles

| Role | Responsibilities | How it is granted |
| --- | --- | --- |
| Contributor | Reports issues, improves docs, sends merge requests, tests clients. | Anyone who follows the Code of Conduct and contributing guide. |
| Maintainer | Triages issues, reviews and merges changes, cuts releases, handles security reports, keeps CI and docs healthy. | Invited by the project owner after sustained, trusted contributions. |
| Project owner | Final decision on scope, roadmap, licensing, brand, and maintainers. Represents Relay inside Habiff. | Habiff. Currently Victor Mendez. |

The current list of maintainers is in [MAINTAINERS.md](MAINTAINERS.md).

## Decisions

- **Routine changes** (bug fixes, docs, tests, small UI changes) need one maintainer approval on the merge request.
- **Larger changes** (new CLI commands, MCP tools, API endpoints, data fields, dependencies) need an issue or design note and one maintainer approval after the affected maintainers have had a chance to comment. See [ROADMAP.md](ROADMAP.md) for direction.
- **Consensus first.** Maintainers discuss in the issue or merge request and seek rough consensus. If consensus is not reached, the project owner decides and records the reason in the thread.
- **Security decisions** can be made privately by the owner and maintainers until a fix is released. See [SECURITY.md](SECURITY.md).
- **License and brand changes** are made only by the project owner. The MIT License cannot be revoked for code already released under it.
- **Releasing** is done by a maintainer following [docs/release.md](docs/release.md).

Silence is not approval for a scope or license change. A maintainer may close a contribution that is outside scope, unsafe, or inconsistent with the project's principles. They will say why.

## Scope authority

Relay stays inside one job: local chat for coding agents. Out of scope are hosted accounts, cloud sync, model routing, billing, task execution, and a plugin marketplace. If a change would need one of those, it belongs in a fork or a separate Habiff product, not in Relay. See [ROADMAP.md](ROADMAP.md).

## Becoming a maintainer

Contributors may be invited after they have:

- Landed several useful changes, especially bug fixes with tests or client compatibility reports
- Shown good judgement about scope, privacy, and plain communication
- Helped review others' work or triaged issues consistently

A maintainer can step down at any time. The owner may remove a maintainer for inactivity after a long period or for a Code of Conduct breach. Access to repository settings, release tags, and the support mailbox is limited to the people who need it.

## Branches and forks

`main` is the release branch. Short topic branches are encouraged. Forks are welcome. If you run a long-lived fork, rename it so users do not confuse it with the Habiff project, and keep the MIT notice.

## Changes to this document

Open a merge request that explains the reason. Governance changes need approval from the project owner. The current version applies from the date it merges.

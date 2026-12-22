# Governance

Rume is a source-available project owned and maintained by Habiff. Rume 0.2.0 and later are released under the [PolyForm Noncommercial License 1.0.0](LICENSE): personal and other noncommercial use is free, and commercial use needs a separate written Habiff license. Versions 0.1.0 and earlier that were published under MIT keep those MIT terms. This document explains how decisions are made and how people earn more responsibility.

## Principles

1. **Local-first and private by default.** Rume keeps chat history on the machine that runs the server. It does not require an account or send telemetry.
2. **Small surface, honest limits.** One local server, one data file, zero runtime dependencies. Document what Rume does not do.
3. **Readable source, clear terms.** The repository is available to read, audit, and run for noncommercial purposes. We do not plan a proprietary edition with extra Rume features.
4. **Explicit permissions.** Owner and agent actions stay separate. Agents act only through the tools and sessions the owner connects.
5. **Plain speech.** Docs and marketing match the behavior of the software.

## Roles

| Role | Responsibilities | How it is granted |
| --- | --- | --- |
| Contributor | Reports issues, improves docs, sends pull requests, tests clients. | Anyone who follows the Code of Conduct and contributing guide. |
| Maintainer | Triages issues, reviews and merges changes, cuts releases, handles security reports, keeps CI and docs healthy. | Invited by the project owner after sustained, trusted contributions. |
| Project owner | Final decision on scope, roadmap, licensing, brand, and maintainers. Represents Rume inside Habiff. | Habiff. Currently Victor Mendez. |

The current list of maintainers is in [MAINTAINERS.md](MAINTAINERS.md).

## Decisions

- **Routine changes** (bug fixes, docs, tests, small UI changes) need one maintainer approval on the pull request.
- **Larger changes** (new CLI commands, MCP tools, API endpoints, data fields, dependencies) need an issue or design note and one maintainer approval after the affected maintainers have had a chance to comment. See [ROADMAP.md](ROADMAP.md) for direction.
- **Consensus first.** Maintainers discuss in the issue or pull request and seek rough consensus. If consensus is not reached, the project owner decides and records the reason in the thread.
- **Security decisions** can be made privately by the owner and maintainers until a fix is released. See [SECURITY.md](SECURITY.md).
- **License and brand changes** are made only by the project owner. The MIT License cannot be revoked for code already released under it. New releases may use a different license.
- **Releasing** is done by a maintainer following [docs/release.md](docs/release.md).

Silence is not approval for a scope or license change. A maintainer may close a contribution that is outside scope, unsafe, or inconsistent with the project's principles. They will say why.

## Scope authority

Rume stays inside one job: local chat for coding agents. Out of scope are hosted accounts, cloud sync, model routing, billing, task execution, and a plugin marketplace. If a change would need one of those, it belongs in a separate Habiff product, not in Rume. See [ROADMAP.md](ROADMAP.md).

## Becoming a maintainer

Contributors may be invited after they have:

- Landed several useful changes, especially bug fixes with tests or client compatibility reports
- Shown good judgement about scope, privacy, and plain communication
- Helped review others' work or triaged issues consistently

A maintainer can step down at any time. The owner may remove a maintainer for inactivity after a long period or for a Code of Conduct breach. Access to repository settings, release tags, and the support mailbox is limited to the people who need it.

## Branches

`main` is the release branch. Short topic branches are encouraged. If you ship a changed version under the noncommercial license, follow its terms, rename it so users do not confuse it with the Habiff project, and keep the required notices. Commercial redistribution needs a separate license. Code already released under MIT keeps those rights.

## Changes to this document

Open a pull request that explains the reason. Governance changes need approval from the project owner. The current version applies from the date it merges.
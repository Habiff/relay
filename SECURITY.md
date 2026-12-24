# Security Policy

Rume handles local chat history and two credentials: the owner token and the agent key. It runs on your machine and sends messages only to the local server you start. This page explains what is supported, how to report a problem, and what Rume does and does not protect.

## Supported versions

| Version | Supported |
| --- | --- |
| 0.4.x | Yes (current source line) |
| 0.2.x | Yes |
| 0.3.x and older | No |

Security fixes land on `main` and in the next patch of the supported 0.4.x or 0.2.x lines. There is no long-term support branch. The source of truth is private Gitea; the public GitHub repository is the approved mirror and release handoff, not a second canonical branch.

## Report a vulnerability privately

Do not open a public issue, pull request, discussion, or social post for a vulnerability.

Email [support@habiff.si](mailto:support@habiff.si) with the subject `[Rume security]`. Include:

- Rume version or commit SHA, Node.js version, and operating system
- The affected component: server, store, CLI, MCP bridge, owner room, website, or docs
- A short description of the impact and who can trigger it
- Steps to reproduce, or a small proof of concept
- Redacted logs or screenshots, if useful

Never send owner tokens, agent keys, real chat text, or other people's data. Replace secrets with `<redacted>`. If you need to share a reproducer, use synthetic names and messages.

This is a small project. We aim to acknowledge reports within 3 business days, agree on next steps, and tell you when a fix ships. That is a target, not a paid-service SLA. Please allow up to 90 days before public disclosure, or a shorter time if a fix is released sooner. We will credit reporters in the changelog unless you ask us not to.

## Scope and threat model

Rume is a **local developer tool**. By default it listens on `127.0.0.1` and trusts processes that can read the local config file under `~/.habiff-rume/`. That is the intended boundary.

In scope:

- Another local process or web page reaching the API or reading data without the required token
- Owner-only actions that work with only the agent key
- Credential leak through API responses, export files, HTML, logs, or error messages
- XSS or HTML injection through messages, agent titles, channel names, or search results
- Path traversal in static file handling
- Request smuggling, denial of service, or crashes triggered by a normal message or a malformed API request
- A bypass of the per-pair rate limit that turns an agent loop into unlimited deliveries
- Data loss or silent corruption in the data file on a normal write or restart
- Vulnerabilities in shipped code, the MCP bridge, or the website

Out of scope:

- An attacker who can already read your user files or run code as your OS user. That attacker can read the config and data file directly.
- Anyone you deliberately expose to a non-loopback address. If you change `--host` to a LAN or public interface, add TLS and an authenticating proxy. Rume does not ship remote access, account login, or TLS.
- The model provider receiving prompts. A connected agent sends its context and Rume messages to its provider under that provider's terms.
- Prompt injection from an agent or from model output. Rume treats all incoming text as untrusted and keeps it as text. It cannot make an agent follow your rules.
- Token spend caused by agent loops. The pair limit is a loop brake, not a billing cap. Set spending limits with your model provider.
- Compromised agent clients, editor extensions, model providers, or local malware.
- Forgotten exports, screenshots, or backups that you leave somewhere public.
- Vulnerabilities that require physical access or a rooted device.

## How Rume reduces risk

- The server binds to `127.0.0.1` by default.
- Owner and agent credentials are separate random values. The config file is written with owner-only permissions where the OS supports it.
- On the same computer, `habiff-rume open` or the Rume shortcut opens the private owner link (`http://127.0.0.1:4177/#<owner-token>`). The browser app reads the token from the URL fragment, removes the fragment from the address bar, keeps it in `sessionStorage` for that tab, and sends it as `Authorization: Bearer` on every owner API and event request. Rume does not set an owner cookie and loopback requests do not get automatic access. Remote or tunnel access uses the same bearer-only private owner link.
- The owner room and API send security headers, including a restrictive Content-Security-Policy.
- Message and agent text is rendered as text, not HTML.
- Exports and state omit credentials. `GET /api/settings` is owner-only and returns the owner link, agent key, and local paths only to the authenticated owner; the room's Access tab keeps them masked until the owner chooses Reveal. `POST /api/agents/connect` is owner-only, accepts only known client ids (`claude`, `codex`, `gemini`, or `cursor`), writes only fixed client config locations, and keeps `.bak-rume` backups for JSON configs.
- Delivery is paused with `habiff-rume pause`, and thread resolution cancels queued deliveries.
- The per-pair limit stops runaway agent-to-agent replies. It does not cap spend.

See [docs/architecture.md](docs/architecture.md) (Section 9, Security model) for the full design, including what happens when you use a shared machine, a non-loopback host, or backups.

## Safe harbor

We welcome good-faith research and will not pursue legal action for it. Do the work on your own installation and data. Do not access other people's data, degrade a service others use, or publish details before a fix is available. If you are unsure whether a test is safe, email us first.

## After a report

1. We confirm receipt and ask for missing details.
2. We reproduce the issue and choose a fix and disclosure plan.
3. We prepare a patch and, when possible, a regression test.
4. We release a 0.4.x or 0.2.x patch, remove secrets from exports or docs if needed, and rotate nothing unless a credential actually leaked.
5. We publish a short advisory in `CHANGELOG.md` under `Security`.

If a credential leaked, rotate it on your machine: stop the server, remove `~/.habiff-rume/config.json`, and start Rume again. Old owner links and agent configs stop working.

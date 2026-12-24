#!/usr/bin/env python3
"""Static regression checks for release provenance and updater/security fixes.

Run with plain Python; no third-party dependencies.
"""
from pathlib import Path

root = Path(__file__).resolve().parents[2]
errors = []


def read(name):
    return (root / name).read_text(encoding="utf-8")


def require(condition, message):
    if not condition:
        errors.append(message)


for workflow in [".github/workflows/release-native.yml", ".github/workflows/publish-npm.yml", ".github/workflows/ci.yml"]:
    text = read(workflow)
    require("runs-on: ohio-gitea" in text, f"{workflow} must use ohio-gitea")
    require("ubuntu-latest" not in text and "windows-latest" not in text and "macos-latest" not in text,
            f"{workflow} must not use GitHub-hosted runners")
    require("accepted-source.yml" in text, f"{workflow} must call accepted-source.yml")

accepted = read(".github/workflows/accepted-source.yml")
gate_script = read("scripts/release/verify_gate.py")
require("refs/heads/release-gates" in accepted, "accepted-source must read the private release-gates ref")
require("manifests/$ACCEPTED_SHA.json" in accepted, "accepted-source must read a manifest keyed by the exact SHA")
require("verify_gate.py" in accepted, "accepted-source must run the accepted commit's gate script")
require("artifactBaseUrl" in gate_script, "gate record must carry artifactBaseUrl")
require("probeEvidenceSha256" in gate_script, "gate record must bind Probe evidence")
require("gateScriptSha256" in gate_script, "gate record must bind the gate script")

release = read(".github/workflows/release-native.yml")
require("scripts/release/verify-build-job.py" in release, "release must verify the AWS job record")
require("scripts/release/verify-artifacts.py" in release, "release must verify every artifact")
require("aws_artifact_base_url" not in release, "release must not trust a caller artifact URL")
require("inputs.aws_job_id" not in release, "release must take the AWS job id from the gate record")
require("gh release create" in release and "--draft" in release, "release must create a draft only")
require("inputs.publish" in read(".github/workflows/publish-npm.yml"), "npm publish must remain gated")
require("gate_workflow_sha256" in read(".github/workflows/ci.yml"), "CI must pass the reviewed gate script digest")

cli = read("packages/rume/src/cli.mjs")
require("verifyIdentity: true" in cli, "CLI owner client must verify identity")
require("health.pid" not in cli, "CLI must not signal a public health PID")
require("childProcessEnv(env, { HABIFF_RUME_HOME: home" in cli, "updater control env must be allowlisted")
require("roomUrl(config)" in cli, "CLI open path must use the owner link")

server = read("packages/rume/src/server.mjs")
require("/api/identity/challenge" in server, "server must expose identity challenge")
require("maxLongPollsPerAgent" in server and "longPollsByAgent" in server, "per-agent long-poll cap must be wired")
require("childProcessEnv(env, { HABIFF_RUME_HOME: rumeHomeDir })" in server, "updater spawn env must be allowlisted")
require("pid: process.pid" in server, "owner-only status must include pid")
require("Set-Cookie" not in server, "server must not set owner cookies")

hooks = read("packages/rume/src/hooks.mjs")
require("openSync(lock, 'wx'" in hooks, "hook lock must use atomic wx")
require("current?.token === owner.token" in hooks, "hook lock cleanup must be token-checked")

wake = read("packages/rume/src/wake.mjs")
require("persistWakeEvent" in wake, "wake events must persist")
require("origin === 'answer'" in wake, "answer-origin delivery must be handled separately")

update = read("packages/rume/src/update.mjs")
require("npmPrefix" in update, "npm prefix must be wired")
require("A valid --checksum SHA-256 is required with --from" in update, "--from checksum must be required")
require("packageManager === 'zypper'" in update, "openSUSE must use zypper")

delivery = read("packages/rume/src/delivery.mjs")
require("'bedrock'" not in delivery, "LiteLLM/bedrock must not remain built in")
require("hasBackends" in delivery, "present backends must be authoritative")

index_html = read("packages/rume/public/index.html")
require(index_html.count('id="channel-topic"') == 0, "duplicate channel-topic id must be gone")
require('id="channel-topic-input"' in index_html and 'id="channel-topic-text"' in index_html, "topic input/header must be distinct")
app = read("packages/rume/public/app.js")
require("$('channel-topic-text')" in app, "app must bind the visible topic header")
require(app.count("function trapModalFocus") == 1, "there must be exactly one focus trap")

security = read("SECURITY.md")
require("0.1.x" not in security, "security policy must not support only 0.1.x")
require("does not set an owner cookie" in security, "security policy must describe bearer-only auth")

maintenance = read("docs/maintenance.md")
require("private gitea is the source of truth" in maintenance.lower(), "maintenance must name private Gitea as canonical")

for stale in ["docs/delivery.md", "DESIGN.md", "packages/rume/public/delivery.js"]:
    require("LiteLLM" not in read(stale) and "bedrock entry" not in read(stale), f"{stale} must not mention removed LiteLLM")

if errors:
    raise SystemExit("\n".join(errors))
print("release/security static checks passed")

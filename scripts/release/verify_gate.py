#!/usr/bin/env python3
"""Validate a private-Gitea release gate record and emit non-secret outputs.

This script runs from the accepted commit itself. Its own bytes must match the
reviewed gate-record digest. The caller manifest is accepted only when its
canonical JSON and SHA-256 match the private gate record.
"""
import base64
import hashlib
import json
import os
from pathlib import Path
import re
import sys

SHA40 = re.compile(r"^[0-9a-f]{40}$")
SHA64 = re.compile(r"^[0-9a-f]{64}$")
UUID = re.compile(r"^[0-9a-f-]{36}$")
VERSION = re.compile(r"^[0-9]+\.[0-9]+\.[0-9]+(?:[-+][0-9A-Za-z.-]+)?$")


def env(name):
    value = os.environ.get(name, "")
    if not value:
        raise SystemExit(f"{name} is required")
    return value


def canonical(value):
    return json.dumps(value, sort_keys=True, separators=(",", ":"), ensure_ascii=False)


def digest(value):
    return hashlib.sha256(canonical(value).encode()).hexdigest()


def output(name, value):
    with open(env("GITHUB_OUTPUT"), "a", encoding="utf-8") as handle:
        handle.write(f"{name}={value}\n")


def output_multiline(name, value):
    delimiter = "RUME_GATE_EOF"
    if delimiter in value:
        raise SystemExit("unexpected output delimiter")
    with open(env("GITHUB_OUTPUT"), "a", encoding="utf-8") as handle:
        handle.write(f"{name}<<{delimiter}\n{value}\n{delimiter}\n")


gate = json.loads(Path(env("GATE_FILE")).read_text(encoding="utf-8"))
caller_manifest = json.loads(Path(env("CALLER_MANIFEST_FILE")).read_text(encoding="utf-8"))
sha = env("ACCEPTED_SHA")
tree = env("ACCEPTED_TREE")
source = env("PRIVATE_GITEA_URL")
tag = os.environ.get("ACCEPTED_TAG", "")
script_sha = hashlib.sha256(Path(__file__).read_bytes()).hexdigest()
expected_script_sha = env("GATE_WORKFLOW_SHA256")
manifest_sha = env("ACCEPTED_MANIFEST_SHA256")

if not SHA40.fullmatch(sha) or not SHA40.fullmatch(tree):
    raise SystemExit("accepted SHA/tree must be full lowercase Git IDs")
if not SHA64.fullmatch(expected_script_sha) or script_sha != expected_script_sha:
    raise SystemExit("running gate script does not match the reviewed gate-script SHA")
if not isinstance(gate, dict) or gate.get("schema") != 1:
    raise SystemExit("gate record schema must be 1")
if gate.get("source") != source:
    raise SystemExit("gate source does not match private Gitea")
if gate.get("commit") != sha or gate.get("tree") != tree:
    raise SystemExit("gate record source does not match accepted SHA/tree")
if gate.get("gateScriptSha256") != script_sha:
    raise SystemExit("gate record does not bind this gate script")
if not SHA64.fullmatch(str(gate.get("probeEvidenceSha256") or "")):
    raise SystemExit("gate record needs probeEvidenceSha256")
if not UUID.fullmatch(str(gate.get("awsJobId") or "")):
    raise SystemExit("gate record needs the completed AWS job id")
if not str(gate.get("artifactBaseUrl") or "").startswith("https://"):
    raise SystemExit("gate record needs an https artifactBaseUrl")
manifest = gate.get("manifest")
if not isinstance(manifest, dict):
    raise SystemExit("gate record manifest must be an object")
if gate.get("manifestSha256") != manifest_sha:
    raise SystemExit("gate record manifest digest does not match the supplied digest")
actual_manifest_sha = digest(manifest)
if actual_manifest_sha != manifest_sha:
    raise SystemExit("gate manifest does not match its canonical SHA-256")
if canonical(caller_manifest) != canonical(manifest):
    raise SystemExit("caller manifest differs from the private gate record")
for key in ("schema", "source", "commit", "tree"):
    if manifest.get(key) != (1 if key == "schema" else {"source": source, "commit": sha, "tree": tree}[key]):
        raise SystemExit(f"manifest {key} does not match the accepted source")
version = str(manifest.get("version") or "")
if not VERSION.fullmatch(version):
    raise SystemExit("manifest version is invalid")
if tag and tag != f"v{version}":
    raise SystemExit("manifest version does not match the release tag")
assets = manifest.get("assets")
if not isinstance(assets, dict):
    raise SystemExit("manifest assets must be an object")
expected_assets = {
    f"Rume-{version}-windows-x64-setup.exe",
    f"Rume-{version}-macos-x64.pkg",
    f"Rume-{version}-macos-arm64.pkg",
    f"Rume-{version}-linux-x64.deb",
    f"Rume-{version}-linux-x64.rpm",
    "habiff-rume.tgz",
    f"habiff-rume-{version}.tgz",
}
if set(assets) != expected_assets:
    raise SystemExit("manifest assets differ from the required release set")
for name, value in assets.items():
    if "/" in name or "\\" in name or not SHA64.fullmatch(str(value)):
        raise SystemExit(f"invalid asset name or digest: {name}")
jobs = manifest.get("jobs")
if not isinstance(jobs, dict):
    raise SystemExit("manifest jobs must name every accepted platform job")
for platform in ("windows", "macos-x64", "macos-arm64", "linux-x64", "npm"):
    if not UUID.fullmatch(str(jobs.get(platform) or "")):
        raise SystemExit(f"manifest is missing the accepted AWS job for {platform}")
if jobs.get("gate") != gate.get("awsJobId"):
    raise SystemExit("manifest gate job does not match the gate record")
if "artifactBaseUrl" in manifest:
    raise SystemExit("manifest must not carry the artifact URL; use the gate record")

output("accepted_sha", sha)
output("accepted_tree", tree)
output("version", version)
output("manifest_sha256", actual_manifest_sha)
output_multiline("manifest_json", canonical(manifest))
output("aws_job_id", str(gate["awsJobId"]))
output("artifact_base_url", str(gate["artifactBaseUrl"]))
output("probe_evidence_sha256", str(gate["probeEvidenceSha256"]))
print(json.dumps({
    "verified": True,
    "commit": sha,
    "tree": tree,
    "version": version,
    "manifestSha256": actual_manifest_sha,
    "gateScriptSha256": script_sha,
    "awsJobId": gate["awsJobId"],
    "artifactBaseUrl": gate["artifactBaseUrl"],
}, indent=2))
#!/usr/bin/env python3
"""Download and verify the complete release asset set from a gate record.

Reads the accepted manifest JSON from ACCEPTED_MANIFEST_JSON and downloads each
asset from the gate record's artifactBaseUrl. Every byte must match the
accepted manifest; extra or missing files fail closed.
"""
import hashlib
import json
import os
from pathlib import Path
import urllib.request


def env(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"{name} is required")
    return value


manifest = json.loads(env("ACCEPTED_MANIFEST_JSON"))
version = env("ACCEPTED_VERSION")
out = Path(env("RELEASE_ASSET_DIR"))
out.mkdir(parents=True, exist_ok=True)
base = env("AWS_ARTIFACT_BASE_URL").rstrip("/")
if not base.startswith("https://"):
    raise SystemExit("Gate record artifactBaseUrl must be an https URL")
expected = [
    f"Rume-{version}-windows-x64-setup.exe",
    f"Rume-{version}-macos-x64.pkg",
    f"Rume-{version}-macos-arm64.pkg",
    f"Rume-{version}-linux-x64.deb",
    f"Rume-{version}-linux-x64.rpm",
    "habiff-rume.tgz",
    f"habiff-rume-{version}.tgz",
]
actual = sorted(p.name for p in out.iterdir() if p.is_file() and p.name != "SHA256SUMS")
if actual != sorted(expected):
    raise SystemExit(f"Release assets differ from required set: {actual}")
for name in expected:
    target = out / name
    expected_digest = str((manifest.get("assets") or {}).get(name) or "")
    if len(expected_digest) != 64 or any(c not in "0123456789abcdef" for c in expected_digest):
        raise SystemExit(f"Invalid accepted SHA-256 for {name}")
    if not target.exists():
        request = urllib.request.Request(f"{base}/{name}", headers={"User-Agent": "rume-release-verifier"})
        with urllib.request.urlopen(request, timeout=120) as response, target.open("wb") as handle:
            while True:
                chunk = response.read(1024 * 1024)
                if not chunk:
                    break
                handle.write(chunk)
    digest = hashlib.sha256(target.read_bytes()).hexdigest()
    if digest != expected_digest:
        raise SystemExit(f"SHA-256 mismatch for {name}: {digest} != {expected_digest}")
    print(f"VERIFIED_ASSET {name} {digest}")
sums = out / "SHA256SUMS"
sums.write_text("".join(f"{hashlib.sha256((out / name).read_bytes()).hexdigest()}  {name}\n" for name in expected))
print(f"VERIFIED_RELEASE_SET {len(expected)} assets")

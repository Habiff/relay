#!/usr/bin/env python3
"""Verify a Build Box job is a terminal success for the exact accepted source.

This is read-only. It prints non-secret job metadata and exits non-zero unless
status and log markers prove the expected head/tree completed successfully.
"""
import json
import os
import sys
import urllib.request


def env(name):
    value = os.environ.get(name, "").strip()
    if not value:
        raise SystemExit(f"{name} is required")
    return value


base = env("BUILD_BOX_CONTROL_URL").rstrip("/")
job_id = env("AWS_JOB_ID")
sha = env("ACCEPTED_SHA")
tree = env("ACCEPTED_TREE")
manifest = json.loads(env("ACCEPTED_MANIFEST_JSON"))
jobs = manifest.get("jobs") or {}
required = ["windows", "macos-x64", "macos-arm64", "linux-x64", "npm"]
for platform in required:
    if not str(jobs.get(platform, "")):
        raise SystemExit(f"Accepted manifest is missing the AWS job for {platform}")


def verify_job(jid, platform):
    request = urllib.request.Request(f"{base}/api/jobs/{jid}", headers={"X-Build-Box-Control": "1"})
    with urllib.request.urlopen(request, timeout=45) as response:
        payload = json.load(response)
    job = payload.get("job") or {}
    log = str(payload.get("log") or "")
    status = str(job.get("terminal_status") or job.get("status") or "")
    problems = []
    if not payload.get("ok"):
        problems.append("Build Box did not return an ok job record")
    if status != "Success":
        problems.append(f"job status is {status or 'unknown'}, not Success")
    if job.get("id") != jid:
        problems.append("job id mismatch")
    for marker in (f"HEAD={sha}", f"TREE={tree}", "BUILD_BOX_COMMAND_RC=0"):
        if marker not in log:
            problems.append(f"job log lacks {marker}")
    if problems:
        raise SystemExit(f"{platform} job {jid}: " + "; ".join(problems))
    return {
        "platform": platform,
        "jobId": jid,
        "status": status,
        "lane": job.get("lane_id"),
        "commandId": job.get("command_id"),
        "startedAt": job.get("started_at"),
        "finishedAt": job.get("finished_at"),
        "commit": sha,
        "tree": tree,
        "logSha256": __import__("hashlib").sha256(log.encode()).hexdigest(),
    }


results = [verify_job(job_id, "gate")]
for platform in required:
    if jobs[platform] != job_id:
        results.append(verify_job(str(jobs[platform]), platform))
print(json.dumps({"ok": True, "jobs": results}, indent=2))

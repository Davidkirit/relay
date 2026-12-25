"""Builds the package a replacement agent starts from."""
import hashlib
import json


def build(spec, job_id, replaced, code, results, remaining_dollars, deadline, tests_hash):
    """Return (package, bytes, sha256). The hash covers exactly those bytes."""
    done = len(results)
    milestones = spec["milestones"]
    package = {
        "job_id": job_id,
        "replaced_agent": replaced,
        "task": {k: spec[k] for k in ("title", "summary", "file")},
        "completed_milestones": [
            {"milestone": i + 1, "title": milestones[i]["title"],
             "requirement": milestones[i]["requirement"], **results[i]}
            for i in range(done)
        ],
        "latest_code": code,
        "outstanding_milestones": [
            {"milestone": i + 1, "title": m["title"],
             "requirement": m["requirement"], "dollars": m["dollars"]}
            for i, m in enumerate(milestones) if i >= done
        ],
        "remaining_budget_dollars": remaining_dollars,
        "deadline": deadline,
        "tests_fingerprint": tests_hash,
    }
    raw = json.dumps(package, indent=2, ensure_ascii=False).encode("utf-8")
    return package, raw, hashlib.sha256(raw).hexdigest()

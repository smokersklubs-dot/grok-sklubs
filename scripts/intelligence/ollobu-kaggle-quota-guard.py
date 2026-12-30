#!/usr/bin/env python3
"""Offline, deny-by-default preflight for a proposed Kaggle lab batch.

This does not query Kaggle, submit, stop or reserve a job, or enforce a runtime
inside Kaggle. An operator must check fresh UI evidence and use a supported
runtime stop. Never send this private repository script to Kaggle.
"""
import argparse
from datetime import datetime, timezone, timedelta
import json
from pathlib import Path

ALLOWED = {
    "stickersklubs/ollobu-gpu-benchmark-t4x2",
    "stickersklubs/ollobu-media-benchmark-t4x2",
}
TERMINAL = {"successful", "failed", "cancelled"}
MAX_AGE = timedelta(minutes=5)
MAX_RUN_SECONDS = 15 * 60
MIN_RESERVE_SECONDS = 60 * 60


def check(snapshot, proposal, *, now=None):
    """Return all reasons to refuse; empty list permits review, not submission."""
    now = now or datetime.now(timezone.utc)
    errors = []
    if not isinstance(snapshot, dict) or not isinstance(proposal, dict):
        return ["Invalid evidence or proposal."]
    try:
        at = datetime.fromisoformat(snapshot["observed_at"])
        if at.tzinfo is None or not timedelta(0) <= now - at <= MAX_AGE:
            errors.append("Quota/session evidence stale or in the future.")
    except (KeyError, ValueError, TypeError):
        errors.append("Fresh timezone-aware evidence required.")
    remaining = snapshot.get("remaining_seconds")
    limit = proposal.get("runtime_limit_seconds")
    if type(remaining) is not int or not 0 <= remaining <= 30 * 3600:
        errors.append("Verified free quota required.")
    if type(limit) is not int or not 1 <= limit <= MAX_RUN_SECONDS:
        errors.append("Supported runtime stop must be at most 15 minutes.")
    if type(remaining) is int and type(limit) is int and remaining - limit < MIN_RESERVE_SECONDS:
        errors.append("Preserve at least one hour of free quota.")
    if snapshot.get("account_no_active_gpu_jobs_verified") is not True:
        errors.append("Account-wide absence of active GPU jobs not verified.")
    notebooks = snapshot.get("notebooks")
    target = proposal.get("notebook")
    version = proposal.get("version")
    reviewed_target = None
    if not isinstance(notebooks, dict) or set(notebooks) != ALLOWED:
        errors.append("Both authorized notebooks must be checked.")
    else:
        for name, state in notebooks.items():
            if not isinstance(state, dict):
                errors.append(f"{name}: invalid evidence.")
                continue
            if state.get("draft_session_off") is not True or state.get("latest_status") not in TERMINAL:
                errors.append(f"{name}: active, pending, or unknown session.")
            latest = state.get("latest_version")
            if type(latest) is not int or latest < 1:
                errors.append(f"{name}: latest version not verified.")
            if name == target:
                reviewed_target = state
    if not isinstance(target, str) or target not in ALLOWED or reviewed_target is None:
        errors.append("Proposal must target one authorized notebook.")
    elif type(version) is not int or type(reviewed_target.get("latest_version")) is not int or version != reviewed_target["latest_version"] + 1:
        errors.append("Refuse duplicate, historical, or unverified version.")
    for key in ("failure_reproduced", "minimal_changed_case_only", "explicit_approval",
                "runtime_stop_verified", "free_gpu_only", "no_private_code_transfer"):
        if proposal.get(key) is not True:
            errors.append(f"Required confirmation missing: {key}.")
    reason = proposal.get("failure_evidence")
    if not isinstance(reason, str) or not reason.strip():
        errors.append("A documented unresolved failure is required.")
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("snapshot", type=Path)
    parser.add_argument("proposal", type=Path)
    args = parser.parse_args()
    try:
        refusal = check(json.loads(args.snapshot.read_text()), json.loads(args.proposal.read_text()))
    except (OSError, ValueError, TypeError) as exc:
        refusal = [f"Invalid input: {exc}"]
    print(json.dumps({"eligible_for_manual_review": not refusal,
                      "submitted": False, "reasons": refusal}, ensure_ascii=False))
    return 2 if refusal else 0


if __name__ == "__main__":
    raise SystemExit(main())

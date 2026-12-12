"""CM07.20 operator-side recovery and storage admission for the existing broker.

The watchdog may stop only containers belonging to this exact private worker
root/image and only while holding the same exclusive lock as the broker.
It never releases a central lease, retries a job, removes a container or
publishes an artifact. Interrupted jobs require journal reconciliation.
"""
import argparse
import contextlib
import fcntl
import json
import os
from pathlib import Path
import re
import stat
import time

from native_broker import docker, private_root, stop_confirm

JOB = re.compile(r"[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}")
CID = re.compile(r"[a-f0-9]{64}")
IMAGE = re.compile(r"sha256:[a-f0-9]{64}")
MIN_FREE = 512 * 1024 * 1024

@contextlib.contextmanager
def worker_lock(root):
    """One broker or recovery process for an operator-owned worker root."""
    root = Path(root)
    private_root(root)
    if os.geteuid() != 0:
        raise PermissionError("operator lock required")
    fd = os.open(root / ".cm07-runtime.lock",
                 os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW | os.O_NONBLOCK, 0o600)
    try:
        s = os.fstat(fd)
        if not stat.S_ISREG(s.st_mode) or s.st_uid != 0 or s.st_nlink != 1 or s.st_mode & 0o077:
            raise ValueError("unsafe runtime lock")
        try:
            fcntl.flock(fd, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except BlockingIOError:
            yield False
        else:
            yield True
    finally:
        os.close(fd)

def validate_storage_capacity(total, free, inodes, ceiling):
    if (type(ceiling) is not int or ceiling < 2 * MIN_FREE
            or not 0 < total <= ceiling or free < MIN_FREE or inodes < 1024):
        raise ValueError("storage envelope unavailable")

def storage_guard(root, ceiling):
    """Require a separately mounted, bounded filesystem, not just a directory.
    This is aggregate admission protection, not per-tenant kernel quotas.
    The operator must provision the filesystem; no format/mount commands here.
    """
    root = Path(root)
    private_root(root)
    if not os.path.ismount(root) or root.stat().st_dev == root.parent.stat().st_dev:
        raise ValueError("dedicated bounded filesystem required")
    fs = os.statvfs(root)
    if fs.f_flag & os.ST_RDONLY:
        raise ValueError("read-only worker filesystem")
    validate_storage_capacity(fs.f_blocks * fs.f_frsize,
                              fs.f_bavail * fs.f_frsize, fs.f_favail, ceiling)

def owned_container(record, cid, root, image):
    """Check exact Docker identity and both mounts; no label-only stopping."""
    if not isinstance(record, dict) or not CID.fullmatch(cid) or not IMAGE.fullmatch(image):
        return None
    labels = (record.get("Config") or {}).get("Labels") or {}
    job = labels.get("sklubot.cm07.job")
    if (not isinstance(job, str) or not JOB.fullmatch(job)
            or record.get("Id") != cid or record.get("Image") != image
            or record.get("Name") != "/cm07-" + job):
        return None
    mounts = record.get("Mounts")
    if not isinstance(mounts, list) or len(mounts) != 2:
        return None
    expected = {"/input": (str(root / job / "in"), False),
                "/out": (str(root / job / "out"), True)}
    for m in mounts:
        if not isinstance(m, dict) or m.get("Type") != "bind":
            return None
        pair = expected.pop(m.get("Destination"), None)
        if pair is None or m.get("Source") != pair[0] or m.get("RW") is not pair[1]:
            return None
    return job if not expected else None

def inventory(root, image):
    if not IMAGE.fullmatch(image):
        raise ValueError("immutable image required")
    ids = docker(["ps", "-a", "--no-trunc", "--filter",
                  "label=sklubot.cm07.job", "--format", "{{.ID}}"]).splitlines()
    if len(ids) > 1024 or len(set(ids)) != len(ids):
        raise RuntimeError("ambiguous inventory")
    found = []
    for cid in ids:
        if not CID.fullmatch(cid):
            raise RuntimeError("invalid container identity")
        rows = json.loads(docker(["inspect", "--type", "container", cid]))
        if not isinstance(rows, list) or len(rows) != 1:
            raise RuntimeError("ambiguous container inspect")
        job = owned_container(rows[0], cid, root, image)
        if job is None:
            # Do not silently ignore old or differently mounted CM07 workers.
            raise RuntimeError("unrecognized CM07 container; operator reconciliation required")
        found.append((cid, job))
    return found

def recover_once(root, image):
    root = Path(root)
    with worker_lock(root) as acquired:
        if not acquired:
            return {"state": "broker-active", "stopped": 0}
        entries = inventory(root, image)
        count = 0
        for cid, job in entries:
            if stop_confirm(cid, job) is not True:
                raise RuntimeError("stop unconfirmed; central hold retained")
            count += 1
        # Container remains present, fencing broker restart. No release or replay.
        return {"state": "quarantined" if entries else "idle", "stopped": count}

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--operator-enable", action="store_true", required=True)
    parser.add_argument("--root", type=Path, required=True)
    parser.add_argument("--image-id", required=True)
    parser.add_argument("--once", action="store_true")
    args = parser.parse_args()
    while True:
        try:
            print(json.dumps(recover_once(args.root, args.image_id)), flush=True)
        except Exception:
            print(json.dumps({"state": "reconciliation-required", "stopped": None}), flush=True)
            if args.once:
                raise SystemExit(1)
        if args.once:
            return
        time.sleep(5)

if __name__ == "__main__":
    main()

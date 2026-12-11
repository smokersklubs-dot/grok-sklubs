#!/usr/bin/env python3
"""Verify or copy indexed GitHub archives to a private owner-chosen directory."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import tempfile
from pathlib import Path

REPO = "smokersklubs-dot/grok-sklubs"


def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()


def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ledger", type=Path, default=Path(__file__).with_name("recovery-ledger.json"))
    p.add_argument("--destination", type=Path, required=True)
    p.add_argument("--source-dir", type=Path, help="Optional existing local ZIPs (name.zip or id-name.zip)")
    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--execute", action="store_true", help="Copy matching local ZIPs or download missing ZIPs")
    mode.add_argument("--verify-only", action="store_true", help="Offline: verify destination files only")
    a = p.parse_args()
    dest = a.destination.resolve(strict=True)
    if not dest.is_dir():
        p.error("Destination must be an existing directory")
    rows = json.loads(a.ledger.read_text())["archiveIndex"]
    ids = set()
    for r in rows:
        aid = int(r["artifactId"])
        if aid <= 0 or aid in ids or not re.fullmatch(r"[a-zA-Z0-9._-]+", r["name"]):
            p.error("Invalid or duplicate archive identifier")
        ids.add(aid)
        if int(r["bytes"]) <= 0 or not re.fullmatch(r"[a-f0-9]{64}", r["sha256"].removeprefix("sha256:")):
            p.error("Invalid archive size or checksum")
    total = sum(int(r["bytes"]) for r in rows)
    print(f"{len(rows)} archives, {total} bytes, destination: {dest}")
    if not (a.execute or a.verify_only):
        return
    if os.name == "posix" and dest.stat().st_mode & 0o077:
        raise SystemExit("Destination must be private (chmod 700)")
    required = sum(int(r["bytes"]) for r in rows if not (dest / f'{r["artifactId"]}-{r["name"]}.zip').exists())
    if a.execute and shutil.disk_usage(dest).free < required:
        raise SystemExit("Insufficient space for missing archives")
    failures, receipt = [], []
    for r in rows:
        aid = int(r["artifactId"])
        expected = r["sha256"].removeprefix("sha256:")
        size = int(r["bytes"])
        out = dest / f'{aid}-{r["name"]}.zip'
        def valid(path):
            return not path.is_symlink() and path.is_file() and path.stat().st_size == size and digest(path) == expected
        try:
            if out.exists() or out.is_symlink():
                if not valid(out):
                    raise ValueError("Existing backup differs; refusing overwrite")
            elif a.verify_only:
                raise FileNotFoundError("Missing backup")
            else:
                source = None
                if a.source_dir:
                    for candidate in (a.source_dir / out.name, a.source_dir / (r["name"] + ".zip")):
                        if valid(candidate):
                            source = candidate
                            break
                fd, temp = tempfile.mkstemp(prefix=f".{aid}-", suffix=".part", dir=dest)
                part = Path(temp)
                try:
                    with os.fdopen(fd, "wb") as f:
                        if source is not None:
                            with source.open("rb") as s:
                                shutil.copyfileobj(s, f)
                        else:
                            subprocess.run(["gh", "api", f"repos/{REPO}/actions/artifacts/{aid}/zip"], stdout=f, check=True, timeout=600)
                        f.flush()
                        os.fsync(f.fileno())
                    if not valid(part):
                        raise ValueError("Archive checksum or size mismatch")
                    os.link(part, out)
                finally:
                    part.unlink(missing_ok=True)
            receipt.append({"artifactId": aid, "file": out.name, "sha256": expected, "bytes": size})
            print("VERIFIED", out.name)
        except Exception as e:
            failures.append({"artifactId": aid, "error": str(e)})
            print("FAILED", aid, str(e))
    report = {"verified": receipt, "failures": failures, "complete": not failures and len(receipt) == len(rows)}
    fd, report_path = tempfile.mkstemp(prefix="backup-receipt-", suffix=".json", dir=dest)
    with os.fdopen(fd, "w") as f:
        json.dump(report, f, indent=2)
        f.flush()
        os.fsync(f.fileno())
    print("Receipt:", report_path)
    if failures:
        raise SystemExit(1)


if __name__ == "__main__":
    main()

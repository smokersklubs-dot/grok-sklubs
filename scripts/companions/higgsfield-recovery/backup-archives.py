#!/usr/bin/env python3
"""Copy recorded CI archives into an explicitly chosen private local directory.
Requires authenticated gh CLI. Does not publish, delete or alter GitHub assets.
"""
import argparse, hashlib, json, os, re, shutil, subprocess
from pathlib import Path

REPO = "smokersklubs-dot/grok-sklubs"
def digest(path):
    with path.open("rb") as f:
        return hashlib.file_digest(f, "sha256").hexdigest()

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--ledger", type=Path, default=Path(__file__).with_name("recovery-ledger.json"))
    p.add_argument("--destination", type=Path, required=True, help="Existing owner-authorized private directory")
    p.add_argument("--execute", action="store_true", help="Without this flag, print a dry-run plan")
    a = p.parse_args()
    dest = a.destination.resolve(strict=True)
    if not dest.is_dir():
        p.error("Destination must be an existing directory")
    rows = json.loads(a.ledger.read_text())["archiveIndex"]
    total = sum(int(r["bytes"]) for r in rows)
    print(f"{len(rows)} archives, {total} bytes, destination: {dest}")
    if not a.execute:
        return
    if shutil.disk_usage(dest).free < total:
        raise SystemExit("Insufficient free disk space for full archive set")
    if os.name == "posix" and dest.stat().st_mode & 0o077:
        raise SystemExit("Destination must not be accessible to group or other users (chmod 700)")
    subprocess.run(["gh", "auth", "status", "--hostname", "github.com"], check=True)
    failures = []
    receipt = []
    for r in rows:
        try:
            aid = int(r["artifactId"])
            if aid <= 0 or not re.fullmatch(r"[a-zA-Z0-9._-]+", r["name"]):
                raise ValueError("Invalid archive identifier")
            expected = r["sha256"].removeprefix("sha256:")
            if not re.fullmatch(r"[a-f0-9]{64}", expected):
                raise ValueError("Missing or invalid checksum")
            out = dest / f"{aid}-{r['name']}.zip"
            if out.exists():
                if out.is_symlink() or digest(out) != expected or out.stat().st_size != int(r["bytes"]):
                    raise ValueError("Existing backup differs; refusing overwrite")
            else:
                part = out.with_suffix(".zip.part")
                try:
                    with part.open("xb") as f:
                        subprocess.run(["gh", "api", f"repos/{REPO}/actions/artifacts/{aid}/zip"], stdout=f, check=True, timeout=600)
                        f.flush()
                        os.fsync(f.fileno())
                    if digest(part) != expected or part.stat().st_size != int(r["bytes"]):
                        raise ValueError("Archive checksum or size mismatch")
                    os.link(part, out)
                finally:
                    if part.exists() and not part.is_symlink():
                        part.unlink()
            receipt.append({"artifactId": aid, "file": out.name, "sha256": expected, "bytes": out.stat().st_size})
            print("VERIFIED", out.name)
        except Exception as e:
            failures.append({"artifactId": r.get("artifactId"), "error": str(e)})
            print("FAILED", r.get("artifactId"), str(e))
    report = {"verified": receipt, "failures": failures, "complete": not failures and len(receipt) == len(rows)}
    fd = os.open(dest / "backup-receipt.json", os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
    with os.fdopen(fd, "w") as f:
        json.dump(report, f, indent=2)
    if failures:
        raise SystemExit(1)

if __name__ == "__main__":
    main()

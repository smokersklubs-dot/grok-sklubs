#!/usr/bin/env python3
"""FIN03: recover verified archives, copy to private R2, stage runtime animations.
Run on the VPS with gh authenticated to the private repository. No deployment.
Default is local preparation only; --upload explicitly enables R2 writes.
"""
import argparse, hashlib, json, os, re, subprocess, sys, tempfile, zipfile
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

REPO = "smokersklubs-dot/grok-sklubs"
ASSEMBLER = Path(__file__).resolve().parent / "higgsfield-recovery" / "assemble-original-candidate.py"
KEY_MOODS = set("idle wave joy think sleep talk look_left look_right surprised love laugh wink giggle dizzy peace ninja_poof".split())
ALL_MOODS = KEY_MOODS | set("look_up look_down shy curious sad pout yawn excited peekaboo talk_happy rock finger_guns shaka dab swagger heart_hands ninja_seals ninja_zen".split())

def digest(path):
    # Large archive reads can be briefly denied by antivirus scanning (and flaky volumes drop
    # reads mid-file); the same file reads fine moments later. Read in 1 MiB chunks and retry
    # OSError for up to ~3 minutes instead of failing the whole run.
    import time
    for attempt in range(90):
        try:
            h = hashlib.sha256()
            with path.open("rb") as f:
                for chunk in iter(lambda: f.read(1024 * 1024), b""):
                    h.update(chunk)
            return h.hexdigest(), path.stat().st_size
        except OSError:
            if attempt == 89:
                raise
            print("digest: unreadable file, retrying:", path.name, flush=True)
            time.sleep(2)

def archive_keys(aid, name, sha):
    if type(aid) is not int or aid <= 0 or not re.fullmatch("[a-f0-9]{64}", sha) or not re.fullmatch("fin03-original-[a-z0-9-]+", name):
        raise ValueError("Invalid artifact metadata")
    filename = f"{aid}-{name}.zip"
    return (f"originals/fin03/sha256/{sha}/{filename}", f"originals/fin03/{filename}")

def read_remote(base, key, token, sha, size, destination=None):
    """Only a missing object permits trying another key. Never mask a corrupt object."""
    try:
        response = urlopen(Request(base + key, headers={"Authorization": "Bearer " + token}), timeout=300)
    except HTTPError as e:
        if e.code == 404:
            return False
        raise
    with response:
        h = hashlib.sha256()
        n = 0
        for chunk in iter(lambda: response.read(1024 * 1024), b""):
            n += len(chunk)
            if n > size:
                raise ValueError("Remote object exceeds expected size: " + key)
            h.update(chunk)
            if destination is not None:
                destination.write(chunk)
        if (h.hexdigest(), n) != (sha, size):
            raise ValueError("Remote conflict: " + key)
    return True

def artifact(root, aid, name, sha, size, offline=False, restore_base=None, token=None, source_keys=None):
    keys = archive_keys(aid, name, sha)
    path = root / f"{aid}-{name}.zip"
    legacy = root / f"github-actions-artifact-{aid}.zip"
    if path.is_symlink() or legacy.is_symlink():
        raise ValueError("Unsafe archive symlink")
    if path.exists() and legacy.exists() and digest(legacy) != (sha, size):
        raise ValueError("Conflicting legacy archive")
    if not path.exists() and legacy.exists():
        if digest(legacy) != (sha, size):
            raise ValueError("Invalid legacy archive")
        os.link(legacy, path)
    if not path.exists():
        if offline:
            raise FileNotFoundError("Offline source missing: " + path.name)
        fd, tmp = tempfile.mkstemp(dir=root)
        try:
            with os.fdopen(fd, "wb") as f:
                if restore_base:
                    for key in keys:
                        if read_remote(restore_base + "/objects/", key, token, sha, size, f):
                            if source_keys is not None:
                                source_keys[aid] = key
                            break
                    else:
                        raise FileNotFoundError("Private R2 archive missing: " + path.name)
                else:
                    subprocess.run(["gh", "api", "repos/%s/actions/artifacts/%s/zip" % (REPO, aid)], stdout=f, check=True, timeout=600)
                f.flush()
                os.fsync(f.fileno())
            actual, n = digest(Path(tmp))
            if actual != sha or (size is not None and n != size):
                raise ValueError("Downloaded archive mismatch")
            os.link(tmp, path)
        finally:
            os.unlink(tmp)
    actual, n = digest(path)
    if actual != sha or (size is not None and n != size):
        raise ValueError("Existing archive mismatch; no overwrite: " + str(path))
    return path

def r2_copy(path, key, sha, size, base, token, alternate=None):
    if read_remote(base, key, token, sha, size):
        return "already_verified", key
    if alternate and read_remote(base, alternate, token, sha, size):
        return "already_verified", alternate
    headers = {"Authorization": "Bearer " + token}
    with path.open("rb") as f:
        with urlopen(Request(base + key, data=f, method="PUT", headers={**headers, "Content-Type":"application/octet-stream", "Content-Length":str(size), "If-None-Match":"*"}), timeout=300) as r:
            if not json.load(r).get("success"):
                raise ValueError("R2 upload failed")
    if not read_remote(base, key, token, sha, size):
        raise ValueError("R2 object missing after upload")
    return "uploaded_verified", key

def stage(z, root, coverage):
    for name in z.namelist():
        m = re.fullmatch(r"(?:([a-z0-9-]+)/)?(96|256)/([a-z0-9-]+)-([a-z_]+)\.webp", name)
        if not m:
            continue
        folder, px, cid, mood = m.groups()
        if folder is not None and folder != cid:
            raise ValueError("Mismatched companion directory: " + name)
        if mood not in ALL_MOODS:
            raise ValueError("Unknown animation: " + name)
        data = z.read(name)
        if data[:4] != b"RIFF" or data[8:12] != b"WEBP":
            raise ValueError("Invalid WebP signature")
        out = root / "companions" / "anim" / px / (cid + "-" + mood + ".webp")
        out.parent.mkdir(parents=True, exist_ok=True)
        if out.exists():
            if out.read_bytes() != data:
                raise ValueError("Staging collision: " + str(out))
        else:
            with out.open("xb") as f:
                f.write(data)
        coverage.setdefault(cid, {}).setdefault(mood, set()).add(px)

def r2_summary(results, upload):
    """Verified custody can include flat keys. The live R2 reader only knows SHA-keyed ZIPs."""
    canonical = {r["key"] for r in results if r["verified_r2_key"] == r["key"]}
    flat = {r["key"] for r in results
            if r["verified_r2_key"] == "originals/fin03/" + r["key"].rsplit("/", 1)[-1]}
    return {
        "r2_canonical_count": len(canonical),
        "r2_flat_only_count": len(flat),
        "r2_custody_verified": len(results) == 40 and len(canonical | flat) == 40,
        "r2_upload_complete": upload and len(results) == len(canonical) == 40,
        "playback_verified": False,
    }

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--archives", type=Path, required=True)
    p.add_argument("--staging", type=Path, required=True)
    p.add_argument("--upload", action="store_true")
    sources = p.add_mutually_exclusive_group()
    sources.add_argument("--offline", action="store_true", help="No GitHub or R2 downloads; require verified local ZIPs")
    sources.add_argument("--restore-r2", action="store_true", help="Restore missing originals from private R2, not GitHub")
    args = p.parse_args()
    if args.restore_r2 and args.upload:
        p.error("Restore and upload must be separate operations")
    args.archives = args.archives.resolve()
    args.staging = args.staging.resolve()
    if args.archives.is_relative_to(args.staging) or args.staging.is_relative_to(args.archives):
        raise ValueError("Separate private archive and staging directories required")
    args.archives.mkdir(mode=0o700, parents=True, exist_ok=True)
    args.staging.mkdir(mode=0o700, parents=True, exist_ok=True)
    if os.name == "posix" and any(p.stat().st_mode & 0o077 for p in (args.archives, args.staging)):
        raise ValueError("Archive and staging directories must be private (chmod 700)")
    if any(args.staging.iterdir()):
        raise ValueError("Staging directory must be empty; retain the previous receipt separately")
    if args.archives.resolve() == args.staging.resolve():
        raise ValueError("Separate archive and staging directories required")
    base = token = None
    if args.upload or args.restore_r2:
        account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
        token = os.environ["CLOUDFLARE_API_TOKEN"]
        if not re.fullmatch("[a-f0-9]{32}", account):
            raise ValueError("Invalid account ID")
        base = "https://api.cloudflare.com/client/v4/accounts/" + account + "/r2/buckets/sklubot-assets"
        def metadata(suffix):
            with urlopen(Request(base + suffix, headers={"Authorization": "Bearer " + token}), timeout=30) as response:
                envelope = json.load(response)
            if not envelope.get("success"):
                raise ValueError("R2 privacy check failed")
            return envelope["result"]
        if metadata("/domains/managed").get("enabled") is not False or metadata("/domains/custom").get("domains") != []:
            raise ValueError("Refusing original archives in a public or unverified bucket")
    records = json.loads(subprocess.check_output([sys.executable, str(ASSEMBLER), "--list-original-archives"], text=True))["archiveIndex"]
    if len(records) != 40 or len({a["artifactId"] for a in records}) != 40:
        raise ValueError("Unexpected archive count")
    if sum(a["bytes"] for a in records) != 4510587224:
        raise ValueError("Unexpected archive volume")
    coverage = {}; prepared = []; source_keys = {}
    for a in records:
        aid, name, sha, size = a["artifactId"], a["name"], a["sha256"].removeprefix("sha256:"), a["bytes"]
        if not re.fullmatch("fin03-original-[a-z0-9-]+", name):
            raise ValueError("Unexpected archive name")
        path = artifact(args.archives, aid, name, sha, size, args.offline, base if args.restore_r2 else None, token, source_keys)
        with zipfile.ZipFile(path) as z:
            if z.testzip() is not None:
                raise ValueError("ZIP CRC mismatch")
            stage(z, args.staging, coverage)
        key, alternate = archive_keys(aid, name, sha)
        prepared.append({"path":path, "key":key, "alternate":alternate, "sha256":sha, "bytes":size, "source_key":source_keys.get(aid)})
    if len(coverage) != 177 or any(not KEY_MOODS.issubset(m) or any(v != {"96","256"} for v in m.values()) for m in coverage.values()):
        raise ValueError("Incomplete staged animation collection")
    if sum(len(m) for m in coverage.values()) != 2850:
        raise ValueError("Unexpected essential/bonus loop count")
    # Reuse the qualified assembler: verify every original reference, GIF and WebP hash,
    # not just ZIP CRC, then emit the exact asset-backed shared runtime manifest.
    assembly = args.staging / "assembly-proof"
    subprocess.run([sys.executable, str(ASSEMBLER), "--archive-dir", str(args.archives), "--stage", str(assembly)], check=True)
    for px in (96, 256):
        for p in (assembly / "anim" / str(px)).glob("*.webp"):
            if digest(p) != digest(args.staging / "companions" / "anim" / str(px) / p.name):
                raise ValueError("Staged bytes differ from verified assembly")
    results = []
    journal = args.staging / "fin03-object-receipts.jsonl"
    for a in prepared:
        status, actual_key = r2_copy(a["path"], a["key"], a["sha256"], a["bytes"], base + "/objects/", token, a["alternate"]) if args.upload else ("local_verified", a["source_key"])
        results.append({k:v for k,v in a.items() if k not in ("path", "alternate", "source_key")} | {"status":status, "verified_r2_key":actual_key})
        with journal.open("a", encoding="utf-8") as f:
            f.write(json.dumps(results[-1]) + "\n")
            f.flush()
            os.fsync(f.fileno())
        print(status, actual_key or a["path"].name, flush=True)
    report = {"scope":"177 official originals; FIN03 staging only", "production_approved":False,
              **r2_summary(results, args.upload),
              "manifest_path": "assembly-proof/companionAnimation.ts",
              "archive_results":results, "animation_coverage":{cid:sorted(m) for cid,m in sorted(coverage.items())}}
    receipt = args.staging / "fin03-install-receipt.json"
    tmp = receipt.with_suffix(".tmp")
    tmp.write_text(json.dumps(report, indent=2))
    os.replace(tmp, receipt)
    if report["r2_flat_only_count"]:
        print("Flat-only originals cannot be served directly by the R2 reader. "
              "Use the verified companions/anim mirror and check playback separately.", file=sys.stderr)
    print("177 companions staged; no runtime activation. Receipt:", receipt)

if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""FIN03: recover verified archives, copy to private R2, stage runtime animations.
Run on the VPS with gh authenticated to the private repository. No deployment.
Default is local preparation only; --upload explicitly enables R2 writes.
"""
import argparse, hashlib, json, os, re, subprocess, tempfile, zipfile
from pathlib import Path
from urllib.request import Request, urlopen
from urllib.error import HTTPError

REPO = "smokersklubs-dot/grok-sklubs"
PROOF_ID = 16467222783
PROOF_SHA = "92adf90d812919746c2256bfd8287b1ba95ca42c40c5b2189181a9a09c7bc3da"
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

def artifact(root, aid, sha, size=None):
    if not isinstance(aid, int) or not re.fullmatch("[a-f0-9]{64}", sha):
        raise ValueError("Invalid artifact metadata")
    path = root / ("github-actions-artifact-%s.zip" % aid)
    if not path.exists():
        fd, tmp = tempfile.mkstemp(dir=root)
        try:
            with os.fdopen(fd, "wb") as f:
                subprocess.run(["gh", "api", "repos/%s/actions/artifacts/%s/zip" % (REPO, aid)], stdout=f, check=True)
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

def r2_copy(path, key, sha, size, base, token):
    url = base + key
    headers = {"Authorization": "Bearer " + token}
    def verify():
        try:
            with urlopen(Request(url, headers=headers), timeout=180) as r:
                h = hashlib.sha256(); n = 0
                for chunk in iter(lambda: r.read(1024*1024), b""):
                    h.update(chunk); n += len(chunk)
                if (h.hexdigest(), n) != (sha, size):
                    raise ValueError("Remote conflict: " + key)
                return True
        except HTTPError as e:
            if e.code == 404:
                return False
            raise
    if verify():
        return "already_verified"
    with path.open("rb") as f:
        with urlopen(Request(url, data=f, method="PUT", headers={**headers, "Content-Type":"application/octet-stream", "Content-Length":str(size)}), timeout=300) as r:
            if not json.load(r).get("success"):
                raise ValueError("R2 upload failed")
    if not verify():
        raise ValueError("R2 object missing after upload")
    return "uploaded_verified"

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

def main():
    p = argparse.ArgumentParser()
    p.add_argument("--archives", type=Path, required=True)
    p.add_argument("--staging", type=Path, required=True)
    p.add_argument("--upload", action="store_true")
    args = p.parse_args()
    args.archives.mkdir(parents=True, exist_ok=True)
    args.staging.mkdir(parents=True, exist_ok=True)
    if args.archives.resolve() == args.staging.resolve():
        raise ValueError("Separate archive and staging directories required")
    if args.upload:
        account = os.environ["CLOUDFLARE_ACCOUNT_ID"]
        token = os.environ["CLOUDFLARE_API_TOKEN"]
        if not re.fullmatch("[a-f0-9]{32}", account):
            raise ValueError("Invalid account ID")
        base = "https://api.cloudflare.com/client/v4/accounts/" + account + "/r2/buckets/sklubot-assets/objects/"
    proof = artifact(args.archives, PROOF_ID, PROOF_SHA)
    with zipfile.ZipFile(proof) as z:
        records = json.loads(z.read("assembly-report.json"))["archives"]
    if len(records) != 40 or len({a["artifactId"] for a in records}) != 40:
        raise ValueError("Unexpected archive count")
    if sum(a["bytes"] for a in records) != 4510587224:
        raise ValueError("Unexpected archive volume")
    coverage = {}; prepared = []
    for a in records:
        aid, name, sha, size = a["artifactId"], a["name"], a["sha256"], a["bytes"]
        if not re.fullmatch("fin03-original-[a-z0-9-]+", name):
            raise ValueError("Unexpected archive name")
        path = artifact(args.archives, aid, sha, size)
        with zipfile.ZipFile(path) as z:
            if z.testzip() is not None:
                raise ValueError("ZIP CRC mismatch")
            stage(z, args.staging, coverage)
        key = "originals/fin03/sha256/%s/%s-%s.zip" % (sha, aid, name)
        prepared.append({"path":path, "key":key, "sha256":sha, "bytes":size})
    if len(coverage) != 177 or any(not KEY_MOODS.issubset(m) or any(v != {"96","256"} for v in m.values()) for m in coverage.values()):
        raise ValueError("Incomplete staged animation collection")
    if sum(len(m) for m in coverage.values()) != 2850:
        raise ValueError("Unexpected essential/bonus loop count")
    results = []
    for a in prepared:
        status = r2_copy(a["path"], a["key"], a["sha256"], a["bytes"], base, token) if args.upload else "local_verified"
        results.append({k:v for k,v in a.items() if k != "path"} | {"status":status})
        print(status, a["key"], flush=True)
    report = {"scope":"FIN03 staging only", "production_approved":False,
              "archive_results":results, "animation_coverage":{cid:sorted(m) for cid,m in sorted(coverage.items())}}
    receipt = args.staging / "fin03-install-receipt.json"
    tmp = receipt.with_suffix(".tmp")
    tmp.write_text(json.dumps(report, indent=2))
    os.replace(tmp, receipt)
    print("177 companions staged; no runtime activation. Receipt:", receipt)

if __name__ == "__main__":
    main()

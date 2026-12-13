#!/usr/bin/env python3
"""Stage all verified original animated WebPs in a disposable qualification checkout.
No generation, permanent publication, external storage write or git commit.
"""
import argparse, hashlib, json, os, re, shutil, subprocess, tempfile, zipfile
from pathlib import Path, PurePosixPath

ROOT = Path(__file__).resolve().parents[3]
REPO = "smokersklubs-dot/grok-sklubs"
HERE = Path(__file__).resolve().parent
LIMIT = 25 * 1024 * 1024

def require(condition, message):
    if not condition:
        raise ValueError(message)

def sha(b):
    return hashlib.sha256(b).hexdigest()

def read_checked(z, name, expected, size=None):
    info = z.getinfo(name)
    require(not info.is_dir() and 0 < info.file_size <= LIMIT, "invalid member " + name)
    require(re.fullmatch(r"[a-f0-9]{64}", expected or "") is not None, "invalid digest")
    if size is not None:
        require(info.file_size == size, "member size mismatch " + name)
    data = z.read(info)
    require(sha(data) == expected, "member hash mismatch " + name)
    return data

def main():
    p = argparse.ArgumentParser(description=__doc__)
    p.add_argument("--stage", type=Path, required=True)
    p.add_argument("--apply-in-ci", action="store_true")
    args = p.parse_args()
    stage = args.stage.resolve()
    require(not stage.is_relative_to(ROOT), "staging must be outside checkout")
    require(not stage.exists(), "staging already exists")
    coverage = json.loads((HERE / "coverage-index.json").read_text())
    ledger = json.loads((HERE / "recovery-ledger.json").read_text())
    key = coverage["keyMoods"]
    mapping = coverage["byVariant"]
    require(len(mapping) == 177 and len(key) == len(set(key)) == 16, "unexpected coverage")
    expected = {(variant, mood) for variant in mapping for mood in key}
    bonus = {(v, m) for v, moods in mapping.items() for m in moods if m not in key}
    require(len(expected) == 2832 and len(bonus) == 18, "unexpected original scope")
    require(all(v == "coeur-menthe" for v, m in bonus), "unexpected bonus scope")
    rows = [r for r in ledger["archiveIndex"] if r["name"].startswith("fin03-original-") and r["name"] != "fin03-original-crops-48"]
    require(len(rows) == 40 and len({r["artifactId"] for r in rows}) == 40, "unexpected archive count")
    require(not any(r.get("expired") for r in rows), "expired original archive")
    if args.apply_in_ci:
        require(os.environ.get("GITHUB_ACTIONS") == "true", "apply is CI-only")
        require(os.environ.get("GITHUB_REF") == "refs/heads/qualification/fin03-higgsfield-original-loops", "wrong qualification branch")
        require(not subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT).strip(), "checkout not clean")
    stage.mkdir(mode=0o700, parents=True)
    for px in (96, 256):
        (stage / "anim" / str(px)).mkdir(parents=True)
    seen = set()
    references = {}
    receipt = []
    for row in rows:
        aid = int(row["artifactId"])
        require(aid > 0, "invalid artifact ID")
        with tempfile.TemporaryDirectory(dir=stage) as tmp:
            archive = Path(tmp) / "archive.zip"
            with archive.open("xb") as f:
                subprocess.run(["gh", "api", f"repos/{REPO}/actions/artifacts/{aid}/zip"],
                               stdout=f, check=True, timeout=600)
            with archive.open("rb") as f:
                actual = hashlib.file_digest(f, "sha256").hexdigest()
            require(archive.stat().st_size == int(row["bytes"]), f"archive size mismatch {aid}")
            require(actual == row["sha256"].removeprefix("sha256:"), f"archive hash mismatch {aid}")
            with zipfile.ZipFile(archive) as z:
                names = z.namelist()
                require(len(names) == len(set(names)), "duplicate archive entry")
                reports = [n for n in names if PurePosixPath(n).name == "report.json"]
                require(bool(reports), "missing report")
                for name in reports:
                    parent = PurePosixPath(name).parent
                    require(not parent.is_absolute() and ".." not in parent.parts, "unsafe report path")
                    require(z.getinfo(name).file_size <= 1024 * 1024, "oversize report")
                    report = json.loads(z.read(name))
                    variant = report["variant"]
                    require(variant in mapping and re.fullmatch(r"[a-z]+-[a-z-]+", variant), "unknown variant")
                    expected_moods = {m for v, m in (bonus if row["name"].endswith("-bonus") else expected) if v == variant}
                    require({item["mood"] for item in report["items"]} == expected_moods
                            and len(report["items"]) == len(expected_moods), "report mood mismatch")
                    refs = [r for r in report["references"] if r["status"] == "recovered"]
                    require(len(refs) == 1, "missing or ambiguous reference")
                    ref = refs[0]
                    require(ref["id"] in coverage["sourcePortraitReferences"][variant], "unexpected reference identity")
                    require(re.fullmatch(r"[a-f0-9-]{36}\.(png|webp|jpg)", ref["filename"]) is not None, "invalid reference name")
                    read_checked(z, str(parent / "reference" / ref["filename"]), ref["sha256"])
                    if variant in references:
                        require(references[variant] == ref["sha256"], "reference changed")
                    references[variant] = ref["sha256"]
                    for item in report["items"]:
                        mood = item["mood"]
                        pair = (variant, mood)
                        require(pair not in seen and item["status"] == "converted", "duplicate or incomplete loop")
                        job = item["selectedJobId"]
                        require(job in mapping[variant][mood] and re.fullmatch(r"[a-f0-9-]{36}", job), "unmapped job")
                        candidates = [c for c in item["candidates"] if c["jobId"] == job and c["status"] == "converted"]
                        require(len(candidates) == 1, "ambiguous candidate")
                        c = candidates[0]
                        read_checked(z, str(parent / "original" / (job + ".gif")), c["source"]["sha256"])
                        for px in (96, 256):
                            file = variant + "-" + mood + ".webp"
                            meta = c["outputs"][str(px)]
                            data = read_checked(z, str(parent / str(px) / file), meta["sha256"], meta["bytes"])
                            with (stage / "anim" / str(px) / file).open("xb") as out:
                                out.write(data)
                        seen.add(pair)
                receipt.append({"artifactId": aid, "name": row["name"], "sha256": actual, "bytes": archive.stat().st_size})
                print("Verified", aid, "total loops", len(seen), flush=True)
    require(seen == expected | bonus, "incomplete original matrix")
    require(len(references) == 177, "incomplete reference coverage")
    require(all(len(list((stage / "anim" / str(px)).glob("*.webp"))) == 2850 for px in (96, 256)), "file count mismatch")
    manifest = {v: sorted(m for vv, m in seen if vv == v) for v in sorted(mapping)}
    manifest_path = ROOT / "server/src/clientshared/companionAnimation.ts"
    old = manifest_path.read_text()
    start = old.index("const COMMITTED = ")
    end = old.index("export const isAnimatedCompanion", start)
    replacement = "export const ANIMATED_COMPANIONS: Readonly<Record<string, readonly CompanionMood[]>> = " + json.dumps(manifest, separators=(",", ":")) + ";\n"
    generated = old[:start] + replacement + old[end:]
    (stage / "companionAnimation.ts").write_text(generated)
    report = {"scope": "177 original variants only; isolated candidate; not artistic approval or commercial integration",
              "essentialLoops": len(expected), "bonusLoops": len(bonus), "animatedWebps": len(seen)*2,
              "referencesVerified": len(references), "archives": receipt, "missingEssentialLoops": 1776,
              "appliedToDisposableCheckout": args.apply_in_ci}
    (stage / "assembly-report.json").write_text(json.dumps(report, indent=2))
    if args.apply_in_ci:
        # Only the disposable qualification checkout is modified. Existing Git blobs remain intact.
        for px in (96, 256):
            dest = ROOT / "web/public/companions/anim" / str(px)
            dest.mkdir(parents=True, exist_ok=True)
            for src in (stage / "anim" / str(px)).glob("*.webp"):
                shutil.copyfile(src, dest / src.name)
        manifest_path.write_text(generated)
    print(json.dumps({k:v for k,v in report.items() if k != "archives"}), flush=True)

if __name__ == "__main__":
    main()

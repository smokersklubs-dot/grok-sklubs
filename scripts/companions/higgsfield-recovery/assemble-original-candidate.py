#!/usr/bin/env python3
"""Assemble the 177 official original companions from verified archives.
Offline release preparation is explicit and requires a clean disposable checkout.
No generation, external storage write, Git commit or deployment.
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
    p.add_argument("--stage", type=Path, help="New private staging directory outside checkout")
    p.add_argument("--archive-dir", type=Path, help="Use verified local ZIPs (no network, even after Actions expiry)")
    mode = p.add_mutually_exclusive_group()
    mode.add_argument("--list-original-archives", action="store_true",
                      help="Print the exact 40-payload ledger without downloading or writing anything")
    mode.add_argument("--apply-in-ci", action="store_true")
    mode.add_argument("--apply-release", action="store_true",
                      help="Prepare a clean disposable release checkout using local archives only")
    args = p.parse_args()
    require(not args.apply_release or args.archive_dir is not None, "release requires offline archives")
    archive_dir = args.archive_dir.resolve(strict=True) if args.archive_dir else None
    if archive_dir:
        require(archive_dir.is_dir(), "archive directory is not a directory")
    coverage = json.loads((HERE / "coverage-index.json").read_text())
    ledger = json.loads((HERE / "recovery-ledger.json").read_text())
    key = coverage["keyMoods"]
    mapping = coverage["byVariant"]
    require(len(mapping) == 177 and len(key) == len(set(key)) == 16, "unexpected coverage")
    expected = {(variant, mood) for variant in mapping for mood in key}
    bonus = {(v, m) for v, moods in mapping.items() for m in moods if m not in key}
    require(len(expected) == 2832 and len(bonus) == 18, "unexpected original scope")
    require(all(v == "coeur-menthe" for v, m in bonus), "unexpected bonus scope")
    # Explicit original payload names: never consume an assembly proof or review ZIP.
    shapes = {variant.split("-", 1)[0] for variant in mapping}
    require(len(shapes) == 18, "unexpected shape count")
    names = {f"fin03-original-{s}-{n:02}" for s in shapes for n in (1, 2)}
    names |= {"fin03-original-boule-cerise", "fin03-original-anneau-menthe",
              "fin03-original-coeur-menthe", "fin03-original-coeur-menthe-bonus"}
    rows = [r for r in ledger["archiveIndex"] if r["name"] in names]
    require(len(rows) == 40 and {r["name"] for r in rows} == names
            and len({r["artifactId"] for r in rows}) == 40, "unexpected original payload inventory")
    if args.list_original_archives:
        require(args.stage is None and args.archive_dir is None, "listing does not use a staging or archive directory")
        print(json.dumps({"archiveIndex": rows}, indent=2))
        return
    require(args.stage is not None, "assembly requires --stage")
    stage = args.stage.resolve()
    require(not stage.is_relative_to(ROOT), "staging must be outside checkout")
    require(not stage.exists(), "staging already exists")
    if archive_dir is None:
        require(not any(r.get("expired") for r in rows), "expired original archive; use --archive-dir")
    if args.apply_in_ci:
        require(os.environ.get("GITHUB_ACTIONS") == "true", "apply is CI-only")
        live01_pr = (os.environ.get("GITHUB_EVENT_NAME") == "pull_request"
                     and os.environ.get("GITHUB_HEAD_REF") == "feature/live01-native-companion-activity"
                     and os.environ.get("GITHUB_REPOSITORY") == REPO)
        require(live01_pr or os.environ.get("GITHUB_REF") in {
            "refs/heads/qualification/fin03-higgsfield-original-loops",
            "refs/heads/fix/fin03-official-177-offline-release",
        }, "wrong qualification branch")
    if args.apply_in_ci or args.apply_release:
        require(not subprocess.check_output(["git", "status", "--porcelain"], cwd=ROOT).strip(),
                "checkout not clean; use a disposable worktree")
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
            if archive_dir is not None:
                archive = archive_dir / f'{aid}-{row["name"]}.zip'
                require(archive.is_file() and not archive.is_symlink(),
                        f"missing or unsafe local archive {aid}")
            else:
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
    # LIVE01 already declares every official animation, with an R2 fallback.
    # Preserve the shared runtime declaration byte-for-byte if its matrix agrees.
    if "const COMMITTED = " in old:
        start = old.index("const COMMITTED = ")
        end = old.index("export const isAnimatedCompanion", start)
        replacement = "export const ANIMATED_COMPANIONS: Readonly<Record<string, readonly CompanionMood[]>> = " + json.dumps(manifest, separators=(",", ":")) + ";\\n"
        generated = old[:start] + replacement + old[end:]
    else:
        script = ('import {pathToFileURL} from "node:url";'
                  'const m=await import(pathToFileURL(process.argv[1]).href);'
                  'const c=await import(pathToFileURL(process.argv[2]).href);'
                  'console.log(JSON.stringify({manifest:m.ANIMATED_COMPANIONS,ids:c.COMPANION_IDS}));')
        actual = json.loads(subprocess.check_output(
            ["node", "--experimental-strip-types", "--input-type=module", "-e", script,
             str(manifest_path), str(ROOT / "server/src/companions.ts")], cwd=ROOT, text=True))
        require(len(actual["ids"]) == 177 and set(actual["ids"]) == set(mapping), "catalogue mismatch")
        require({v: sorted(moods) for v, moods in actual["manifest"].items()} == manifest,
                "shared runtime animation manifest differs from verified originals")
        generated = old
    (stage / "companionAnimation.ts").write_text(generated)
    report = {"scope": "177 official originals only; not artistic approval or deployment",
              "essentialLoops": len(expected), "bonusLoops": len(bonus), "animatedWebps": len(seen)*2,
              "referencesVerified": len(references), "archives": receipt,
              "missingEssentialLoops": len(expected - seen),
              "archiveSource": "offline" if archive_dir is not None else "github-actions",
              "appliedToDisposableCheckout": args.apply_in_ci or args.apply_release}
    (stage / "assembly-report.json").write_text(json.dumps(report, indent=2))
    if args.apply_in_ci or args.apply_release:
        # A clean disposable checkout only; do not commit the generated art.
        for px in (96, 256):
            dest = ROOT / "web/public/companions/anim" / str(px)
            dest.mkdir(parents=True, exist_ok=True)
            for src in (stage / "anim" / str(px)).glob("*.webp"):
                shutil.copyfile(src, dest / src.name)
        manifest_path.write_text(generated)
    print(json.dumps({k:v for k,v in report.items() if k != "archives"}), flush=True)

if __name__ == "__main__":
    main()

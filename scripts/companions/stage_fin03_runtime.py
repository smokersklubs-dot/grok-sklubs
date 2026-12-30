#!/usr/bin/env python3
"""Rebuild or verify the FIN03 preproduction mirror offline, without modifying the checkout or a mounted volume."""
import argparse
import hashlib
import json
import os
import re
import tempfile
import zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
PREFIX = "web/public/companions/anim/"
MANIFEST = "LIVE01-runtime-integrity.json"
EXPECTED = json.loads(Path(__file__).with_name("fin03-runtime.json").read_bytes())
MANIFEST_SHA = EXPECTED["manifestSha256"]
MIRROR_SHA = EXPECTED["mirrorSha256"]
SERVED_SHA = EXPECTED["servedSha256"]
PACKS, FILES, BUNDLED = 5, 5700, 164
LOOP = re.compile(r"(96|256)/[a-z0-9_-]+\.webp")


def fingerprint(entries, prefix):
    digest = hashlib.sha256()
    for path in sorted(entries):
        digest.update(f"{entries[path]}  {prefix}{path}\n".encode("ascii"))
    return digest.hexdigest()


def hashes(directory):
    if directory.is_symlink() or not directory.is_dir():
        raise ValueError(f"Missing animation directory or symlink: {directory}")
    result = {}
    for path in directory.rglob("*"):
        key = path.relative_to(directory).as_posix()
        if path.is_symlink():
            raise ValueError("Symlinks not allowed")
        if key in ("96", "256") and path.is_dir():
            continue
        if not LOOP.fullmatch(key) or not path.is_file() or path.stat().st_size > 2_000_000:
            raise ValueError(f"Unexpected animation entry: {key}")
        result[key] = hashlib.sha256(path.read_bytes()).hexdigest()
    return result


def verify(mirror, bundle):
    extra, build = hashes(mirror), hashes(bundle)
    if len(extra) != FILES - BUNDLED or fingerprint(extra, PREFIX) != MIRROR_SHA:
        raise ValueError("Missing or modified FIN03 mirror")
    if len(build) != BUNDLED or extra.keys() & build.keys():
        raise ValueError("Unexpected bundled inventory or overlapping animations")
    if fingerprint({**extra, **build}, "/companions/anim/") != SERVED_SHA:
        raise ValueError("Build and mirror do not match the approved catalogue")


def unpack(source, directory, build):
    manifest = source / MANIFEST
    if manifest.is_symlink() or not manifest.is_file() or manifest.stat().st_size > 3_000_000:
        raise ValueError("Invalid runtime manifest")
    raw = manifest.read_bytes()
    if hashlib.sha256(raw).hexdigest() != MANIFEST_SHA:
        raise ValueError("Runtime manifest SHA-256 mismatch")
    doc = json.loads(raw)
    expected = {item["path"]: item for item in doc["files"]}
    if len(doc["packs"]) != PACKS or len(expected) != FILES or len(doc["files"]) != FILES:
        raise ValueError("Wrong number of packs or files")
    for pack in doc["packs"]:
        name = pack["name"]
        path = source / name
        if not re.fullmatch(r"SKLUBOT-FIN03-animations-(96|256-0[1-4])\.zip", name) or path.is_symlink() or not path.is_file():
            raise ValueError("Unexpected distribution archive")
        with path.open("rb") as stream:
            digest = hashlib.sha256()
            for block in iter(lambda: stream.read(1024 * 1024), b""):
                digest.update(block)
            if stream.tell() != pack["bytes"] or digest.hexdigest() != pack["sha256"]:
                raise ValueError(f"Wrong size or SHA-256 for {name}")
            stream.seek(0)
            with zipfile.ZipFile(stream) as archive:
                if len(archive.infolist()) != pack["files"]:
                    raise ValueError("Unexpected member count")
                for member in archive.infolist():
                    key = member.filename.removeprefix(PREFIX)
                    item = expected.pop(member.filename, None)
                    if not item or not LOOP.fullmatch(key) or item["pack"] != name or member.filename != PREFIX + key:
                        raise ValueError("Unknown, misplaced or repeated loop")
                    if not 0 < member.file_size == item["bytes"] < 2_000_000:
                        raise ValueError("Invalid animation size")
                    data = archive.read(member)
                    if hashlib.sha256(data).hexdigest() != item["sha256"]:
                        raise ValueError("Invalid animation digest")
                    if key not in build:
                        dest = directory / key
                        dest.parent.mkdir(parents=True, exist_ok=True)
                        with dest.open("xb") as output:
                            output.write(data)
    if expected:
        raise ValueError("Incomplete distribution packs")


def stage(source, output, bundle):
    if output.exists() or output.is_symlink():
        raise FileExistsError("Staging must be a new directory")
    if output.resolve().is_relative_to(ROOT) or output.resolve().is_relative_to(source.resolve()):
        raise ValueError("Choose a private staging path outside the checkout and archive directory")
    # Prepare in a private sibling, then expose only a fully reread and verified directory.
    with tempfile.TemporaryDirectory(dir=output.parent) as temp:
        candidate = Path(temp) / "staging"
        candidate.mkdir(mode=0o700)
        mirror = candidate / "companions/anim"
        unpack(source, mirror, hashes(bundle))
        verify(mirror, bundle)
        if output.exists() or output.is_symlink():
            raise FileExistsError("Staging already exists")
        candidate.rename(output)


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    mode = parser.add_mutually_exclusive_group(required=True)
    mode.add_argument("--packs", type=Path, help="directory with the pinned LIVE01 manifest and five distribution ZIPs")
    mode.add_argument("--verify", type=Path, help="read-only check of a mirror's anim directory")
    parser.add_argument("--staging", type=Path, help="new directory outside the checkout, under an existing private parent")
    args = parser.parse_args()
    if bool(args.packs) != bool(args.staging):
        parser.error("--staging is required with --packs only")
    bundle = ROOT / PREFIX
    try:
        if args.packs:
            os.umask(0o077)
            stage(args.packs, args.staging, bundle)
        else:
            verify(args.verify, bundle)
    except (ValueError, OSError, zipfile.BadZipFile) as exc:
        parser.exit(1, f"FIN03 verification failed: {exc}\n")
    print(f"Verified {FILES - BUNDLED} mirror and {BUNDLED} bundled files. No deployment or R2 writes.")


if __name__ == "__main__":
    main()

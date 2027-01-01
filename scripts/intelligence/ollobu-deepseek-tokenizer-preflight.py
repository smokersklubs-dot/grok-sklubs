#!/usr/bin/env python3
"""CPU-only DeepSeek V7 tokenizer diagnostic. Does not load weights or allocate CUDA.

Supply independently verified SHA-256 values for the exact public model's tokenizer
files, not hashes merely computed from the downloaded Kaggle copy.
"""
import argparse
import hashlib
import hmac
import json
from pathlib import Path
import re

MODEL_ID = "deepseek-r1-0528-qwen3-8b"
FILES = ("tokenizer.json", "tokenizer_config.json")
MAX_BYTES = 64 * 1024 * 1024
FIXTURES = {
    "json": '{"status":"ok", "count":3}',
    "french": "Le colis est prêt.",
    "code": "def add(a, b):\n    return a + b",
    "classification": "delivered pending",
}

def verified_files(directory, hashes):
    if set(hashes) != set(FILES):
        raise ValueError("Both trusted tokenizer digests are required.")
    verified = {}
    for name in FILES:
        expected = hashes[name]
        if not isinstance(expected, str) or not re.fullmatch(r"[a-fA-F0-9]{64}", expected):
            raise ValueError(f"Invalid trusted digest for {name}.")
        with (directory / name).open("rb") as stream:
            raw = stream.read(MAX_BYTES + 1)
        if not raw or len(raw) > MAX_BYTES or not hmac.compare_digest(hashlib.sha256(raw).hexdigest(), expected.lower()):
            raise ValueError(f"Unverified tokenizer file: {name}.")
        obj = json.loads(raw)
        if not isinstance(obj, dict):
            raise ValueError(f"Invalid tokenizer document: {name}.")
        verified[name] = raw.decode("utf-8")
    return verified

def check_roundtrip(tokenizer):
    failed = []
    for case, expected in FIXTURES.items():
        ids = tokenizer.encode(expected, add_special_tokens=False).ids
        if not ids or tokenizer.decode(ids, skip_special_tokens=False) != expected:
            failed.append(case)
    return failed

def preflight(directory, hashes):
    verified = verified_files(directory, hashes)
    # Parse the exact verified bytes with the offline tokenizer backend; no remote code.
    from tokenizers import Tokenizer
    tokenizer = Tokenizer.from_str(verified["tokenizer.json"])
    failed = check_roundtrip(tokenizer)
    return {"model": MODEL_ID, "cpu_tokenizer_roundtrip": not failed,
            "failed_cases": failed, "gpu_qualified": False,
            "actual_transformers_decode_path_qualified": False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--tokenizer-sha256", required=True)
    parser.add_argument("--config-sha256", required=True)
    args = parser.parse_args()
    try:
        result = preflight(args.directory, dict(zip(FILES, (args.tokenizer_sha256, args.config_sha256))))
    except (OSError, ValueError, ImportError) as error:
        parser.exit(1, f"CPU preflight refused: {error}\n")
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["cpu_tokenizer_roundtrip"] else 1

if __name__ == "__main__":
    raise SystemExit(main())

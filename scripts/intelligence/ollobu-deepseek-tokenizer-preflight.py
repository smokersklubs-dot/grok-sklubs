#!/usr/bin/env python3
"""CPU-only DeepSeek V7 tokenizer diagnostic. Does not load weights or allocate CUDA.

Supply independently verified SHA-256 values for the exact public model's tokenizer
and model configuration files, not hashes merely computed from the same Kaggle copy.
The two decoding paths are compared without loading any weights or changing the tokenizer.
"""
import argparse
import hashlib
import hmac
import json
from pathlib import Path
import re
import tempfile

MODEL_ID = "deepseek-r1-0528-qwen3-8b"
FILES = ("tokenizer.json", "tokenizer_config.json", "config.json")
V7_TRANSFORMERS_VERSION = "5.20.2"
MAX_BYTES = 64 * 1024 * 1024
FIXTURES = {
    "json": '{"status":"ok", "count":3}',
    "french": "Le colis est prêt.",
    "code": "def add(a, b):\n    return a + b",
    "classification": "delivered pending",
}

def verified_files(directory, hashes):
    if set(hashes) != set(FILES):
        raise ValueError("All three trusted configuration digests are required.")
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

def compare_decode_paths(backend, wrapper):
    """Use identical token IDs across both decoders and compare the encoders too."""
    diagnostics = {}
    for case, expected in FIXTURES.items():
        ids = backend.encode(expected, add_special_tokens=False).ids
        wrapped_ids = wrapper.encode(expected, add_special_tokens=False)
        diagnostics[case] = {
            "same_ids": bool(ids) and ids == wrapped_ids,
            "backend_decoded_exact": bool(ids) and backend.decode(ids, skip_special_tokens=True) == expected,
            "wrapper_decoded_exact": bool(ids) and wrapper.decode(ids, skip_special_tokens=True) == expected,
            "wrapper_roundtrip_exact": bool(wrapped_ids) and wrapper.decode(wrapped_ids, skip_special_tokens=True) == expected,
        }
    return diagnostics

def preflight(directory, hashes):
    verified = verified_files(directory, hashes)
    # Parse the exact verified bytes with the offline tokenizer backend; no remote code.
    from tokenizers import Tokenizer
    import transformers
    if transformers.__version__ != V7_TRANSFORMERS_VERSION:
        raise ValueError(f"Exact V7 Transformers {V7_TRANSFORMERS_VERSION} required for this comparison.")
    tokenizer = Tokenizer.from_str(verified["tokenizer.json"])
    failed = check_roundtrip(tokenizer)
    # Give AutoTokenizer only the verified configuration bytes. No weights, remote
    # scripts, network files, alternate tokenizer or source-directory siblings.
    with tempfile.TemporaryDirectory(prefix="ollobu-tokenizer-") as tmp:
        snapshot = Path(tmp)
        for name, content in verified.items():
            (snapshot / name).write_bytes(content.encode("utf-8"))
        wrapper = transformers.AutoTokenizer.from_pretrained(
            str(snapshot), local_files_only=True, trust_remote_code=False, use_fast=True)
        paths = compare_decode_paths(tokenizer, wrapper)
    mismatches = [case for case, checks in paths.items() if not all(checks.values())]
    return {"model": MODEL_ID, "transformers": transformers.__version__,
            "declared_tokenizer_class": json.loads(verified["tokenizer_config.json"]).get("tokenizer_class"),
            "declared_decoder_type": (json.loads(verified["tokenizer.json"]).get("decoder") or {}).get("type"),
            "actual_tokenizer_class": type(wrapper).__name__,
            "cpu_tokenizer_roundtrip": not failed, "failed_cases": failed,
            "cpu_decode_comparison": paths, "decode_mismatches": mismatches,
            "cpu_preflight_passed": not failed and not mismatches,
            "gpu_qualified": False, "actual_transformers_decode_path_qualified": False}

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("directory", type=Path)
    parser.add_argument("--tokenizer-sha256", required=True)
    parser.add_argument("--config-sha256", required=True, help="tokenizer_config.json SHA-256")
    parser.add_argument("--model-config-sha256", required=True, help="config.json SHA-256")
    args = parser.parse_args()
    try:
        result = preflight(args.directory, dict(zip(FILES, (args.tokenizer_sha256, args.config_sha256, args.model_config_sha256))))
    except (OSError, ValueError, ImportError) as error:
        parser.exit(1, f"CPU preflight refused: {error}\n")
    print(json.dumps(result, ensure_ascii=False))
    return 0 if result["cpu_preflight_passed"] else 1

if __name__ == "__main__":
    raise SystemExit(main())

#!/usr/bin/env python3
"""Offline media lab adapter. FLUX.2 image only; Wan video remains blocked pending proof."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import tempfile
import time

CATALOG = json.loads(Path(__file__).with_name("ollobu-kaggle-models.json").read_text())["media_models"]
FLUX = "flux2-klein-4b"
WAN = "wan22-ti2v-5b"

def validate_request(model, mode, env, prompt, source=None):
    if model != FLUX:
        raise SystemExit("Wan video disabled: two validated MP4 results required before any native integration.")
    if env.get("OLLOBU_GPU_ISOLATED_LAB") != "1" or env.get("OLLOBU_GPU_MEDIA_LAB") != "1":
        raise SystemExit("Explicit isolated media lab opt-in required; disabled by default.")
    if mode not in CATALOG[FLUX]["modes"] or (mode == "image-edit") != bool(source):
        raise SystemExit("Unsupported mode or missing/unexpected source image.")
    if not isinstance(prompt, str) or not 1 <= len(prompt.strip()) <= 4096:
        raise SystemExit("Prompt required; maximum 4096 characters.")

def verify_snapshot(directory, expected):
    root = directory.resolve()
    if not root.is_dir() or not isinstance(expected, dict) or not expected:
        raise SystemExit("Local snapshot and trusted SHA-256 manifest required.")
    actual = {}
    for path in root.rglob("*"):
        if path.is_symlink():
            raise SystemExit("Symlink in model snapshot; copy verified local regular files first.")
        if path.is_file():
            actual[path.relative_to(root).as_posix()] = path
    if "model_index.json" not in actual or set(actual) != set(expected):
        raise SystemExit("Snapshot files must match the trusted manifest exactly.")
    for name, path in actual.items():
        digest = expected[name]
        if not isinstance(digest, str) or not re.fullmatch(r"[a-fA-F0-9]{64}", digest):
            raise SystemExit("Invalid SHA-256 in manifest.")
        with path.open("rb") as stream:
            if hashlib.file_digest(stream, "sha256").hexdigest() != digest.lower():
                raise SystemExit("Snapshot checksum mismatch.")
    return root

def output_path(path):
    if path.suffix.lower() != ".png" or not path.parent.is_dir() or path.exists() or path.is_symlink():
        raise SystemExit("Output must be a new local PNG in an existing directory.")
    return path

def save_png(image, target):
    fd, filename = tempfile.mkstemp(suffix=".png", dir=target.parent)
    os.close(fd)
    try:
        image.save(filename, format="PNG")
        os.link(filename, target)  # Atomic, fails if a file appeared meanwhile.
    finally:
        Path(filename).unlink(missing_ok=True)

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["describe", "render"])
    parser.add_argument("--model", choices=CATALOG, required=True)
    parser.add_argument("--mode", default="text-to-image")
    parser.add_argument("--snapshot", type=Path)
    parser.add_argument("--sha256-manifest", type=Path)
    parser.add_argument("--prompt")
    parser.add_argument("--source", type=Path)
    parser.add_argument("--output", type=Path)
    parser.add_argument("--gpu", type=int, default=0)
    parser.add_argument("--seed", type=int, default=123)
    args = parser.parse_args()
    if args.action == "describe":
        print(json.dumps({"model":args.model,"profile":CATALOG[args.model],"network":"none"}))
        return
    validate_request(args.model, args.mode, os.environ, args.prompt, args.source)
    if not args.snapshot or not args.sha256_manifest or not args.output:
        raise SystemExit("Snapshot, SHA-256 manifest, and output required.")
    output = output_path(args.output)
    snapshot = verify_snapshot(args.snapshot, json.loads(args.sha256_manifest.read_text()))
    # No model downloads, Hugging Face API calls or telemetry. The operator must also
    # disable outbound network at the process/container level before this lab is run.
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    import numpy as np
    import torch
    from PIL import Image
    from diffusers import Flux2KleinPipeline
    if not torch.cuda.is_available() or not 0 <= args.gpu < torch.cuda.device_count():
        raise SystemExit("CUDA device unavailable. No CPU fallback.")
    if torch.cuda.mem_get_info(args.gpu)[0] < 10240 * 2**20:
        raise SystemExit("Need at least 10 GiB free VRAM (conservative lab threshold).")
    params = {}
    if args.source:
        with Image.open(args.source) as img:
            if img.width * img.height > 16_000_000:
                raise SystemExit("Input image too large.")
            params["image"] = img.convert("RGB")
    if not 0 <= args.seed < 2**63:
        raise SystemExit("Invalid seed.")
    profile = CATALOG[FLUX]
    pipe = Flux2KleinPipeline.from_pretrained(str(snapshot), torch_dtype=torch.float16,
                  local_files_only=True, use_safetensors=True)
    pipe.enable_model_cpu_offload(gpu_id=args.gpu)
    torch.cuda.reset_peak_memory_stats(args.gpu)
    started = time.monotonic()
    image = pipe(prompt=args.prompt, height=profile["height"], width=profile["width"],
                 guidance_scale=profile["guidance_scale"], num_inference_steps=profile["steps"],
                 generator=torch.Generator("cpu").manual_seed(args.seed), **params).images[0]
    torch.cuda.synchronize(args.gpu)
    rgb = np.asarray(image.convert("RGB"))
    if not np.isfinite(rgb).all() or rgb.std() <= 2 or image.size != (profile["width"], profile["height"]):
        raise SystemExit("Invalid or blank generated image.")
    elapsed = time.monotonic() - started
    peak = torch.cuda.max_memory_allocated(args.gpu) / 2**20
    save_png(image, output)
    with output.open("rb") as stream:
        digest = hashlib.file_digest(stream, "sha256").hexdigest()
    print(json.dumps({"model":args.model,"revision":profile["revision"],"mode":args.mode,
                      "artifact":str(output),"mime":"image/png","width":image.width,"height":image.height,
                      "sha256":digest,"bytes":output.stat().st_size,"seconds":elapsed,"peak_gpu_mib":peak,
                      "local_only":True}))

if __name__ == "__main__":
    main()

#!/usr/bin/env python3
"""Offline media lab adapter. Wan remediation is experimental; explicit lab opt-in only."""
import argparse
import gc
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
    if model not in CATALOG or (model == WAN and env.get("OLLOBU_GPU_WAN_LAB") != "1"):
        raise SystemExit("Wan is unqualified; explicit experimental video lab opt-in required.")
    if env.get("OLLOBU_GPU_ISOLATED_LAB") != "1" or env.get("OLLOBU_GPU_MEDIA_LAB") != "1":
        raise SystemExit("Explicit isolated media lab opt-in required; disabled by default.")
    if mode not in CATALOG[model]["modes"] or (mode in ("image-edit", "image-to-video")) != bool(source):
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

def output_path(path, model=FLUX):
    if path.suffix.lower() != (".mp4" if model == WAN else ".png") or not path.parent.is_dir() or path.exists() or path.is_symlink():
        raise SystemExit("Output must be a new local artifact with the expected extension.")
    return path

def save_png(image, target):
    fd, filename = tempfile.mkstemp(suffix=".png", dir=target.parent)
    os.close(fd)
    try:
        image.save(filename, format="PNG")
        os.link(filename, target)  # Atomic, fails if a file appeared meanwhile.
    finally:
        Path(filename).unlink(missing_ok=True)

def require_device(actual, expected):
    if str(actual) != str(expected):
        raise RuntimeError(f"Wan device mismatch: expected {expected}, got {actual}; no fallback.")

def require_module_device(module, expected):
    # Timesteps projections may have no weights (e.g. sinusoidal embeddings).
    # All actual parameters and buffers must still match the requested GPU.
    for tensor in module.parameters():
        require_device(tensor.device, expected)
    for tensor in module.buffers():
        require_device(tensor.device, expected)

def wan_precision(precision, capability, bf16_supported, free_bytes):
    """Pure conservative preflight: native BF16 only, no automatic downgrade."""
    if precision not in ("fp16", "bf16"):
        raise ValueError("Unsupported Wan precision.")
    minimum_gib = 24 if precision == "bf16" else 14
    if precision == "bf16" and (capability[0] < 8 or not bf16_supported):
        raise SystemExit("Native BF16 CUDA is required; no FP16 fallback.")
    if free_bytes < minimum_gib * 2**30:
        raise SystemExit(f"Need at least {minimum_gib} GiB free VRAM for this Wan profile.")
    return precision

def normalize_video(frames, width=448, height=256, count=17):
    import numpy as np
    a = np.asarray(frames)
    if a.shape != (count, height, width, 3) or not np.isfinite(a).all():
        raise ValueError("Invalid Wan frame shape or non-finite values.")
    if np.issubdtype(a.dtype, np.floating):
        if float(a.min()) < -0.001 or float(a.max()) > 1.001:
            raise ValueError("Expected normalized float frames in [0,1].")
        a = np.rint(np.clip(a,0,1)*255).astype(np.uint8)
    elif a.dtype != np.uint8:
        raise ValueError("Expected float [0,1] or uint8 frames.")
    motion = float(np.abs(a[1:].astype("float32") - a[:-1].astype("float32")).mean())
    if float(a.std()) <= 2 or motion <= 0.15:
        raise ValueError("Blank or static video.")
    return a, motion

def save_mp4(frames, target):
    from PIL import Image
    from diffusers.utils import export_to_video
    fd, filename = tempfile.mkstemp(suffix=".mp4", dir=target.parent)
    os.close(fd)
    try:
        export_to_video([Image.fromarray(frame) for frame in frames], filename, fps=16)
        with open(filename,"rb") as stream:
            if Path(filename).stat().st_size <= 1000 or stream.read(8)[4:] != b"ftyp":
                raise ValueError("Invalid MP4 container.")
        os.link(filename,target)
    finally:
        Path(filename).unlink(missing_ok=True)

def wan_settings(model, mode, profile, prompt):
    negative = "black screen, blank frames, blur, distortion, flicker, artifacts"
    if profile == "baseline":
        return prompt, negative, 24
    if profile == "product-locked" and model == WAN and mode == "image-to-video":
        return ("Locked studio shot. The centered product retains the exact shape, surface, colors and position "
                "of the reference. Only a soft reflection travels slowly across its surface. Steady exposure, "
                "smooth continuous motion.", negative + ", camera orbit, zoom, morphing, color changes", 40)
    if profile != "product-wide" or model != WAN or mode != "text-to-video":
        raise ValueError("Product framing is restricted to Wan text-to-video.")
    return ("Locked wide frontal studio shot. One upright matte navy blue unbranded paper pouch, "
            "fully visible from sealed top to base, centered with generous empty margins on every side. "
            "Pale gray seamless backdrop. Static upright pouch facing directly toward the camera. "
            "Only a soft moving light reflection on the stationary pouch. "
            "Fixed camera distance, unchanged rectangular silhouette and uniform navy color.",
            negative + ", close-up, zoom, camera movement, rotation, turning, tilt, profile view, perspective change, "
            "cropped edges, cropped base, color shifts, morphing, duplicate products, lettering", 40)


def render_wan(args, snapshot, output):
    import torch
    from PIL import Image, ImageOps
    from transformers import AutoTokenizer, UMT5EncoderModel
    from diffusers import WanPipeline, WanImageToVideoPipeline, AutoencoderKLWan
    device = torch.device(f"cuda:{args.gpu}")
    torch.cuda.set_device(device)
    precision = wan_precision(args.wan_precision, torch.cuda.get_device_capability(device),
                              torch.cuda.is_bf16_supported(), torch.cuda.mem_get_info(device)[0])
    dtype = torch.bfloat16 if precision == "bf16" else torch.float16
    started = time.monotonic()
    torch.cuda.reset_peak_memory_stats(device)
    opts = {"local_files_only":True}
    tokenizer = AutoTokenizer.from_pretrained(str(snapshot),subfolder="tokenizer",**opts)
    encoder = UMT5EncoderModel.from_pretrained(str(snapshot),subfolder="text_encoder",
                   torch_dtype=torch.float32,low_cpu_mem_usage=True,use_safetensors=True,**opts).to("cpu").eval()
    def embed(prompt):
        tokens = tokenizer(prompt,padding="max_length",max_length=226,truncation=True,
                           return_attention_mask=True,return_tensors="pt")
        with torch.inference_mode():
            result = encoder(tokens.input_ids,attention_mask=tokens.attention_mask).last_hidden_state
            result = (result*tokens.attention_mask.unsqueeze(-1)).to(dtype=dtype)
        if not torch.isfinite(result).all():
            raise ValueError("Non-finite Wan text embeddings.")
        return result
    prompt,negative_prompt,steps = wan_settings(args.model,args.mode,args.wan_profile,args.prompt)
    positive,negative = embed(prompt),embed(negative_prompt)
    del encoder,tokenizer
    gc.collect()
    encode_seconds = time.monotonic()-started
    vae = AutoencoderKLWan.from_pretrained(str(snapshot),subfolder="vae",torch_dtype=torch.float32,use_safetensors=True,**opts)
    cls = WanPipeline if args.mode == "text-to-video" else WanImageToVideoPipeline
    # v2 failed in condition_embedder.time_proj with CPU input and CUDA weights.
    # No Accelerate offload hook here: load the denoiser and VAE on exactly one GPU.
    # The conservative preflight may refuse a 16 GiB T4; do not silently retry or pool VRAM.
    pipe = cls.from_pretrained(str(snapshot),text_encoder=None,vae=vae,
                               torch_dtype=dtype,use_safetensors=True,**opts).to(device)
    require_device(pipe._execution_device, device)
    if pipe.vae.dtype != torch.float32:
        raise RuntimeError("Wan VAE must remain FP32; no fallback.")
    positive,negative = positive.to(device),negative.to(device)
    require_device(positive.device,device)
    require_device(negative.device,device)
    if hasattr(pipe.vae,"enable_tiling"):
        pipe.vae.enable_tiling()
    projections = []
    for name in ("transformer","transformer_2"):
        transformer = getattr(pipe,name,None)
        if transformer is None:
            continue
        projection = transformer.condition_embedder.time_proj
        require_module_device(transformer,device)
        if transformer.dtype != dtype:
            raise RuntimeError("Wan transformer precision mismatch; no fallback.")
        require_module_device(projection,device)
        projections.append(projection)
    if not projections:
        raise RuntimeError("Wan time projection not found in pinned pipeline.")
    calls = [0]
    def check_projection(module, inputs):
        require_module_device(module,device)
        tensors = [x for x in inputs if torch.is_tensor(x)]
        if not tensors:
            raise RuntimeError("Wan time projection received no tensor input.")
        for tensor in tensors:
            require_device(tensor.device,device)
        calls[0] += 1
    hooks = [p.register_forward_pre_hook(check_projection) for p in projections]
    params = {}
    if args.source:
        with Image.open(args.source) as img:
            if img.width*img.height > 16_000_000:
                raise ValueError("Input image too large.")
            params["image"] = ImageOps.pad(img.convert("RGB"),(448,256),color="white")
    inference_start = time.monotonic()
    try:
        with torch.inference_mode():
            frames = pipe(prompt_embeds=positive,negative_prompt_embeds=negative,height=256,width=448,
                          num_frames=17,num_inference_steps=steps,guidance_scale=3.0,
                          generator=torch.Generator(device=device).manual_seed(args.seed),output_type="np",**params).frames[0]
        torch.cuda.synchronize(device)
    finally:
        for hook in hooks:
            hook.remove()
    if not calls[0]:
        raise RuntimeError("No Wan time projection execution observed.")
    rgb,motion = normalize_video(frames)
    peak = torch.cuda.max_memory_allocated(device)/2**20
    if peak <= 256:
        raise RuntimeError("GPU memory allocation not established.")
    save_mp4(rgb,output)
    with output.open("rb") as stream:
        digest = hashlib.file_digest(stream,"sha256").hexdigest()
    print(json.dumps({"model":WAN,"revision":CATALOG[WAN]["revision"],"mode":args.mode,
                      "artifact":str(output),"mime":"video/mp4","width":448,"height":256,"frames":17,"fps":16,
                      "sha256":digest,"bytes":output.stat().st_size,"seconds":time.monotonic()-inference_start,
                      "encode_seconds":encode_seconds,"peak_gpu_mib":peak,"gpu":str(device),
                      "time_projection_calls":calls[0],"mean_frame_difference":motion,"precision":precision,
                      "wan_profile":args.wan_profile,"denoising_steps":steps,"visual_quality_qualified":False,"local_only":True}))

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
    parser.add_argument("--wan-precision", choices=("fp16","bf16"), default="fp16")
    parser.add_argument("--wan-profile", choices=("baseline","product-wide","product-locked"), default="baseline")
    args = parser.parse_args()
    if args.wan_profile != "baseline":
        wan_settings(args.model,args.mode,args.wan_profile,args.prompt)
    if args.action == "describe":
        print(json.dumps({"model":args.model,"profile":CATALOG[args.model],"network":"none"}))
        return
    validate_request(args.model, args.mode, os.environ, args.prompt, args.source)
    if not args.snapshot or not args.sha256_manifest or not args.output:
        raise SystemExit("Snapshot, SHA-256 manifest, and output required.")
    output = output_path(args.output,args.model)
    snapshot = verify_snapshot(args.snapshot, json.loads(args.sha256_manifest.read_text()))
    # No model downloads, Hugging Face API calls or telemetry. The operator must also
    # disable outbound network at the process/container level before this lab is run.
    os.environ.update(HF_HUB_OFFLINE="1", TRANSFORMERS_OFFLINE="1", HF_HUB_DISABLE_TELEMETRY="1")
    import numpy as np
    import torch
    from PIL import Image
    if not torch.cuda.is_available() or not 0 <= args.gpu < torch.cuda.device_count():
        raise SystemExit("CUDA device unavailable. No CPU fallback.")
    if args.model != WAN and args.wan_precision != "fp16":
        raise SystemExit("Wan precision applies only to Wan.")
    minimum_gib = (24 if args.wan_precision == "bf16" else 14) if args.model == WAN else 10
    if torch.cuda.mem_get_info(args.gpu)[0] < minimum_gib * 2**30:
        raise SystemExit(f"Need at least {minimum_gib} GiB free VRAM (conservative lab threshold).")
    if not 0 <= args.seed < 2**63:
        raise SystemExit("Invalid seed.")
    if args.model == WAN:
        render_wan(args,snapshot,output)
        return
    from diffusers import Flux2KleinPipeline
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

"""Opt-in prompted SAM2.1 Hiera-Tiny object selection; binary alpha, not matting."""
import argparse
import hashlib
import json
import math
import os
from pathlib import Path
import sys

import numpy as np
from PIL import Image

# -I omits the trusted script directory. Import the sibling from the administrator's code directory only.
sys.path.insert(0, str(Path(__file__).resolve().parent))
from modnet import read_image, publish_png, MAX_PNG_BYTES, ModelUnavailable, ImageBudgetExceeded

ENCODER_ID = (109473919, "4fda6e68561e27808cedffa8689749a622bba5f11ba66f4ca4e3a8a9f6360db5")
DECODER_ID = (20655795, "0ae944e08e55814c19afa4d143ef07b1a3dbad2decd77c15ec3ab220b9f57247")


def prompt_tensors(prompt):
    """Coordinates normalized to the displayed, EXIF-oriented source, not its canvas transform."""
    def coordinate(v):
        return type(v) in (float, int) and math.isfinite(v) and 0 <= v <= 1

    if not isinstance(prompt, dict) or set(prompt) - {"box", "points"}:
        raise ValueError("Invalid selection")
    coords, labels = [], []
    if "box" in prompt:
        box = prompt["box"]
        if not isinstance(box, list) or len(box) != 4 or not all(map(coordinate, box)):
            raise ValueError("Invalid box")
        x0, y0, x1, y1 = box
        if not x0 < x1 or not y0 < y1:
            raise ValueError("Invalid box")
        coords.extend([[x0, y0], [x1, y1]])
        labels.extend([2, 3])
    points = prompt.get("points", [])
    if not isinstance(points, list) or len(points) > 8:
        raise ValueError("Invalid points")
    for p in points:
        if not isinstance(p, dict) or set(p) != {"x", "y", "positive"} or type(p["positive"]) is not bool or not coordinate(p["x"]) or not coordinate(p["y"]):
            raise ValueError("Invalid point")
        coords.append([p["x"], p["y"]])
        labels.append(1 if p["positive"] else 0)
    if 1 not in labels and 2 not in labels:
        raise ValueError("A positive point or a box is required")
    return np.array([coords], dtype=np.float32) * 1024, np.array([labels], dtype=np.int64)


def load_model(path, identity):
    size, expected = identity
    if not path.is_file() or path.stat().st_size != size:
        raise ModelUnavailable("Missing or invalid pinned model")
    with path.open("rb") as file:
        data = file.read(size + 1)
    if len(data) != size or hashlib.sha256(data).hexdigest() != expected:
        raise ModelUnavailable("SAM2 checksum mismatch")
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session = ort.InferenceSession(data, sess_options=options, providers=["CPUExecutionProvider"])
    if session.get_providers() != ["CPUExecutionProvider"]:
        raise RuntimeError("CPU model unavailable")
    return session


def select_object(img, prompt, encoder, decoder):
    coords, labels = prompt_tensors(prompt)
    x = np.asarray(img.convert("RGB").resize((1024, 1024), Image.Resampling.BILINEAR), dtype=np.float32) / 255
    x = (x - np.array([.485,.456,.406], dtype=np.float32)) / np.array([.229,.224,.225], dtype=np.float32)
    embeddings = encoder.run(["image_embed", "high_res_0", "high_res_1"], {encoder.get_inputs()[0].name: np.ascontiguousarray(x.transpose(2,0,1)[None])})
    inputs = dict(zip(["image_embed", "high_res_0", "high_res_1"], embeddings))
    inputs.update({"point_coords":coords,"point_labels":labels})
    masks, ious = decoder.run(["mask_logits", "iou"], inputs)
    if masks.shape != (1,4,256,256) or ious.shape != (1,4) or not np.isfinite(masks).all() or not np.isfinite(ious).all():
        raise ValueError("Invalid semantic mask")
    # Index 0 is the deterministic single-mask candidate (not the multimask alternatives).
    matte = np.asarray(Image.fromarray(masks[0,0]).resize(img.size, Image.Resampling.BILINEAR)) > 0
    if not matte.any() or matte.all():
        raise ValueError("Object selection did not isolate a foreground")
    result = np.array(img.convert("RGBA"))
    # Hard semantic selection; preserve existing partial alpha within it and all original RGB.
    result[:,:,3] = np.where(matte, result[:,:,3], 0)
    return Image.fromarray(result)


def run(source, output, encoder_path, decoder_path, prompt, *, enabled=False, max_png_bytes=MAX_PNG_BYTES):
    if not enabled:
        raise ValueError("Object selection is disabled")
    source, output, encoder_path, decoder_path = map(Path,(source,output,encoder_path,decoder_path))
    if output.exists() or output.is_symlink() or output.suffix.lower() != ".png" or source.resolve() == output.resolve():
        raise FileExistsError("Destination must be a new PNG")
    if not 1 <= max_png_bytes <= MAX_PNG_BYTES:
        raise ValueError("Invalid output budget")
    prompt_tensors(prompt)  # Reject invalid coordinates before allocating model memory.
    img=read_image(source)
    encoder=load_model(encoder_path,ENCODER_ID)
    decoder=load_model(decoder_path,DECODER_ID)
    selected=select_object(img,prompt,encoder,decoder)
    publish_png(selected,output,max_png_bytes)
    return selected.size


def main():
    parser=argparse.ArgumentParser(description="Offline prompted object selection (not automatic matting)")
    for name in ("source","output","encoder","decoder"):
        parser.add_argument("--"+name,type=Path,required=True)
    parser.add_argument("--prompt-json",required=True)
    parser.add_argument("--max-png-bytes",type=int,default=MAX_PNG_BYTES)
    args=parser.parse_args()
    try:
        if os.getenv("OLLOBU_OBJECT_RESOURCE_LIMITS")=="1":
            import resource
            resource.setrlimit(resource.RLIMIT_CPU,(30,30))
            resource.setrlimit(resource.RLIMIT_AS,(4*1024**3,4*1024**3))
            resource.setrlimit(resource.RLIMIT_FSIZE,(MAX_PNG_BYTES,MAX_PNG_BYTES))
            resource.setrlimit(resource.RLIMIT_NOFILE,(64,64))
        if len(args.prompt_json)>2048:
            raise ValueError("Invalid selection")
        run(args.source,args.output,args.encoder,args.decoder,json.loads(args.prompt_json),
            enabled=os.getenv("OLLOBU_LOCAL_OBJECT_CUTOUT")=="1",max_png_bytes=args.max_png_bytes)
    except Exception as exc:
        status=3 if isinstance(exc,ImageBudgetExceeded) else 4 if isinstance(exc,ModelUnavailable) else 1
        parser.exit(status,f"Object selection failed: {type(exc).__name__}\n")


if __name__=="__main__":
    main()

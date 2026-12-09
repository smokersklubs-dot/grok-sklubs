"""CS05: local, bounded U2NetP foreground alpha extraction.
No network, no automatic model download, no user-selected executable/model path.
Only an operator-provisioned, SHA-256 verified ONNX file. Output PNG on stdout.
"""
import base64
import hashlib
import io
import os
from pathlib import Path
import sys

MODEL_SHA256 = "309c8469258dda742793dce0ebea8e6dd393174f89934733ecc8b14c76f4ddd8"
MODEL_BYTES = 4574861
MAX_INPUT = 16_000_000
MAX_PIXELS = 2048 * 2048

def verified_model(path):
    if path.is_symlink() or not path.is_file() or path.stat().st_size != MODEL_BYTES:
        raise ValueError("LOCAL_VISION_MODEL_UNAVAILABLE")
    data = path.read_bytes()
    if len(data) != MODEL_BYTES or hashlib.sha256(data).hexdigest() != MODEL_SHA256:
        raise ValueError("LOCAL_VISION_MODEL_INTEGRITY")
    return data

def segment(image_bytes, model_path):
    import numpy as np
    import onnxruntime as ort
    from PIL import Image
    model = verified_model(model_path)
    Image.MAX_IMAGE_PIXELS = MAX_PIXELS
    with Image.open(io.BytesIO(image_bytes)) as source:
        if source.format != "PNG" or source.width * source.height > MAX_PIXELS or max(source.size) > 2048:
            raise ValueError("LOCAL_VISION_INPUT_LIMIT")
        source.load()
        original = source.convert("RGBA")
    rgb = np.asarray(original.convert("RGB").resize((320, 320), Image.Resampling.LANCZOS), dtype=np.float32)
    peak = float(rgb.max())
    rgb /= max(peak, 1.0)
    rgb = (rgb - np.asarray([.485,.456,.406], dtype=np.float32)) / np.asarray([.229,.224,.225], dtype=np.float32)
    tensor = np.ascontiguousarray(rgb.transpose(2,0,1)[None])
    opts = ort.SessionOptions()
    opts.intra_op_num_threads = 1
    opts.inter_op_num_threads = 1
    opts.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session = ort.InferenceSession(model, sess_options=opts, providers=["CPUExecutionProvider"])
    if len(session.get_inputs()) != 1 or session.get_providers() != ["CPUExecutionProvider"]:
        raise ValueError("LOCAL_VISION_MODEL_SCHEMA")
    outputs = session.run(None, {session.get_inputs()[0].name: tensor})
    alpha = np.asarray(outputs[0], dtype=np.float32)
    if alpha.shape != (1,1,320,320) or not np.isfinite(alpha).all():
        raise ValueError("LOCAL_VISION_OUTPUT_SCHEMA")
    mask = alpha[0,0]
    lo, hi = float(mask.min()), float(mask.max())
    if hi - lo < 1e-6:
        raise ValueError("LOCAL_VISION_EMPTY_SIGNAL")
    mask = np.clip((mask-lo)/(hi-lo),0,1)
    resized = Image.fromarray(np.rint(mask*255).astype(np.uint8)).resize(original.size, Image.Resampling.LANCZOS)
    prior = np.asarray(original.getchannel("A"),dtype=np.uint16)
    alpha = (prior*np.asarray(resized,dtype=np.uint16)+127)//255
    original.putalpha(Image.fromarray(alpha.astype(np.uint8)))
    out = io.BytesIO()
    original.save(out, format="PNG")
    return out.getvalue()

def main():
    encoded = sys.stdin.buffer.read(MAX_INPUT+1)
    if not encoded or len(encoded)>MAX_INPUT:
        raise ValueError("LOCAL_VISION_INPUT_LIMIT")
    raw = base64.b64decode(encoded, validate=True)
    # Trusted deployment setting only; never part of a tool input.
    model = Path(os.environ.get("SKLUBOT_VISION_U2NETP", "/opt/sklubot/vision-tools/u2netp.onnx"))
    sys.stdout.buffer.write(segment(raw,model))

if __name__ == "__main__":
    try:
        main()
    except Exception as exc:
        print(str(exc)[:180], file=sys.stderr)
        sys.exit(1)

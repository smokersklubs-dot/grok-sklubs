"""Ollobu opt-in offline portrait matting. The caller owns authorization."""
import argparse
import hashlib
import io
import os
from pathlib import Path
import tempfile
import warnings

import numpy as np
from PIL import Image, ImageOps

MODEL_SHA256 = "92e49898c3e05a6d7a944fc67a8cb87c4aad754ffb6ebd949528c7d1105fee3a"
MODEL_SIZE = 6632188
MAX_PIXELS = 16_000_000
MAX_INPUT_BYTES = 20_000_000
# Fits the existing six-million-character data URI limit, before document budget.
MAX_PNG_BYTES = 4_490_000


def load_model(path):
    if not path.is_file() or path.stat().st_size != MODEL_SIZE:
        raise ValueError("Missing or invalid pinned MODNet model")
    # Hash the exact bytes that ONNX Runtime will parse, not a mutable path.
    with path.open("rb") as file:
        data = file.read(MODEL_SIZE + 1)
    if len(data) != MODEL_SIZE or hashlib.sha256(data).hexdigest() != MODEL_SHA256:
        raise ValueError("MODNet checksum mismatch")
    import onnxruntime as ort
    options = ort.SessionOptions()
    options.intra_op_num_threads = 2
    options.inter_op_num_threads = 1
    options.execution_mode = ort.ExecutionMode.ORT_SEQUENTIAL
    session = ort.InferenceSession(data, sess_options=options,
                                   providers=["CPUExecutionProvider"])
    if session.get_providers() != ["CPUExecutionProvider"]:
        raise RuntimeError("CPU model unavailable")
    return session


def read_image(path):
    with path.open("rb") as file:
        data = file.read(MAX_INPUT_BYTES + 1)
    if len(data) > MAX_INPUT_BYTES:
        raise ValueError("Image file exceeds input budget")
    with warnings.catch_warnings():
        warnings.simplefilter("error", Image.DecompressionBombWarning)
        with Image.open(io.BytesIO(data), formats=["PNG", "JPEG", "WEBP"]) as img:
            if img.width * img.height > MAX_PIXELS or getattr(img, "n_frames", 1) != 1:
                raise ValueError("Image too large or animated")
            # Honor display orientation. Preserve displayed dimensions, not raw storage orientation.
            return ImageOps.exif_transpose(img).convert("RGBA")


def remove_background(img, session):
    width, height = img.size
    if width * height > MAX_PIXELS:
        raise ValueError("Image too large")
    orig = np.asarray(img.convert("RGBA"), dtype=np.uint8)
    scale = min(512 / min(width, height), 1024 / max(width, height))
    nw, nh = (max(32, int(size * scale) // 32 * 32) for size in (width, height))
    rgb = Image.fromarray(orig[:, :, :3]).resize((nw, nh), Image.Resampling.BILINEAR)
    tensor = (np.asarray(rgb, dtype=np.float32) / 255.0 - 0.5) / 0.5
    output = session.run(["output"], {"input": np.ascontiguousarray(tensor.transpose(2, 0, 1)[None])})[0]
    if output.shape != (1, 1, nh, nw) or not np.isfinite(output).all():
        raise ValueError("Invalid model matte")
    matte = np.asarray(Image.fromarray(np.clip(output[0, 0], 0, 1)).resize(
        (width, height), Image.Resampling.BILINEAR))
    result = orig.copy()
    result[:, :, 3] = np.rint(orig[:, :, 3].astype(np.float32) * np.clip(matte, 0, 1)).astype(np.uint8)
    return Image.fromarray(result)


def run(input_path, output_path, model_path, *, enabled=False, max_png_bytes=MAX_PNG_BYTES):
    if not enabled:
        raise ValueError("Portrait matting is disabled")
    input_path, output_path, model_path = map(Path, (input_path, output_path, model_path))
    if output_path.suffix.lower() != ".png" or not 1 <= max_png_bytes <= MAX_PNG_BYTES:
        raise ValueError("A PNG destination and valid output budget are required")
    if output_path.exists() or output_path.is_symlink() or input_path.resolve() == output_path.resolve():
        raise FileExistsError("Destination already exists")
    img = read_image(input_path)
    output = remove_background(img, load_model(model_path))
    buffer = io.BytesIO()
    output.save(buffer, format="PNG")
    if buffer.tell() > max_png_bytes:
        raise ValueError("Cutout exceeds output budget; original unchanged")
    # Exclusive publication: do not overwrite any file, even if created concurrently.
    tmp = None
    try:
        with tempfile.NamedTemporaryFile(dir=output_path.parent, prefix=".cutout-", delete=False) as file:
            tmp = Path(file.name)
            file.write(buffer.getbuffer())
            file.flush()
            os.fsync(file.fileno())
        os.link(tmp, output_path)
    finally:
        if tmp is not None:
            tmp.unlink(missing_ok=True)
    return output.size


def main():
    parser = argparse.ArgumentParser(description="Offline portrait cutout (not general objects)")
    parser.add_argument("--model", type=Path, required=True)
    parser.add_argument("--source", type=Path, required=True)
    parser.add_argument("--output", type=Path, required=True)
    parser.add_argument("--max-png-bytes", type=int, default=MAX_PNG_BYTES)
    args = parser.parse_args()
    try:
        run(args.source, args.output, args.model,
            enabled=os.getenv("OLLOBU_LOCAL_PORTRAIT_MATTING") == "1",
            max_png_bytes=args.max_png_bytes)
    except Exception as exc:
        # CLI failures never claim success or disclose input contents.
        parser.exit(1, f"Portrait cutout failed: {type(exc).__name__}\n")


if __name__ == "__main__":
    main()

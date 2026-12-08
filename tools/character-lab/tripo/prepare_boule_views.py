#!/usr/bin/env python3
"""Prepares the four Tripo multiview inputs for Boule 01 (front/left/back/right), 1024x1024 PNG, white background,
same scale and framing (feet on the same line, character centred). No network, no paid API.

  python3 tools/character-lab/tripo/prepare_boule_views.py <render-guides-dir> [contact-sheet.png]

- front.png : the ORIGINAL illustration (violet Boule, sheet 01-06-pastels), background removed, upscaled (Lanczos).
- left/back/right.png : DRAFTS from the PR #90 Three.js renderer (render-boule-views.mjs), colour-matched to the
  illustration (per-channel mean/std on fur pixels), contact shadow removed. They are silhouette guides, not
  illustrations: the owner must validate them (or supply drawn views) before any paid generation.
Requires Pillow and numpy.
"""
import hashlib
import json
import sys
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageFont

HERE = Path(__file__).resolve().parent
REPO = HERE.parents[2]
CHAR = HERE / "boule-01"
SIZE = 1024
HEIGHT = int(SIZE * 0.80)  # character height in the frame
FEET = int(SIZE * 0.90)    # baseline (bottom of the feet)
SOURCE = REPO / "web/public/companions/plush/01-06-pastels.png"
RECT = (130, 165, 366, 371)  # violet Boule 01 in the sheet (web/src/components/plush/catalog.mjs)


def fill_holes(mask):
    """Binary hole filling by flood-filling the background from the border."""
    h, w = mask.shape
    outside = np.zeros_like(mask)
    stack = [(y, x) for x in range(w) for y in (0, h - 1)] + [(y, x) for y in range(h) for x in (0, w - 1)]
    while stack:
        y, x = stack.pop()
        if 0 <= y < h and 0 <= x < w and not outside[y, x] and not mask[y, x]:
            outside[y, x] = True
            stack += [(y + 1, x), (y - 1, x), (y, x + 1), (y, x - 1)]
    return ~outside


def matte_illustration():
    im = Image.open(SOURCE).convert("RGB").crop(RECT)
    a = np.asarray(im).astype(np.float32) / 255
    mx, mn = a.max(2), a.min(2)
    sat = np.where(mx > 0, (mx - mn) / np.maximum(mx, 1e-6), 0)
    core = (sat > 0.22) | (mx < 0.22)  # violet fur, dark feet/eyes; the soft grey shadow has low saturation
    feet = np.arange(a.shape[0])[:, None] >= int(a.shape[0] * 0.85)
    core &= ~feet | (sat > 0.36)  # around the feet the violet-tinted contact shadow is less saturated than the fur
    core = fill_holes(core)             # eye whites and highlights inside the body
    alpha = Image.fromarray((core * 255).astype(np.uint8)).filter(ImageFilter.MinFilter(3)).filter(ImageFilter.MaxFilter(3)).filter(ImageFilter.GaussianBlur(0.7))
    rgba = im.convert("RGBA")
    rgba.putalpha(alpha)
    return rgba


def matte_render(path):
    im = Image.open(path).convert("RGBA")
    a = np.asarray(im).astype(np.float32)
    alpha = np.clip((a[..., 3] - 110) / 110, 0, 1)  # the contact shadow is semi-transparent (alpha < ~70)
    a[..., 3] = alpha * 255
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def fur_stats(rgba):
    a = np.asarray(rgba).astype(np.float32)
    rgb, al = a[..., :3], a[..., 3]
    mx, mn = rgb.max(2), rgb.min(2)
    sel = (al > 250) & (mx > 60) & ((mx - mn) > 25)  # opaque, saturated fur (not eyes, not highlights)
    px = rgb[sel]
    return px.mean(0), px.std(0) + 1e-3


def colour_match(rgba, ref_mean, ref_std, src_mean, src_std):
    a = np.asarray(rgba).astype(np.float32)
    rgb = a[..., :3]
    mx, mn = rgb.max(2), rgb.min(2)
    fur = ((mx - mn) > 18)[..., None]  # eyes (black/white) keep their values
    matched = np.clip((rgb - src_mean) / src_std * ref_std + ref_mean, 0, 255)
    a[..., :3] = np.where(fur, matched, rgb)
    return Image.fromarray(a.astype(np.uint8), "RGBA")


def frame(rgba, scale, stretch_x=1.0):
    box = rgba.getchannel("A").point(lambda v: 255 if v > 40 else 0).getbbox()
    crop = rgba.crop(box)
    w, h = max(1, round(crop.width * scale * stretch_x)), max(1, round(crop.height * scale))
    crop = crop.resize((w, h), Image.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), (255, 255, 255, 255))
    canvas.alpha_composite(crop, ((SIZE - w) // 2, FEET - h))
    return canvas.convert("RGB")


def write_reference(front):
    """refs/boule-01-front-clean-1024.png: the original front, plain white, square, centred on both axes (non-AI Lanczos)."""
    box = front.getchannel("A").point(lambda v: 255 if v > 40 else 0).getbbox()
    crop = front.crop(box)
    scale = int(SIZE * 0.86) / max(crop.size)
    crop = crop.resize((round(crop.width * scale), round(crop.height * scale)), Image.LANCZOS)
    canvas = Image.new("RGBA", (SIZE, SIZE), (255, 255, 255, 255))
    canvas.alpha_composite(crop, ((SIZE - crop.width) // 2, (SIZE - crop.height) // 2))
    p = CHAR / "refs" / "boule-01-front-clean-1024.png"
    canvas.convert("RGB").save(p, optimize=True)
    return p, scale


def main():
    guides = Path(sys.argv[1])
    sheet_path = Path(sys.argv[2]) if len(sys.argv) > 2 else None
    out = CHAR / "views"
    out.mkdir(parents=True, exist_ok=True)
    front = matte_illustration()
    ref_path, ref_scale = write_reference(front)
    fbox = front.getchannel("A").point(lambda v: 255 if v > 40 else 0).getbbox()
    renders = {v: matte_render(guides / f"render-{v}.png") for v in ("front", "left", "back", "right")}
    rbox = renders["front"].getchannel("A").point(lambda v: 255 if v > 40 else 0).getbbox()
    ref_mean, ref_std = fur_stats(front)
    src_mean, src_std = fur_stats(renders["front"])
    render_scale = HEIGHT / (rbox[3] - rbox[1])  # same scale for every render: relative sizes are kept
    # The procedural body is more ovoid than the drawing: widen every render by the same factor (= scaling the 3D body
    # in x and z), so the front render's width/height ratio matches the illustration's. Depth/width stays the 3D one.
    stretch = ((fbox[2] - fbox[0]) / (fbox[3] - fbox[1])) / ((rbox[2] - rbox[0]) / (rbox[3] - rbox[1]))
    files = {"front": frame(front, HEIGHT / (fbox[3] - fbox[1]))}
    for v in ("left", "back", "right"):
        soft = colour_match(renders[v], ref_mean, ref_std, src_mean, src_std).filter(ImageFilter.GaussianBlur(1.1))  # softer, closer to the drawn fur
        files[v] = frame(soft, render_scale, stretch)
    manifest = {"horizontalStretchOfRenders": round(stretch, 3), "size": SIZE, "background": "white", "characterHeightPx": HEIGHT, "feetBaselinePx": FEET, "views": {}}
    for v, im in files.items():
        p = out / f"{v}.png"
        im.save(p, optimize=True)
        manifest["views"][v] = {
            "file": f"views/{v}.png", "sha256": hashlib.sha256(p.read_bytes()).hexdigest(),
            "status": "original-illustration (background removed, upscaled ~3.9x)" if v == "front" else "DRAFT from the PR #90 procedural renderer, colour-matched — owner validation required",
        }
    manifest["reference"] = {"file": f"refs/{ref_path.name}", "upscale": round(ref_scale, 3), "resampler": "Pillow LANCZOS (no AI)", "sha256": hashlib.sha256(ref_path.read_bytes()).hexdigest()}
    manifest["convention"] = "left = camera 90° to the viewer's left (waving-arm side, face looking to image right); right = the opposite. Tripo's documentation does not define the convention."
    (out / "views.json").write_text(json.dumps(manifest, indent=2, ensure_ascii=False) + "\n")
    if sheet_path:
        contact(files, sheet_path)


def contact(files, path):
    pad, label_h, tile = 24, 70, 480
    sheet = Image.new("RGB", (pad + 4 * (tile + pad), label_h + tile + pad + 60), (236, 234, 240))
    d = ImageDraw.Draw(sheet)
    try:
        font = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans-Bold.ttf", 22)
        small = ImageFont.truetype("/usr/share/fonts/truetype/dejavu/DejaVuSans.ttf", 17)
    except OSError:
        font = small = ImageFont.load_default()
    names = {"front": "FACE — illustration originale", "left": "GAUCHE — BROUILLON 3D", "back": "DOS — BROUILLON 3D", "right": "DROITE — BROUILLON 3D"}
    for i, v in enumerate(("front", "left", "back", "right")):
        x = pad + i * (tile + pad)
        d.text((x, 22), names[v], fill=(30, 30, 40) if v == "front" else (170, 40, 60), font=font)
        sheet.paste(files[v].resize((tile, tile), Image.LANCZOS), (x, label_h))
        d.line([(x, label_h + int(FEET * tile / SIZE)), (x + tile, label_h + int(FEET * tile / SIZE))], fill=(120, 170, 230), width=1)
    d.text((pad, label_h + tile + 12), "Boule 01 — entrées Tripo multiview (1024 px, fond blanc, même échelle ; ligne bleue = appui des pieds).", fill=(60, 60, 70), font=small)
    d.text((pad, label_h + tile + 36), "Gauche/dos/droite = silhouettes du rendu procédural PR #90 (couleur ajustée, élargies), à valider ou remplacer par des dessins avant toute génération payante.", fill=(60, 60, 70), font=small)
    path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(path, optimize=True)


if __name__ == "__main__":
    main()

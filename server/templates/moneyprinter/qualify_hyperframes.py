"""Run the actual shipped overlay function using the pinned local HyperFrames CLI."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
from render import add_hyperframes_overlay

WIDTH, HEIGHT, FPS = 1080, 1920, 30


def probe(path):
    return json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_streams", "-show_format", "-of", "json", str(path)]))


def sample(path, seconds, x, y, alpha=False):
    filt = ("alphaextract," if alpha else "") + f"crop=12:12:{x}:{y},scale=1:1"
    return list(subprocess.check_output(["ffmpeg", "-v", "error", "-threads", "1", "-ss", str(seconds), "-i", str(path),
        "-frames:v", "1", "-vf", filt, "-pix_fmt", "gray" if alpha else "rgb24", "-f", "rawvideo", "pipe:1"]))


def distance(a, b):
    return sum(abs(x-y) for x,y in zip(a,b))


def main():
    html, cli, browser, evidence = sys.argv[1:]
    evidence = Path(evidence).resolve()
    evidence.mkdir(parents=True, exist_ok=True)
    if not os.access(cli, os.X_OK) or not os.access(browser, os.X_OK):
        raise RuntimeError("The pinned CLI and Chromium must actually be installed")
    with tempfile.TemporaryDirectory(prefix="cs03-overlay-") as work:
        root = Path(work)
        source = root / "source.mp4"
        subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", f"color=c=blue:s={WIDTH}x{HEIGHT}:r={FPS}:d=3",
                        "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=3",
                        "-c:v", "libx264", "-threads", "2", "-preset", "ultrafast", "-pix_fmt", "yuv420p",
                        "-c:a", "aac", "-shortest", str(source)], check=True)
        digest = hashlib.sha256(source.read_bytes()).hexdigest()
        result = add_hyperframes_overlay(source, Path(html).read_text(encoding="utf-8"), {"start": .5, "end": 2.5}, FPS, root, cli=cli, browser=browser)
        overlay = root / "timeline.mov"
        info = probe(result)
        streams = info["streams"]
        video = next(s for s in streams if s["codec_type"] == "video")
        assert (video["width"], video["height"], video["avg_frame_rate"], video["codec_name"]) == (WIDTH, HEIGHT, "30/1", "h264")
        assert any(s.get("codec_name") == "aac" for s in streams)
        assert abs(float(info["format"]["duration"]) - 3) < .15
        ov = next(s for s in probe(overlay)["streams"] if s["codec_type"] == "video")
        assert (ov["width"], ov["height"]) == (WIDTH, HEIGHT)
        # Compare actual pixels, including an opaque region of the card and the untouched background.
        x, y = 90, 150
        base = sample(source, 1.4, x, y)
        before, during, after = [sample(result, t, x, y) for t in (.2, 1.4, 2.8)]
        outside = sample(result, 1.4, 30, HEIGHT-40)
        base_outside = sample(source, 1.4, 30, HEIGHT-40)
        inside_alpha = sample(overlay, .9, x, y, True)[0]
        outside_alpha = sample(overlay, .9, 30, HEIGHT-40, True)[0]
        assert distance(base, before) < 20 and distance(base, after) < 20, "Overlay must be inactive outside its range"
        assert distance(base, during) > 60, "Overlay must change the card pixels"
        assert distance(outside, base_outside) < 20, "Transparent area must retain the source"
        assert inside_alpha > 100 and outside_alpha < 20, "MOV must contain real alpha"
        assert hashlib.sha256(source.read_bytes()).hexdigest() == digest
        subprocess.run(["ffmpeg", "-v", "error", "-xerror", "-i", str(result), "-f", "null", "-"], check=True)
        for label, t in [("before", .2), ("during", 1.4), ("after", 2.8)]:
            subprocess.run(["ffmpeg", "-v", "error", "-ss", str(t), "-i", str(result), "-frames:v", "1", "-threads", "1", str(evidence / (label + ".png"))], check=True)
        (evidence / "metrics.json").write_text(json.dumps({"width": WIDTH, "height": HEIGHT, "fps": FPS,
            "duration": float(info["format"]["duration"]), "before": before, "during": during, "after": after,
            "source": base, "insideAlpha": inside_alpha, "outsideAlpha": outside_alpha,
            "sourceUnchanged": True, "fullDecodePassed": True}, indent=2))
        (evidence / "overlay-qualified.mp4").write_bytes(result.read_bytes())
        print("PASS real HyperFrames CLI alpha, active interval, dimensions, AAC, immutable source and full decode")


if __name__ == "__main__":
    main()

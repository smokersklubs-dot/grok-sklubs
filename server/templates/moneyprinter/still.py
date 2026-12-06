"""Draw one frame of a Sklubot timeline (a still) with the same canvas code as the preview and the MP4 export."""
import base64
from contextlib import ExitStack, closing
import json
from pathlib import Path
import sys
import tempfile


def still(job, temp):
    sys.path.insert(0, str(temp))
    from frames import StudioCanvas
    from render import asset_files
    story = job["story"]
    visuals = {s["media"]: s["media"] for s in story["scenes"] if s["media"]}
    visuals.update({"clip:" + c["id"]: c["path"] for c in story.get("clips", []) if c["kind"] == "visual"})
    with ExitStack() as stack:
        inputs = asset_files(job["bot"], set(visuals.values()), temp, stack)
        canvas = stack.enter_context(closing(StudioCanvas(temp / "chromium", job["javascript"], story, job["width"], job["height"],
                                                          {k: inputs[p] for k, p in visuals.items()})))
        sys.stdout.buffer.write(canvas.frame(float(job["time"])))


if __name__ == "__main__":
    data = json.load(sys.stdin)
    with tempfile.TemporaryDirectory(prefix="sklubot-still-") as directory:
        temp = Path(directory)
        for filename in ("frames.py", "render.py"):
            (temp / filename).write_text(data.pop(filename), encoding="utf-8")
        still(data, temp)

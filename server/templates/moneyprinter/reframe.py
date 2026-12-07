"""Find where the main subject is in a passage of a verified bot video (F4, follow the subject when reframing).

No face-detection model ships with the bot desktop that is both permissive and usable commercially for code AND weights,
so this is a model-free estimate built only on FFmpeg and NumPy (BSD): skin-tone areas (YCbCr range), weighted
towards the upper part of the picture and towards areas that move (a speaking face moves), followed from frame to
frame so the same person is kept. When no skin area is seen, the moving area is used (people in motion); when nothing
moves either, the frame reports nobody (x = -1) and the studio keeps the shot's fixed focus point.
Output: {"aspect": width / height of the rush, "fps": analysis frames per second, "seen": [[t, x, y], ...]} with t in
seconds of the rush and x, y from 0 to 1.
"""

import json
import math
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

os.environ["OPENBLAS_NUM_THREADS"] = "1"
os.environ["OMP_NUM_THREADS"] = "1"

import numpy as np

FPS = 6
WIDTH = 160


def open_media(bot, folder, filename):
    if (not re.fullmatch(r"[a-zA-Z0-9_-]+", bot) or folder != "uploads"
            or not re.fullmatch(r"[^/\\\x00-\x1f]{1,180}\.(?i:mp4|mov|webm)", filename)):
        raise ValueError("Invalid media")
    shared = Path("/root/libraries") / bot
    root = shared if shared.is_dir() else Path("/root/files")
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    root_fd = os.open(root, flags)
    try:
        folder_fd = os.open(folder, flags, dir_fd=root_fd)
        try:
            media_fd = os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder_fd)
        finally:
            os.close(folder_fd)
    finally:
        os.close(root_fd)
    if not stat.S_ISREG(os.fstat(media_fd).st_mode):
        os.close(media_fd)
        raise ValueError("Invalid media")
    return media_fd


def decode(path_or_fd, start, length):
    """Small RGB frames of the passage, FPS per second, WIDTH pixels wide (FFmpeg turns the picture upright)."""
    source = f"/proc/self/fd/{path_or_fd}" if isinstance(path_or_fd, int) else path_or_fd
    pass_fds = (path_or_fd,) if isinstance(path_or_fd, int) else ()
    probe = subprocess.check_output(
        ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-protocol_whitelist", "file",
         "-format_whitelist", "mov,matroska,webm", "-ss", str(start), "-i", source, "-map", "0:v:0", "-an",
         "-frames:v", "1", "-vf", f"scale={WIDTH}:-2", "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"],
        pass_fds=pass_fds, timeout=35)
    height = len(probe) // WIDTH
    if height < 8:
        raise ValueError("No picture")
    raw = subprocess.check_output(
        ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-protocol_whitelist", "file",
         "-format_whitelist", "mov,matroska,webm", "-ss", str(start), "-i", source, "-map", "0:v:0", "-an",
         "-t", str(length), "-vf", f"fps={FPS},scale={WIDTH}:{height}", "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"],
        pass_fds=pass_fds, timeout=100)
    frames = np.frombuffer(raw, dtype=np.uint8)
    count = len(frames) // (WIDTH * height * 3)
    return frames[:count * WIDTH * height * 3].reshape(count, height, WIDTH, 3).astype(np.float32), height


def smooth(values, size):
    kernel = np.ones(size, dtype=np.float32) / size
    return np.convolve(values, kernel, mode="same")


def subjects(frames, height):
    """[x, y] of the main subject per frame (or None)."""
    band = max(3, int(WIDTH * 0.08)) | 1
    rows = np.where(np.arange(height) < height * 0.75, 1.0, 0.4).astype(np.float32)[:, None]
    out, previous, before = [], None, None
    for frame in frames:
        r, g, b = frame[..., 0], frame[..., 1], frame[..., 2]
        y = 0.299 * r + 0.587 * g + 0.114 * b
        cb = 128 - 0.168736 * r - 0.331264 * g + 0.5 * b
        cr = 128 + 0.5 * r - 0.418688 * g - 0.081312 * b
        skin = ((cb >= 77) & (cb <= 127) & (cr >= 133) & (cr <= 173) & (y > 40)).astype(np.float32)
        moving = (np.abs(y - before) > 14).astype(np.float32) if before is not None else np.zeros_like(y)
        before = y
        column = smooth((skin * rows).sum(0) * (1 + 1.5 * (skin * moving).sum(0) / np.maximum(1, skin.sum(0))), band)
        best = float(column.max())
        if best >= 0.02 * height:
            peaks = [i for i in range(WIDTH) if column[i] >= 0.35 * best
                     and column[i] >= column[max(0, i - 1)] and column[i] >= column[min(WIDTH - 1, i + 1)]]
            pick = int(np.argmax(column))
            if previous is not None:
                near = [i for i in peaks if abs(i - previous[0] * WIDTH) <= 0.12 * WIDTH and column[i] >= 0.5 * best]
                if near:
                    pick = min(near, key=lambda i: abs(i - previous[0] * WIDTH))
            lo, hi = max(0, pick - band), min(WIDTH, pick + band + 1)
            profile = skin[:, lo:hi].sum(1)
            filled = np.nonzero(profile >= 0.3 * profile.max())[0]
            top = int(filled[0])
            depth = min(int(filled[-1]) - top + 1, int((hi - lo) * 1.3))
            spot = [(pick + 0.5) / WIDTH, (top + depth / 2) / height]
        elif moving.mean() > 0.01:
            xs, ys = moving.sum(0), moving.sum(1)
            spot = [float((xs * (np.arange(WIDTH) + 0.5)).sum() / xs.sum()) / WIDTH,
                    0.8 * float((ys * (np.arange(height) + 0.5)).sum() / ys.sum()) / height]
        else:
            spot = None
        out.append(spot)
        if spot is not None:
            previous = spot
    return out


def analyze(request):
    start, length = float(request["start"]), float(request["length"])
    if not math.isfinite(start) or not math.isfinite(length) or not 0 <= start < 86400 or not 0.5 <= length <= 60:
        raise ValueError("Invalid interval")
    fd = open_media(request["bot"], request["folder"], request["filename"])
    try:
        frames, height = decode(fd, start, length)
    finally:
        os.close(fd)
    return report(frames, height, start)


def report(frames, height, start):
    seen = []
    for i, spot in enumerate(subjects(frames, height)):
        t = round(start + i / FPS, 3)
        seen.append([t, -1, -1] if spot is None else [t, round(min(1, max(0, spot[0])), 3), round(min(1, max(0, spot[1])), 3)])
    return {"aspect": round(WIDTH / height, 4), "fps": FPS, "seen": seen}


if __name__ == "__main__":
    print(json.dumps(analyze(json.load(sys.stdin)), allow_nan=False))

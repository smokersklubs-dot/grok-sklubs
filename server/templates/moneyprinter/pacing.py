"""Measure the PACING of a reference video in the bot's library (F12, start from a reference video).

Only rhythm is measured, never content: where the picture cuts, how often the text on screen changes, the music's
tempo, the share of cuts on a beat, and the share of the sound that is probably a voice. Built on FFmpeg, NumPy
(BSD) and librosa (ISC) only, no model:
- cuts: a large change of the brightness histogram between two frames, or a large pixel change well above the
  passage's usual motion; at least 0.3 s between two cuts;
- text changes: text on screen is made of short, sharp, high-contrast strokes; the map of those strokes is compared
  from one frame to the next, and a big change of a map that holds text counts as a new text (an estimate);
- tempo and beats: librosa's beat tracker; voice: frames whose energy, spectral centroid (300-3500 Hz) and flatness
  look like speech (an estimate, no speech recognition).
Output: {"duration", "cuts": [t], "textChanges": [t], "bpm", "onBeat", "voiceShare"} in seconds of the passage.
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
os.environ["NUMBA_NUM_THREADS"] = "1"
os.environ["NUMBA_CACHE_DIR"] = "/tmp/sklubot-librosa-cache"

import numpy as np

FPS = 10
WIDTH = 96
RATE = 22050
MIN_GAP = 0.3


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


def ffmpeg(source, pass_fds, args, timeout):
    return subprocess.check_output(
        ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-protocol_whitelist", "file",
         "-format_whitelist", "mov,matroska,webm", "-i", source] + args,
        pass_fds=pass_fds, timeout=timeout)


def frames_of(source, pass_fds, length):
    probe = ffmpeg(source, pass_fds, ["-map", "0:v:0", "-an", "-frames:v", "1", "-vf", f"scale={WIDTH}:-2",
                                      "-f", "rawvideo", "-pix_fmt", "gray", "pipe:1"], 35)
    height = len(probe) // WIDTH
    if height < 8:
        raise ValueError("No picture")
    raw = ffmpeg(source, pass_fds, ["-map", "0:v:0", "-an", "-t", str(length), "-vf", f"fps={FPS},scale={WIDTH}:{height}",
                                    "-f", "rawvideo", "-pix_fmt", "rgb24", "pipe:1"], 150)
    frames = np.frombuffer(raw, dtype=np.uint8)
    count = len(frames) // (WIDTH * height * 3)
    return frames[:count * WIDTH * height * 3].reshape(count, height, WIDTH, 3).astype(np.float32)


def sound_of(source, pass_fds, length):
    try:
        raw = ffmpeg(source, pass_fds, ["-map", "0:a:0", "-vn", "-t", str(length), "-ac", "1", "-ar", str(RATE),
                                        "-f", "s16le", "pipe:1"], 60)
    except subprocess.CalledProcessError:
        return None
    pcm = np.frombuffer(raw, dtype=np.int16).astype(np.float32) / 32768
    return pcm if len(pcm) >= RATE * 2 else None


def spaced(times):
    out = []
    for t in times:
        if not out or t - out[-1] >= MIN_GAP:
            out.append(t)
    return out


def cuts_of(frames):
    if len(frames) < 2:
        return []
    # One 8-bin histogram per colour channel: two shots of the same brightness but other colours still differ.
    hist = np.stack([np.concatenate([np.histogram(f[..., c], bins=8, range=(0, 256))[0] for c in range(3)]) for f in frames]).astype(np.float32)
    hist /= np.maximum(1, hist.sum(1, keepdims=True) / 3)
    h = 0.5 * np.abs(np.diff(hist, axis=0)).sum(1) / 3
    d = np.abs(np.diff(frames, axis=0)).mean((1, 2, 3)) / 255
    usual = float(np.median(d)) if len(d) else 0
    found = [(i + 1) / FPS for i in range(len(d)) if h[i] > 0.35 or (d[i] > 0.1 and d[i] > 4 * usual + 0.02)]
    return spaced(found)


def strokes(frame):
    """Map of short, sharp, high-contrast strokes (text-like), on a coarse grid of 4 x 4 pixels."""
    y = frame @ np.array([0.299, 0.587, 0.114], dtype=np.float32)
    sharp = np.zeros(y.shape, dtype=bool)
    sharp[:, 1:] |= np.abs(np.diff(y, axis=1)) > 70
    sharp[1:, :] |= np.abs(np.diff(y, axis=0)) > 70
    rows, cols = sharp.shape[0] // 4, sharp.shape[1] // 4
    grid = sharp[:rows * 4, :cols * 4].reshape(rows, 4, cols, 4).mean((1, 3))
    return grid > 0.12


def text_changes_of(frames):
    out, before = [], None
    for i, frame in enumerate(frames):
        now = strokes(frame)
        if before is not None:
            union = np.logical_or(now, before).sum()
            if union >= 6 and np.logical_xor(now, before).sum() / union > 0.6 and max(now.mean(), before.mean()) > 0.02:
                out.append(i / FPS)
        before = now
    return spaced(out)


def sound_report(pcm, cuts):
    import librosa
    tempo, beats = librosa.beat.beat_track(y=pcm, sr=RATE, hop_length=512, units="time")
    bpm = float(np.atleast_1d(tempo)[0]) if len(beats) >= 4 else None
    on_beat = None
    if bpm and cuts:
        on_beat = sum(1 for c in cuts if np.min(np.abs(beats - c)) <= 0.1) / len(cuts)
    rms = librosa.feature.rms(y=pcm, hop_length=512)[0]
    centroid = librosa.feature.spectral_centroid(y=pcm, sr=RATE, hop_length=512)[0]
    flat = librosa.feature.spectral_flatness(y=pcm, hop_length=512)[0]
    n = min(len(rms), len(centroid), len(flat))
    loud = rms[:n] > max(0.01, 0.5 * float(np.median(rms[:n])))
    voice = loud & (centroid[:n] > 300) & (centroid[:n] < 3500) & (flat[:n] < 0.3)
    return (round(bpm, 1) if bpm and 30 <= bpm <= 300 else None,
            round(on_beat, 3) if on_beat is not None else None,
            round(float(voice.mean()), 3) if n else None)


def analyze(request):
    length = float(request["length"])
    if not math.isfinite(length) or not 2 <= length <= 600:
        raise ValueError("Invalid length")
    fd = open_media(request["bot"], "uploads", request["filename"])
    try:
        source = f"/proc/self/fd/{fd}"
        frames = frames_of(source, (fd,), length)
        pcm = sound_of(source, (fd,), length)
    finally:
        os.close(fd)
    return report(frames, pcm)


def report(frames, pcm):
    duration = round(len(frames) / FPS, 2)
    if duration < 2:
        raise ValueError("Too short")
    cuts = [round(t, 2) for t in cuts_of(frames) if 0.2 <= t <= duration - 0.2]
    texts = [round(t, 2) for t in text_changes_of(frames)]
    bpm = on_beat = voice = None
    if pcm is not None:
        try:
            bpm, on_beat, voice = sound_report(pcm, cuts)
        except Exception:  # no usable sound: the picture rhythm is still reported
            pass
    return {"duration": duration, "cuts": cuts, "textChanges": texts, "bpm": bpm, "onBeat": on_beat, "voiceShare": voice}


if __name__ == "__main__":
    print(json.dumps(analyze(json.loads(sys.stdin.read()))))

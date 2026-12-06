"""Find source-time beat and onset markers in a verified bot media file."""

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

import librosa
import numpy as np


RATE = 22050
HOP = 256


def decode(bot, folder, filename, start, duration):
    if (not re.fullmatch(r"[a-zA-Z0-9_-]+", bot)
            or folder not in {"uploads", "audio"}
            or not re.fullmatch(r"[^/\\\x00-\x1f]{1,180}\.(?i:wav|mp3|m4a|aac|ogg|flac|opus|mp4|mov|webm)", filename)
            or not math.isfinite(start) or not math.isfinite(duration)
            or not 0 <= start < 86400 or not 3 <= duration <= 60 or start + duration > 86400):
        raise ValueError("Invalid media or interval")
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
    try:
        if not stat.S_ISREG(os.fstat(media_fd).st_mode):
            raise ValueError("Invalid media")
        return subprocess.check_output(
            ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1",
             "-protocol_whitelist", "file",
             "-format_whitelist", "wav,mp3,mov,aac,ogg,flac,matroska,webm",
             "-ss", str(start), "-i", f"/proc/self/fd/{media_fd}", "-map", "0:a:0",
             "-vn", "-t", str(duration), "-ac", "1", "-ar", str(RATE), "-f", "s16le", "pipe:1"],
            pass_fds=(media_fd,), timeout=35)
    finally:
        os.close(media_fd)


def analyze(request):
    start = float(request["start"])
    pcm = decode(request["bot"], request["folder"], request["filename"], start, float(request["length"]))
    audio = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
    seconds = len(audio) / RATE
    if seconds < 3:
        raise ValueError("Audio shorter than three seconds")
    result = {"sourceStart": start, "analyzedSeconds": round(seconds, 3), "bpm": None, "beats": [], "onsets": []}
    if np.max(np.abs(audio)) < 0.001:
        return result
    envelope = librosa.onset.onset_strength(y=audio, sr=RATE, hop_length=HOP)
    tempo, beats = librosa.beat.beat_track(onset_envelope=envelope, sr=RATE, hop_length=HOP)
    onsets = librosa.onset.onset_detect(onset_envelope=envelope, sr=RATE, hop_length=HOP)

    def markers(frames):
        relative = librosa.frames_to_time(frames, sr=RATE, hop_length=HOP)
        return [round(start + float(t), 3) for t in relative if 0 <= t < seconds][:240]

    bpm = float(np.asarray(tempo).reshape(-1)[0])
    result.update(bpm=round(bpm, 1) if math.isfinite(bpm) and bpm > 0 else None,
                  beats=markers(beats), onsets=markers(onsets))
    return result


if __name__ == "__main__":
    print(json.dumps(analyze(json.load(sys.stdin)), allow_nan=False))
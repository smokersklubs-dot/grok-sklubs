"""Probe and decode a verified bot upload without enabling remote demuxing."""

import json
import math
import os
from pathlib import Path
import re
import stat
import subprocess
import sys


def visual_marks(source, limited, start, duration):
    width, height, fps = 96, 54, 4
    frame_size = width * height
    filters = (f"fps={fps},scale={width}:{height}:force_original_aspect_ratio=decrease,"
               f"pad={width}:{height}:(ow-iw)/2:(oh-ih)/2,format=gray")
    frames = subprocess.check_output(
        ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", "-filter_threads", "1",
         *limited, "-ss", str(start), "-i", f"/proc/self/fd/{source}", "-map", "0:v:0",
         "-an", "-t", str(duration), "-vf", filters, "-f", "rawvideo", "pipe:1"],
        pass_fds=(source,), timeout=35)
    scores = []
    for frame in range(1, len(frames) // frame_size):
        time = frame / fps
        if time >= duration:
            break
        offset = frame * frame_size
        before = frames[offset-frame_size:offset]
        after = frames[offset:offset+frame_size]
        score = sum(abs(a - b) for a, b in zip(before, after)) / frame_size
        if score >= 7:
            scores.append((score, time))
    selected = []
    for _, time in sorted(scores, reverse=True):
        if all(abs(time - prior) >= .75 for prior in selected):
            selected.append(time)
            if len(selected) == 4:
                break
    return sorted(selected)


def main(job):
    bot, filename = job["bot"], job["filename"]
    if not re.fullmatch(r"[\w-]+", bot) or not re.fullmatch(r"[^/\\\x00-\x1f]{1,180}\.(?i:mp4|mov|webm)", filename):
        raise ValueError("Invalid media")
    shared = Path("/root/libraries") / bot
    root = shared if shared.is_dir() else Path("/root/files")
    root_fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    try:
        uploads = os.open("uploads", os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=root_fd)
        try:
            source = os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=uploads)
        finally:
            os.close(uploads)
    finally:
        os.close(root_fd)
    try:
        if not stat.S_ISREG(os.fstat(source).st_mode):
            raise ValueError("Invalid upload")
        input_path = f"/proc/self/fd/{source}"
        limited = ["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,webm"]
        meta = json.loads(subprocess.check_output(
            ["ffprobe", "-v", "error", *limited, "-show_entries",
             "format=duration:stream=codec_type,codec_name,width,height:stream_side_data=rotation",
             "-of", "json", input_path], pass_fds=(source,), timeout=15))
        picture = next((stream for stream in meta["streams"] if stream["codec_type"] == "video"), None)
        if picture is None:
            sys.exit("RUSH_NO_VIDEO")
        if picture.get("codec_name") not in {"h264", "vp8", "vp9", "av1"}:
            sys.exit("RUSH_CODEC")
        width, height = picture["width"], picture["height"]
        rotate = next((item["rotation"] for item in picture.get("side_data_list", []) if "rotation" in item), 0)
        if abs(rotate % 180) == 90:
            width, height = height, width
        start = float(job["start"])
        duration = min(float(job["length"]), float(meta["format"]["duration"]) - start)
        if not math.isfinite(duration) or duration < .5:
            sys.exit("RUSH_TIMING")
        duration = math.floor(duration * 1000) / 1000
        has_audio = any(stream["codec_type"] == "audio" for stream in meta["streams"])
        pcm = b""
        if has_audio:
            pcm = subprocess.check_output(
                ["ffmpeg", "-nostdin", "-v", "error", "-threads", "1", *limited, "-ss", str(start),
                 "-i", input_path, "-map", "0:a:0", "-vn", "-t", str(duration), "-ac", "1", "-ar",
                 "16000", "-f", "s16le", "pipe:1"], pass_fds=(source,), timeout=120)
        marks = visual_marks(source, limited, start, duration) if job.get("visual_analysis") and not pcm else []
        info = {"width": width, "height": height, "seconds": duration, "hasAudio": has_audio, "visualMarks": marks}
        sys.stdout.buffer.write(json.dumps(info).encode() + b"\n" + pcm)
    finally:
        os.close(source)


if __name__ == "__main__":
    main(json.load(sys.stdin))

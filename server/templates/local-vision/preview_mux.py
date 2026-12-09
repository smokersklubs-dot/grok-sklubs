"""Encode and validate the existing qualification preview (no model inference)."""
import json
import math
import subprocess
from fractions import Fraction
from pathlib import Path
from video_timing import check_cfr, frame_times


def probe(path):
    return json.loads(subprocess.run([
        "ffprobe", "-v", "error", "-protocol_whitelist", "file,pipe",
        "-show_streams", "-show_format", "-of", "json", str(path),
    ], check=True, stdout=subprocess.PIPE, timeout=10).stdout)


def timing(stream, tolerance, expected=2):
    try:
        start, duration = float(stream["start_time"]), float(stream["duration"])
    except (ValueError, KeyError, TypeError):
        return False
    return math.isfinite(start) and math.isfinite(duration) and abs(start) <= tolerance and abs(duration - expected) <= tolerance


def encode_preview(source, root, output, geometry, *, rate=Fraction(4), count=8, preserve_cfr=False):
    source, root, output = map(Path, (source, root, output))
    rate = Fraction(rate)
    if not 1 <= rate <= 60 or type(count) is not int or not 2 <= count <= 120 or count / rate > Fraction(21, 10):
        raise ValueError("PREVIEW_TIMING_LIMIT")
    duration = float(count / rate)
    seconds = f"{duration:.9f}"
    has_audio = any(s.get("codec_type") == "audio" for s in probe(source)["streams"])
    audio = ["-map", "1:a:0", "-c:a", "aac", "-af", f"aresample=async=1:first_pts=0,apad,atrim=duration={seconds}"] if has_audio else ["-an"]
    subprocess.run([
        "ffmpeg", "-nostdin", "-v", "error", "-y", "-protocol_whitelist", "file,pipe",
        "-framerate", str(rate), "-start_number", "0", "-i", str(root / "frame-%06d.png"),
        "-protocol_whitelist", "file,pipe", "-i", str(source.resolve()),
        "-map", "0:v:0", *audio, "-t", seconds, "-c:v", "libx264", "-pix_fmt", "yuv420p",
        "-threads", "1", "-movflags", "+faststart", "-fs", "16000000", str(output),
    ], check=True, timeout=60)
    streams = probe(output)["streams"]
    video = [s for s in streams if s.get("codec_type") == "video"]
    audio_streams = [s for s in streams if s.get("codec_type") == "audio"]
    if len(video) != 1 or int(video[0].get("nb_frames", 0)) != count or not timing(video[0], .05, duration) or (video[0].get("width"), video[0].get("height")) != tuple(geometry):
        raise ValueError("PREVIEW_TIMING_OR_GEOMETRY")
    if preserve_cfr:
        if Fraction(video[0]["avg_frame_rate"]) != rate:
            raise ValueError("PREVIEW_FRAME_RATE")
        check_cfr(frame_times(output), rate, count)
    if len(audio_streams) != int(has_audio) or (has_audio and not timing(audio_streams[0], .08, duration)):
        raise ValueError("PREVIEW_AUDIO_TIMING")
    if not 0 < output.stat().st_size < 16_000_000:
        raise ValueError("PREVIEW_SIZE")
    subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-xerror", "-protocol_whitelist", "file,pipe", "-i", str(output), "-map", "0:v:0", "-map", "0:a:0?", "-f", "null", "-"], check=True, timeout=30)
    return {"audio_present": has_audio, "audio_duration_seconds": float(audio_streams[0]["duration"]) if has_audio else None,
            "audio_start_seconds": float(audio_streams[0]["start_time"]) if has_audio else None, "decoded": True}

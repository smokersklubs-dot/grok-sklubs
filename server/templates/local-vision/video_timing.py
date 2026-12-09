"""Bounded CFR qualification: check decoded source timestamps, never guess VFR timing."""
import json
import subprocess
from fractions import Fraction

MAX_FRAMES = 120


def frame_times(path):
    report = json.loads(subprocess.run([
        'ffprobe', '-v', 'error', '-protocol_whitelist', 'file,pipe',
        '-select_streams', 'v:0', '-show_frames',
        '-show_entries', 'frame=best_effort_timestamp_time', '-of', 'json', str(path),
    ], check=True, stdout=subprocess.PIPE, timeout=20).stdout)
    return [Fraction(f['best_effort_timestamp_time']) for f in report['frames']]


def source_cfr(path, stream):
    try:
        rate = Fraction(stream['avg_frame_rate'])
        duration = Fraction(stream['duration'])
        start = Fraction(stream['start_time'])
    except (KeyError, ValueError, ZeroDivisionError, TypeError) as exc:
        raise ValueError('CFR_METADATA') from exc
    if not 1 <= rate <= 60 or not 0 < duration <= 2.1 or abs(start) > Fraction(1, 1000000):
        raise ValueError('CFR_LIMIT')
    times = frame_times(path)
    if not 2 <= len(times) <= MAX_FRAMES:
        raise ValueError('CFR_COUNT')
    check_cfr(times, rate, len(times))
    if abs(duration - len(times) / rate) > Fraction(1, 1000):
        raise ValueError('CFR_DURATION')
    return rate, len(times)


def check_cfr(times, rate, count):
    if len(times) != count or any(abs(t - i / rate) > Fraction(1, 1000) for i, t in enumerate(times)):
        raise ValueError('CFR_TIMESTAMPS')

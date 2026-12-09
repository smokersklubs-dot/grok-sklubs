"""CS02: inspect a bounded, private media file; no writes or network."""
import array
import json
import math
import os
from pathlib import Path
import re
import stat
import subprocess
import sys

RATE = 16000
WINDOW = 320
MAX_BYTES = 1024 ** 3
FORMATS = 'mov,matroska,webm,wav,mp3,aac,ogg,flac'
FILE = re.compile(r'[^/\\\x00-\x1f]{1,180}\.(?:mp4|mov|webm|wav|mp3|m4a|aac|ogg|flac|opus)', re.I)


def number(v, lo, hi):
    if isinstance(v, bool) or not isinstance(v, (int, float)) or not math.isfinite(v) or not lo <= v <= hi:
        raise ValueError('Invalid numeric parameter')
    return v


def open_media(root, folder, filename):
    if folder not in {'uploads', 'audio', 'exports'} or not isinstance(filename, str) or not FILE.fullmatch(filename):
        raise ValueError('Invalid media reference')
    flags = os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW
    root_fd = os.open(root, flags)
    try:
        folder_fd = os.open(folder, flags, dir_fd=root_fd)
        try:
            fd = os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folder_fd)
        finally:
            os.close(folder_fd)
    finally:
        os.close(root_fd)
    info = os.fstat(fd)
    if not stat.S_ISREG(info.st_mode) or not 0 < info.st_size <= MAX_BYTES:
        os.close(fd)
        raise ValueError('Invalid media size or type')
    return fd


def run(fd, args, timeout):
    return subprocess.run(args, pass_fds=(fd,), stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, check=True, timeout=timeout).stdout


def inspect(fd):
    source = f'/proc/self/fd/{fd}'
    raw = run(fd, ['ffprobe', '-v', 'error', '-protocol_whitelist', 'file',
                   '-format_whitelist', FORMATS, '-max_streams', '16',
                   '-show_entries', 'format=duration:stream=codec_type,codec_name,width,height,avg_frame_rate,channels,sample_rate:stream_side_data=rotation',
                   '-of', 'json', source], 20)
    report = json.loads(raw)
    duration = number(float(report['format']['duration']), .04, 86400)
    streams = report.get('streams', [])
    video = next((s for s in streams if s.get('codec_type') == 'video'), None)
    audio = next((s for s in streams if s.get('codec_type') == 'audio'), None)
    if video is None and audio is None:
        raise ValueError('No media stream')
    return {'duration': duration, 'bytes': os.fstat(fd).st_size,
            'video': video, 'audio': audio}


def silence_ranges(pcm, start, threshold, minimum):
    samples = array.array('h')
    samples.frombytes(pcm)
    if sys.byteorder != 'little':
        samples.byteswap()
    count = len(samples)
    quiet = None
    ranges = []
    limit = (32768 * 10 ** (threshold / 20)) ** 2
    for i in range(0, count, WINDOW):
        block = samples[i:i+WINDOW]
        if sum(x*x for x in block) / len(block) <= limit:
            if quiet is None:
                quiet = i
        elif quiet is not None:
            if (i-quiet)/RATE >= minimum:
                ranges.append({'start': round(start+quiet/RATE, 3), 'end': round(start+i/RATE, 3)})
            quiet = None
    if quiet is not None and (count-quiet)/RATE >= minimum:
        ranges.append({'start': round(start+quiet/RATE, 3), 'end': round(start+count/RATE, 3)})
    return ranges


def loudness(fd, start, length):
    args = ['ffmpeg', '-nostdin', '-hide_banner', '-nostats', '-threads', '1',
            '-protocol_whitelist', 'file', '-format_whitelist', FORMATS,
            '-ss', str(start), '-i', f'/proc/self/fd/{fd}', '-map', '0:a:0',
            '-vn', '-t', str(length), '-af', 'loudnorm=I=-14:TP=-1:LRA=11:print_format=json',
            '-f', 'null', '-']
    result = subprocess.run(args, pass_fds=(fd,), stdout=subprocess.DEVNULL,
                            stderr=subprocess.PIPE, check=True, timeout=60)
    # loudnorm writes one small JSON report at the end of stderr.
    raw = result.stderr.decode('utf-8', 'replace')
    data = json.loads(raw[raw.rfind('{'):raw.rfind('}')+1])
    def metric(key):
        value = float(data[key])
        return round(value, 2) if math.isfinite(value) else None
    return {'integratedLufs': metric('input_i'), 'truePeakDbtp': metric('input_tp'),
            'rangeLu': metric('input_lra'), 'thresholdLufs': metric('input_thresh'),
            'analyzedStart': start, 'requestedSeconds': length}


def decode_check(fd, report):
    if report['duration'] > 300.2 or not report['video']:
        raise ValueError('Decode check requires a video no longer than five minutes')
    video = report['video']
    if not 1 <= video.get('width', 0) <= 4096 or not 1 <= video.get('height', 0) <= 4096:
        raise ValueError('Decode dimensions exceed the qualification limit')
    args = ['ffmpeg', '-nostdin', '-v', 'error', '-xerror', '-err_detect', 'explode',
            '-threads', '1', '-protocol_whitelist', 'file', '-format_whitelist', FORMATS,
            '-i', f'/proc/self/fd/{fd}', '-map', '0:v:0', '-map', '0:a:0?',
            '-f', 'null', '-']
    subprocess.run(args, pass_fds=(fd,), stdout=subprocess.DEVNULL,
                   stderr=subprocess.DEVNULL, check=True, timeout=120)
    return {'decodePassed': True, 'scope': 'first-video-and-optional-first-audio',
            'visualInspectionRequired': True}


def analyze(root, request):
    mode = request.get('mode', 'probe')
    if mode not in {'probe', 'silence', 'loudness', 'decode'}:
        raise ValueError('Invalid operation')
    if request['folder'] == 'exports' and mode == 'silence':
        raise ValueError('Silence proposals are for source media, not finished exports')
    fd = open_media(root, request['folder'], request['filename'])
    try:
        report = inspect(fd)
        if mode == 'probe':
            return report
        if mode == 'decode':
            if request['folder'] != 'exports':
                raise ValueError('Decode check requires an exported video')
            report.update(decode_check(fd, report))
            return report
        if mode == 'loudness':
            start = number(request.get('start', 0), 0, 86399)
            length = number(request.get('length', 60), .5, 300.2)
            if not report['audio'] or start >= report['duration']:
                raise ValueError('No audio in requested interval')
            report.update(loudness(fd, start, min(length, report['duration']-start)))
            return report
        start = number(request.get('start', 0), 0, 86399)
        length = number(request.get('length', 60), .5, 60)
        threshold = number(request.get('threshold', -40), -65, -15)
        minimum = number(request.get('minimum', .5), .2, 5)
        if report['audio'] is None or start >= report['duration']:
            raise ValueError('No audio in requested interval')
        length = min(length, report['duration']-start)
        pcm = run(fd, ['ffmpeg', '-nostdin', '-v', 'error', '-threads', '1',
                       '-protocol_whitelist', 'file', '-format_whitelist', FORMATS,
                       '-ss', str(start), '-i', f'/proc/self/fd/{fd}', '-map', '0:a:0',
                       '-vn', '-t', str(length), '-ac', '1', '-ar', str(RATE), '-f', 's16le', 'pipe:1'], 40)
        if not pcm or len(pcm) > 2 * RATE * 61 or len(pcm) % 2:
            raise ValueError('Invalid audio decode')
        samples = array.array('h'); samples.frombytes(pcm)
        if sys.byteorder != 'little': samples.byteswap()
        peak = max(abs(x) for x in samples) / 32768
        rms = math.sqrt(sum(x*x for x in samples) / len(samples)) / 32768
        dbfs = lambda value: round(20*math.log10(value), 2) if value > 0 else None
        report.update(peakDbfs=dbfs(peak), rmsDbfs=dbfs(rms), analyzedStart=start, analyzedSeconds=len(pcm)/(2*RATE),
                      thresholdDbfs=threshold, minimumSilence=minimum,
                      silences=silence_ranges(pcm, start, threshold, minimum))
        return report
    finally:
        os.close(fd)


if __name__ == '__main__':
    request = json.load(sys.stdin)
    bot = request['bot']
    if not isinstance(bot, str) or not re.fullmatch(r'[A-Za-z0-9_-]{1,128}', bot):
        raise ValueError('Invalid bot')
    shared = Path('/root/libraries') / bot
    root = shared if shared.is_dir() else Path('/root/files')
    print(json.dumps(analyze(root, request), allow_nan=False))

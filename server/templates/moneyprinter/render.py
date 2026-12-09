"""Render one immutable Sklubot timeline using MoneyPrinterTurbo's local VideoProject."""
import base64
import ctypes
from contextlib import ExitStack, closing
import json
import math
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import wave


def ffmpeg(*args):
    return ["ffmpeg", "-hide_banner", "-loglevel", "error", "-y", "-filter_threads", "1", *map(str, args)]


def apply_master_mix(source, mix, seconds, temp):
    if not mix or not any(mix.values()):
        return source
    gain, fade_in, fade_out = (mix[key] for key in ("gainDb", "fadeIn", "fadeOut"))
    scale = min(1, seconds / (fade_in + fade_out)) if fade_in + fade_out else 1
    fade_in, fade_out = fade_in * scale, fade_out * scale
    filters = []
    if gain:
        filters.append(f"volume={gain}dB")
    if fade_in:
        filters.append(f"afade=t=in:st=0:d={fade_in:.6f}")
    if fade_out:
        filters.append(f"afade=t=out:st={seconds-fade_out:.6f}:d={fade_out:.6f}")
    output = temp / "master.mp4"
    subprocess.run(ffmpeg("-i", source, "-map", "0", "-c", "copy", "-c:a", "aac",
                          "-b:a", "192k", "-af", ",".join(filters), "-movflags", "+faststart", output), check=True)
    return output


def asset_files(bot, paths, temp, stack):
    if not re.fullmatch(r"[\w-]+", bot):
        raise ValueError("invalid bot")
    if not paths:
        return {}
    shared = Path("/root/libraries") / bot
    root = shared if shared.is_dir() else Path("/root/files")
    if root.is_symlink() and root.resolve() != shared:
        raise ValueError("invalid library")
    root_fd = os.open(root, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW)
    stack.callback(os.close, root_fd)
    result = {}
    folders = {}
    for index, name in enumerate(sorted(paths)):
        if not (re.fullmatch(r"uploads/[^/\\]+", name) or
                re.fullmatch(r"audio/[^/\\]+\.(?i:wav|mp3|m4a|aac|ogg|flac|opus)", name)):
            raise ValueError("invalid asset")
        folder, filename = name.split("/")
        if folder not in folders:
            folders[folder] = os.open(folder, os.O_RDONLY | os.O_DIRECTORY | os.O_NOFOLLOW, dir_fd=root_fd)
            stack.callback(os.close, folders[folder])
        fd = os.open(filename, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK, dir_fd=folders[folder])
        stack.callback(os.close, fd)
        if not stat.S_ISREG(os.fstat(fd).st_mode):
            raise ValueError("invalid asset")
        # Keep the verified inode open throughout encoding, including if the library file changes.
        link = temp / ("input-" + str(index) + Path(name).suffix.lower())
        link.symlink_to(f"/proc/{os.getpid()}/fd/{fd}")
        result[name] = link
    return result


def prepare_voice(wav, seconds, index, temp):
    source = temp / f"speech-{index}.wav"
    source.write_bytes(base64.b64decode(wav, validate=True))
    with wave.open(str(source)) as stream:
        ratio = stream.getnframes() / stream.getframerate() / seconds
    if ratio > 1.7:
        raise ValueError("VOICE_TOO_LONG:" + str(index + 1))
    target = temp / f"timed-{index}.wav"
    subprocess.run(ffmpeg("-i", source, "-af", f"atempo={max(1, ratio):.6f},apad",
                          "-t", seconds, "-ar", 48000, "-ac", 2, target), check=True)
    return str(target)


def clip_seconds(clip):
    return (clip["outPoint"] - clip["inPoint"]) / clip.get("speed", 1)


def tempo(clip):
    """Clip speed: atempo keeps the pitch (steps of 0.5 to 2 each), asetrate changes it, like the preview."""
    speed = clip.get("speed", 1)
    if speed == 1:
        return ""
    if clip.get("pitch"):
        return f"asetrate={48000 * speed:.3f},aresample=48000,"
    steps = []
    while speed > 2:
        steps.append(2)
        speed /= 2
    while speed < .5:
        steps.append(.5)
        speed /= .5
    steps.append(speed)
    return "".join(f"atempo={step:.6f}," for step in steps)


def duck_commands(index, points, temp):
    """The ducking curve of studioducking.ts as volume commands at the film times of its breakpoints."""
    commands = temp / f"duck-{index}.txt"
    commands.write_text("".join(f"{t:.3f} volume@duck{index} volume {gain:.6f};\n" for t, gain in points), encoding="utf-8")
    return f",asendcmd=f='{commands}',volume@duck{index}=volume={points[0][1]:.6f}"


def clip_fade_filters(clip):
    length = (clip["outPoint"] - clip["inPoint"]) / clip.get("speed", 1)
    fade_in, fade_out = clip.get("fadeIn", 0), clip.get("fadeOut", 0)
    if not all(isinstance(v, (int, float)) and math.isfinite(v) and 0 <= v <= 5 for v in (fade_in, fade_out)):
        raise ValueError("Invalid clip fades")
    scale = min(1, length / (fade_in + fade_out)) if fade_in + fade_out else 1
    fade_in, fade_out = fade_in * scale, fade_out * scale
    filters = []
    if fade_in:
        filters.append(f"afade=t=in:st=0:d={fade_in:.6f}")
    if fade_out:
        filters.append(f"afade=t=out:st={length-fade_out:.6f}:d={fade_out:.6f}")
    return ",".join(filters) + "," if filters else ""


def mix_tracks(clips, inputs, total, temp, ducking=None):
    args, chains, labels = [], [], []
    for index, clip in enumerate(clips):
        length = clip["outPoint"] - clip["inPoint"]
        args.extend(["-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,mp3,wav,ogg,aac,flac",
                     "-ss", clip["inPoint"], "-t", length, "-i", inputs[clip["path"]]])
        delay = round(clip["start"] * 48000)
        duck = duck_commands(index, ducking["points"], temp) if ducking and clip.get("duck") in ducking["tracks"] else ""
        chains.append(f"[{index}:a:0]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,"
                      f"asetpts=PTS-STARTPTS,{tempo(clip)}{clip_fade_filters(clip)}volume={clip.get('volume', 1)},adelay={delay}S:all=1{duck}[a{index}]")
        labels.append(f"[a{index}]")
    chains.append("".join(labels) + f"amix=inputs={len(clips)}:normalize=0,apad[mixed]")
    result = temp / "soundtrack.wav"
    subprocess.run(ffmpeg(*args, "-filter_complex_threads", 1, "-filter_complex", ";".join(chains),
                          "-map", "[mixed]", "-t", total, "-ar", 48000, "-ac", 2, result), check=True)
    return str(result)


def add_hyperframes_overlay(source, composition, motion, fps, temp, *,
                            cli="/opt/sklubot/video-tools/node_modules/.bin/hyperframes",
                            browser="/usr/bin/chromium"):
    """Trusted runtime paths are overridable by the local qualification harness only."""
    folder = temp / "hyperframes"
    folder.mkdir()
    (folder / "index.html").write_text(composition, encoding="utf-8")
    overlay = temp / "timeline.mov"
    environment = dict(os.environ, HYPERFRAMES_BROWSER_PATH=browser,
                       HYPERFRAMES_NO_TELEMETRY="1", DO_NOT_TRACK="1")
    if not os.access(cli, os.X_OK):
        raise RuntimeError("HYPERFRAMES_UNAVAILABLE")
    check = subprocess.run(
        [cli, "render", str(folder), "--output", str(overlay), "--format", "mov", "--fps", str(fps),
         "--workers", "1", "--no-browser-gpu", "--no-best-effort"],
        env=environment, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True, timeout=360,
    )
    if check.returncode:
        print(check.stdout[-2500:], file=sys.stderr)
        raise RuntimeError("HYPERFRAMES_RENDER_FAILED")
    start = float(motion["start"])
    end = float(motion["end"])
    output = temp / "with-timeline.mp4"
    filters = (f"[1:v]setpts=PTS-STARTPTS+{start:.6f}/TB[frise];"
               f"[0:v][frise]overlay=eof_action=pass:repeatlast=0:"
               f"enable='gte(t,{start:.6f})*lt(t,{end:.6f})'[picture]")
    subprocess.run(ffmpeg("-i", source, "-i", overlay, "-filter_complex_threads", 1,
                          "-filter_complex", filters, "-map", "[picture]", "-map", "0:a:0",
                          "-c:v", "libx264", "-threads", 2, "-preset", "veryfast", "-crf", 18,
                          "-pix_fmt", "yuv420p", "-c:a", "copy", "-movflags", "+faststart", output), check=True)
    return output


def loudness(source):
    """Integrated loudness, true peak, range and threshold of the export (first pass of loudnorm), or None when silent."""
    measured = subprocess.run(["ffmpeg", "-hide_banner", "-nostats", "-i", str(source), "-vn", "-af",
                               "loudnorm=I=-14:TP=-1:LRA=11:print_format=json", "-f", "null", "-"],
                              stderr=subprocess.PIPE, stdout=subprocess.DEVNULL, text=True, check=True).stderr
    values = json.loads(measured[measured.rindex("{"):measured.rindex("}") + 1])
    if values["input_i"] in ("-inf", "inf") or float(values["input_i"]) < -70:
        return None
    return values


def finish_for_platform(source, preset, seconds, temp):
    """Export preset: H.264 High at the platform's bitrate and constant frame rate, AAC 48 kHz stereo, loudness -14 LUFS / -1 dBTP."""
    output = temp / "platform.mp4"
    rate = preset["videoKbps"]
    measured = loudness(source)
    audio = ["-af", "loudnorm=I={loudness}:TP={truePeak}:LRA=11:measured_I={input_i}:measured_TP={input_tp}:"
             "measured_LRA={input_lra}:measured_thresh={input_thresh}:offset={target_offset}:linear=true".format(
                 **preset, **measured)] if measured else []
    subprocess.run(ffmpeg("-i", source, "-map", "0:v:0", "-map", "0:a:0", "-c:v", "libx264", "-profile:v", "high",
                          "-preset", "medium", "-b:v", f"{rate}k", "-maxrate", f"{rate * 3 // 2}k", "-bufsize", f"{rate * 2}k",
                          "-r", preset["fps"], "-fps_mode", "cfr", "-pix_fmt", "yuv420p", *audio, "-c:a", "aac",
                          "-b:a", f"{preset['audioKbps']}k", "-ar", 48000, "-ac", 2, "-t", f"{seconds:.6f}",
                          "-movflags", "+faststart", output), check=True)
    return output


def _motion_parent_guard():
    # Linux desktop: do not leave a worker running when its Python render is cancelled.
    parent = os.getppid()
    libc = ctypes.CDLL(None, use_errno=True)
    if libc.prctl(1, signal.SIGTERM, 0, 0, 0) != 0:
        os._exit(125)
    if os.getppid() != parent or parent == 1:
        os._exit(125)


def prepare_motion_frames(job, temp, width, height, fps, total):
    payload = job.get("motionWorker")
    if not payload:
        return None
    # Fixed provisioned desktop path; environment override is for a trusted test runner only.
    deps = Path(os.environ.get("SKLUBOT_MOTION_DEPS", "/opt/sklubot/motion-tools/node_modules"))
    if not deps.is_dir():
        print("[studio-motion] local worker unavailable; native renderer selected", file=sys.stderr)
        return None
    # Worst-case raw RGBA frame budget plus space for the existing MP4 pipeline.
    if shutil.disk_usage(temp).free < math.ceil(total * fps) * width * height * 4 + 256_000_000:
        print("[studio-motion] insufficient staging space; native renderer selected", file=sys.stderr)
        return None
    root = temp / "motion-worker"
    target = temp / "motion-frames"
    process = None
    completed = False
    # SIGTERM must unwind this function rather than kill Python before its finally.
    # This is the single-threaded desktop render entry point, not the web server.
    def cancelled(signum, _frame):
        raise SystemExit(128 + signum)
    previous_term = signal.signal(signal.SIGTERM, cancelled)
    previous_int = signal.signal(signal.SIGINT, cancelled)
    try:
        root.mkdir(mode=0o700)
        names = {"index.html", "worker.mjs", "runtime.ts", "pack.mjs", "graphics.mjs"}
        if set(payload["sources"]) != names:
            raise ValueError("Invalid trusted worker bundle")
        for name in names:
            (root / name).write_text(payload["sources"][name], encoding="utf-8")
        (root / "node_modules").symlink_to(deps.resolve(), target_is_directory=True)
        (root / "input.json").write_text(json.dumps(payload["pack"]), encoding="utf-8")
        env = dict(os.environ, SKLUBOT_MOTION_STAGED="1", DO_NOT_TRACK="1")
        env.setdefault("SKLUBOT_MOTION_CHROMIUM", "/usr/bin/chromium")
        with (root / "worker.log").open("wb") as log:
            process = subprocess.Popen(["node", str(root / "worker.mjs"), str(root / "input.json"), str(target),
                                        str(width), str(height), str(fps)], stdout=log, stderr=log, env=env, start_new_session=True, preexec_fn=_motion_parent_guard)
            if process.wait(timeout=150) != 0:
                raise ValueError("Motion worker failed")
        count = math.ceil(total * fps)
        meta = json.loads((target / "manifest.json").read_text())
        if (meta["width"], meta["height"], meta["fps"], meta["frames"]) != (width, height, fps, count):
            raise ValueError("Motion worker timeline mismatch")
        if any(not (target / f"{n:06}.png").is_file() for n in range(count)):
            raise ValueError("Missing motion frame")
        print("[studio-motion] motion-canvas selected", file=sys.stderr)
        completed = True
        return target
    except Exception:
        print("[studio-motion] worker failed; native renderer selected", file=sys.stderr)
        return None
    finally:
        if process and process.poll() is None:
            try:
                os.killpg(process.pid, signal.SIGTERM)
                process.wait(timeout=5)
            except subprocess.TimeoutExpired:
                os.killpg(process.pid, signal.SIGKILL)
                process.wait()
            except ProcessLookupError:
                pass
        if not completed:
            shutil.rmtree(root, ignore_errors=True)
            shutil.rmtree(target, ignore_errors=True)
            for partial in temp.glob("motion-frames.partial-*"):
                shutil.rmtree(partial, ignore_errors=True)
        signal.signal(signal.SIGTERM, previous_term)
        signal.signal(signal.SIGINT, previous_int)


def render(job, temp):
    from frames import StudioCanvas
    from video_project import VideoProject

    story = job["story"]
    preset = job.get("platform")
    width, height = {"vertical": (720,1280), "wide": (1280,720), "square": (1280,1280)}[story["aspect"]]
    fps = 25
    if preset:
        width, height, fps = preset["width"], preset["height"], preset["fps"]
    clips = story.get("clips", [])
    base_seconds = sum(scene["seconds"] for scene in story["scenes"])
    total = max([base_seconds] + [c["start"] + clip_seconds(c) for c in clips])
    motion_frames = prepare_motion_frames(job, temp, width, height, fps, total)
    visuals = {s["media"]: s["media"] for s in story["scenes"] if s["media"]}
    visuals.update({"clip:" + c["id"]: c["path"] for c in clips if c["kind"] == "visual"})
    audio = story["audio"] if not story["muted"] and story["offset"] < total else ""
    takes = {s["speech"]["path"] for s in story["scenes"] if s.get("speech")}
    audio_clips = [dict(c, duck=c["id"]) for c in clips if c["kind"] == "audio"]
    if audio:
        audio_clips.append({"path": audio, "start": story["offset"], "inPoint": 0, "duck": "music",
                            "outPoint": total-story["offset"], "volume": .18 if takes or any(job["voices"]) else 1})
    manifest = {"project_id": "studio", "settings": {"width": width, "height": height, "fps": fps,
                "bgm_volume": 1}, "scenes": []}
    with ExitStack() as stack:
        inputs = asset_files(job["bot"], set(visuals.values()) | takes | {c["path"] for c in audio_clips}, temp, stack)
        canvas = stack.enter_context(closing(StudioCanvas(temp / "chromium", job["javascript"], story,
                                                width, height, {k: inputs[p] for k,p in visuals.items()})))
        elapsed = 0
        segments = story["scenes"]
        continuous = bool(clips) or any(s.get("technique") for s in segments)
        if continuous:
            # One frame/sample clock for layered edits and animated cuts. Encoding
            # shots separately would accumulate rounding at every fractional cut.
            segments = [{"seconds": total, "text": ""}]
            start = 0
            for index, scene in enumerate(story["scenes"]):
                source = scene.get("speech", {}).get("path")
                if not source and job["voices"][index]:
                    source = "generated:" + str(index)
                    inputs[source] = prepare_voice(job["voices"][index], scene["seconds"], index, temp)
                if source:
                    audio_clips.append({"path": source, "start": start, "inPoint": 0, "outPoint": scene["seconds"]})
                start += scene["seconds"]
        for index, scene in enumerate(segments):
            seconds = scene["seconds"]
            footage = temp / f"shot-{index}.mp4"
            command = ffmpeg("-f", "image2pipe", "-c:v", "mjpeg", "-r", fps, "-i", "pipe:0", "-an",
                             "-c:v", "libx264", "-preset", "ultrafast", "-threads", 2, "-pix_fmt", "yuv420p", footage)
            with subprocess.Popen(command, stdin=subprocess.PIPE) as encoder:
                try:
                    for frame in range(math.ceil(seconds * fps)):
                        encoder.stdin.write(canvas.frame(elapsed + frame / fps, motion_frames / f"{frame:06}.png" if motion_frames else None))
                finally:
                    encoder.stdin.close()
                if encoder.wait() != 0:
                    raise ValueError("The studio frames could not be encoded")
            item = {"id": f"shot-{index}", "duration": seconds, "footage": str(footage)}
            if scene.get("speech"):
                target = temp / f"line-{index}.wav"
                subprocess.run(ffmpeg("-protocol_whitelist", "file", "-format_whitelist", "mov,matroska,mp3,wav,ogg,aac,flac",
                                      "-i", inputs[scene["speech"]["path"]], "-af", "apad", "-t", seconds,
                                      "-ar", 48000, "-ac", 2, target), check=True)
                item["audio"] = str(target)
                item["narration"] = scene["speech"]["text"] or scene["speech"]["speaker"]
            elif not continuous and job["voices"][index]:
                item["audio"] = prepare_voice(job["voices"][index], seconds, index, temp)
                item["narration"] = scene["text"]
            manifest["scenes"].append(item)
            elapsed += seconds
        if audio_clips:
            manifest["bgm"] = mix_tracks(audio_clips, inputs, total, temp, job.get("ducking"))
    project = VideoProject(temp / "project")
    revision = project.create_revision(manifest)
    result = project.render(revision["revision_id"])
    output = Path(result["export"]["path"])
    if job.get("motionHtml"):
        output = add_hyperframes_overlay(output, job["motionHtml"], story["motion"], fps, temp)
    output = apply_master_mix(output, story.get("mix"), total, temp)
    if preset:
        output = finish_for_platform(output, preset, total, temp)
    metadata = json.loads(subprocess.check_output(["ffprobe", "-v", "error", "-show_streams",
                           "-show_format", "-of", "json", str(output)]))
    video = next(s for s in metadata["streams"] if s["codec_type"] == "video")
    actual = float(metadata["format"]["duration"])
    if (video["codec_name"], video["width"], video["height"]) != ("h264", width, height) or abs(actual-total) > .15 + len(manifest["scenes"]) * .045:
        raise ValueError("The exported video differs from the timeline")
    if not any(s["codec_name"] == "aac" for s in metadata["streams"]):
        raise ValueError("The audio stream is missing")
    if output.stat().st_size > 1_000_000_000:
        raise ValueError("VIDEO_TOO_LARGE")
    with output.open("rb") as movie:
        shutil.copyfileobj(movie, sys.stdout.buffer)


if __name__ == "__main__":
    data = json.load(sys.stdin)
    with tempfile.TemporaryDirectory(prefix="sklubot-reel-") as directory:
        temp = Path(directory)
        for filename in ("frames.py", "video_project.py"):
            (temp / filename).write_text(data.pop(filename), encoding="utf-8")
        sys.path.insert(0, directory)
        render(data, temp)

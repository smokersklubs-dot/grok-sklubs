#!/usr/bin/env python3
"""Diagnose StudioCanvas media loading with synthetic files; never reads an application library."""
import argparse
from contextlib import ExitStack
import importlib.util
import json
import os
from pathlib import Path
import re
import shlex
import shutil
import signal
import stat
import subprocess
import sys
import tempfile
import time


ROOT = Path(__file__).resolve().parents[2]
CANDIDATES = ("chromium", "google-chrome", "google-chrome-stable", "chromium-browser")

class ProbeDeadline(Exception):
    """Stops the entire probe, including when a per-case operation is in progress."""

# Keep the filename classification and File -> Blob -> element path identical to frames.py.
# Extra observations are returned as data instead of hiding the browser's exception.
LOAD_MEDIA = r"""async function(timeoutMs) {
    const started = performance.now();
    const errorInfo = e => ({name: String(e?.name || "Error"), message: String(e?.message || "")});
    const input = document.querySelector("input");
    const result = {fileCount: input.files.length};
    const file = input.files[0];
    if (!file) return {...result, ok: false, error: {name: "MissingFile", message: "No file selected"}};
    result.file = {name: file.name};
    const isVideo = /\.(mp4|webm|mov)$/i.test(file.name);
    result.selectedKind = isVideo ? "video" : "image";
    const capability = document.createElement("video");
    result.canPlayType = {
        mp4: capability.canPlayType("video/mp4"),
        h264: capability.canPlayType('video/mp4; codecs="avc1.42E01E"'),
        h264Aac: capability.canPlayType('video/mp4; codecs="avc1.42E01E, mp4a.40.2"'),
        aac: capability.canPlayType('audio/mp4; codecs="mp4a.40.2"')
    };
    const el = isVideo ? document.createElement("video") : new Image();
    let objectUrl;
    try {
        const event = await new Promise(resolve => {
            const ready = isVideo ? "loadeddata" : "load";
            let timer;
            const finish = event => {
                clearTimeout(timer);
                el.removeEventListener(ready, loaded);
                el.removeEventListener("error", failed);
                resolve(event);
            };
            const loaded = () => finish(ready);
            const failed = () => finish("error");
            el.addEventListener(ready, loaded, {once: true});
            el.addEventListener("error", failed, {once: true});
            timer = setTimeout(() => finish("timeout"), timeoutMs);
            try { objectUrl = URL.createObjectURL(file); el.src = objectUrl; }
            catch (error) { result.sourceError = errorInfo(error); finish("exception"); }
        });
        result.media = {event, elapsedMs: Math.round(performance.now() - started)};
        if (isVideo) Object.assign(result.media, {
            readyState: el.readyState, networkState: el.networkState,
            width: el.videoWidth, height: el.videoHeight,
            duration: Number.isFinite(el.duration) ? el.duration : null,
            error: el.error ? {code: el.error.code, message: el.error.message} : null
        });
        else Object.assign(result.media, {width: el.naturalWidth, height: el.naturalHeight});
        if (event === (isVideo ? "loadeddata" : "load")) {
            try {
                const frame = document.createElement("canvas");
                frame.width = 2; frame.height = 2;
                const context = frame.getContext("2d");
                context.drawImage(el, 0, 0, 2, 2);
                result.draw = {ok: true, pixel: Array.from(context.getImageData(0, 0, 1, 1).data)};
            } catch (error) { result.draw = {ok: false, error: errorInfo(error)}; }
        }
    } finally {
        if (isVideo) { el.pause(); el.removeAttribute("src"); el.load(); }
        if (objectUrl) URL.revokeObjectURL(objectUrl);
        input.remove();
    }
    // Do not read size/bytes before media loading: that could prime a File snapshot and hide the original defect.
    let readTimer;
    try {
        Object.assign(result.file, {type: file.type, size: file.size});
        const bytes = new Uint8Array(await Promise.race([
            file.slice(0, 32).arrayBuffer(),
            new Promise((_, reject) => {
                readTimer = setTimeout(() => reject(new DOMException("Blob read timed out", "TimeoutError")),
                    Math.min(timeoutMs, 2000));
            })
        ]));
        result.read = {ok: true, bytes: bytes.length,
            prefixHex: Array.from(bytes, b => b.toString(16).padStart(2, "0")).join("")};
    } catch (error) {
        result.read = {ok: false, error: errorInfo(error)};
    } finally { clearTimeout(readTimer); }
    result.ok = result.read.ok && result.draw?.ok === true;
    return result;
}"""


def exception_info(error):
    if isinstance(error, subprocess.CalledProcessError):
        return {"name": type(error).__name__, "message": "A prerequisite command failed",
                "exitCode": error.returncode}
    if isinstance(error, subprocess.TimeoutExpired):
        return {"name": type(error).__name__, "message": "A prerequisite command timed out"}
    return {"name": type(error).__name__, "message": str(error)[:500]}


def browser_executable(requested, attempts):
    for candidate in (requested,) if requested else CANDIDATES:
        attempt = {"candidate": Path(candidate).name}
        attempts.append(attempt)
        found = shutil.which(candidate)
        if not found:
            attempt["outcome"] = "not_found"
            continue
        # Preserve a launcher symlink, but freeze its absolute path before our shim enters PATH.
        executable = Path(found).absolute()
        started = time.monotonic()
        try:
            version = subprocess.run([str(executable), "--version"], capture_output=True,
                                     text=True, timeout=20)
            attempt["elapsedMs"] = round((time.monotonic() - started) * 1000)
            attempt["exitCode"] = version.returncode
            stdout = version.stdout.strip().splitlines()
            stderr = version.stderr.strip().splitlines()
            attempt["stdoutFirstLine"] = stdout[0][:300] if stdout else ""
            attempt["stderrFirstLine"] = stderr[0][:300] if stderr else ""
            attempt["outcome"] = "accepted" if version.returncode == 0 else "nonzero_exit"
            if version.returncode == 0:
                # The fixture checks only exit status, even with no stdout or a version printed on stderr.
                return executable, attempt["stdoutFirstLine"] or attempt["stderrFirstLine"]
        except subprocess.TimeoutExpired:
            attempt.update(outcome="timeout", timeoutSeconds=20,
                           elapsedMs=round((time.monotonic() - started) * 1000))
        except OSError as error:
            attempt.update(outcome="spawn_error", error=exception_info(error))
            continue
    raise RuntimeError("No working browser executable was found")


def synthetic_media(folder):
    def ffmpeg(*args):
        subprocess.run(["ffmpeg", "-hide_banner", "-loglevel", "error", "-y",
                        "-filter_threads", "1", *map(str, args)],
                       stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, timeout=20, check=True)

    video = folder / "h264-video.mp4"
    audio = folder / "h264-aac.mp4"
    image = folder / "control.png"
    ffmpeg("-f", "lavfi", "-i", "testsrc2=size=160x90:rate=30:duration=1",
           "-an", "-c:v", "libx264", "-threads", "1", "-preset", "ultrafast",
           "-pix_fmt", "yuv420p", "-movflags", "+faststart", video)
    # Copy the same H.264 stream; only the additional AAC track differs.
    ffmpeg("-i", video, "-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1",
           "-map", "0:v:0", "-map", "1:a:0", "-c:v", "copy", "-c:a", "aac",
           "-b:a", "64k", "-ar", "48000", "-t", "1", "-movflags", "+faststart", audio)
    ffmpeg("-f", "lavfi", "-i", "color=c=red:size=16x16:duration=0.1",
           "-frames:v", "1", "-threads", "1", "-update", "1", image)
    return (("png", image, "image"), ("h264", video, "video"), ("h264_aac", audio, "video"))


def load_case(canvas, filename, timeout_ms):
    canvas.js("document.querySelector('input')?.remove();"
              "document.body.append(Object.assign(document.createElement('input'),{type:'file'}))")
    document = canvas.call("DOM.getDocument")["root"]["nodeId"]
    node = canvas.call("DOM.querySelector", nodeId=document, selector="input")["nodeId"]
    canvas.call("DOM.setFileInputFiles", nodeId=node, files=[str(filename)])
    return canvas.js("(" + LOAD_MEDIA + ")(" + str(timeout_ms) + ")")


def run_probe(args, report):
    report["stage"] = "browser_discovery"
    report["browserDiscovery"] = []
    browser, version = browser_executable(args.browser, report["browserDiscovery"])
    report["browser"] = {"executable": browser.name, "resolvedName": browser.resolve().name,
                         "launcherIsSymlink": browser.is_symlink(), "cliVersion": version}
    with tempfile.TemporaryDirectory(prefix="sklubot-studio-probe-") as directory, ExitStack() as stack:
        folder = Path(directory)
        report["stage"] = "synthetic_media"
        fixtures = synthetic_media(folder)
        cases = []
        for label, source, kind in fixtures:
            # Reproduce asset_files' verified, open inode; do not import its /root/libraries lookup.
            fd = os.open(source, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            stack.callback(os.close, fd)
            info = os.fstat(fd)
            if not stat.S_ISREG(info.st_mode):
                raise ValueError("Synthetic media is not a regular file")
            link = folder / ("input-" + label + source.suffix)
            link.symlink_to("/proc/" + str(os.getpid()) + "/fd/" + str(fd))
            expected = {"size": info.st_size, "prefixHex": os.pread(fd, 32, 0).hex(), "kind": kind}
            cases.extend((label, mode, path, expected) for mode, path in (("normal", source), ("proc_fd", link)))
        shim = folder / "bin"
        shim.mkdir()
        (shim / "chromium").write_text("#!/bin/sh\nexec " + shlex.quote(str(browser)) + ' "$@"\n',
                                      encoding="utf-8")
        (shim / "chromium").chmod(0o755)
        old_path = os.environ.get("PATH")
        stack.callback(lambda: os.environ.pop("PATH", None) if old_path is None
                       else os.environ.__setitem__("PATH", old_path))
        os.environ["PATH"] = str(shim) + os.pathsep + (old_path or "")
        report["stage"] = "studio_canvas_start"
        source = ROOT / "server/templates/moneyprinter/frames.py"
        spec = importlib.util.spec_from_file_location("sklubot_studio_frames_probe", source)
        module = importlib.util.module_from_spec(spec)
        spec.loader.exec_module(module)
        canvas = module.StudioCanvas(folder / "profile", "export {};", {}, 16, 16, {})
        stack.callback(canvas.close)  # Closes Chromium and its process group before closing any media FD.
        canvas.socket.settimeout(args.timeout_ms / 1000 + 5)
        report["browser"]["cdpVersion"] = canvas.call("Browser.getVersion")
        report["stage"] = "media_loading"
        for label, mode, path, expected in cases:
            result = {"fixture": label, "access": mode, "expected": expected}
            try:
                result.update(load_case(canvas, path, args.timeout_ms))
                result["ok"] = (result.get("ok") is True
                                and result.get("file", {}).get("size") == expected["size"]
                                and result.get("read", {}).get("prefixHex") == expected["prefixHex"]
                                and result.get("selectedKind") == expected["kind"])
            except ProbeDeadline:
                raise
            except Exception as error:
                result.update(ok=False, error=exception_info(error))
            report["cases"].append(result)
        report["ok"] = len(report["cases"]) == 6 and all(item["ok"] for item in report["cases"])
        report["stage"] = "complete"


def sanitized(value):
    if isinstance(value, dict):
        return {key: sanitized(item) for key, item in value.items()}
    if isinstance(value, list):
        return [sanitized(item) for item in value]
    if isinstance(value, str):
        value = re.sub(r"(?:file|blob):[^\s\"'<>]+", "<media-url>", value)
        # Exceptions can contain absolute file paths. MIME types such as video/mp4 are kept.
        return re.sub(r"(?<![\w:])/(?:[^\s\"'<>:,;()]+/)*[^\s\"'<>:,;()]+", "<path>", value)
    return value


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--browser", help="Executable path or command; otherwise uses the Studio test candidates")
    parser.add_argument("--output", type=Path, required=True, help="JSON artifact destination")
    parser.add_argument("--timeout-ms", type=int, default=8000,
                        metavar="500..15000", help="Maximum wait for each media load (default: 8000)")
    args = parser.parse_args()
    if not 500 <= args.timeout_ms <= 15000:
        parser.error("--timeout-ms must be between 500 and 15000")
    report = {"schemaVersion": 1, "ok": False, "cases": [],
              "fdStrategy": "asset_files-style O_RDONLY|O_NOFOLLOW|O_NONBLOCK, kept open through canvas cleanup",
              "timeoutMs": args.timeout_ms}
    started = time.monotonic()

    def deadline(_signal, _frame):
        raise ProbeDeadline("The complete media probe exceeded 120 seconds")

    signal.signal(signal.SIGALRM, deadline)
    signal.setitimer(signal.ITIMER_REAL, 120)
    try:
        run_probe(args, report)
    except Exception as error:
        report.update(ok=False, error=exception_info(error))
    finally:
        signal.setitimer(signal.ITIMER_REAL, 0)
    report["elapsedMs"] = round((time.monotonic() - started) * 1000)
    report = sanitized(report)
    try:
        args.output.parent.mkdir(parents=True, exist_ok=True)
        args.output.write_text(json.dumps(report, indent=2, allow_nan=False) + "\n", encoding="utf-8")
    except Exception as error:
        report.update(ok=False, artifactError=sanitized(exception_info(error)))
    print(json.dumps(report, indent=2, allow_nan=False))
    return 0 if report["ok"] else 1


if __name__ == "__main__":
    sys.exit(main())

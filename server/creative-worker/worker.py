"""CM07.4 offline worker. Host must supply a verified lease, dedicated mounts and cgroups.
No network service, shell, arbitrary input paths, executable uploads or paid providers."""
import argparse
import hashlib
import json
import os
from pathlib import Path
import re
import signal
import stat
import subprocess
import sys
import tempfile

ROOT = Path(__file__).resolve().parent
MAX_INPUT = 8192
MAX_OUTPUT = 64 * 1024 * 1024
OPERATIONS = {"blender-model", "blender-render", "blender-cloth", "blender-animation", "godot-export", "ffmpeg-video"}

def digest(data):
    return hashlib.sha256(data).hexdigest()

def integer(v, low, high):
    if type(v) is not int or not low <= v <= high:
        raise ValueError("invalid integer")
    return v

def parse(raw):
    if len(raw) > MAX_INPUT:
        raise ValueError("input too large")
    def unique(pairs):
        obj = {}
        for k, v in pairs:
            if k in obj:
                raise ValueError("duplicate key")
            obj[k] = v
        return obj
    p = json.loads(raw, object_pairs_hook=unique)
    if not isinstance(p, dict) or set(p) != {"version", "operation", "shape", "color", "size", "frames", "format"}:
        raise ValueError("invalid schema")
    if type(p["version"]) is not int or p["version"] != 1 or p["operation"] not in OPERATIONS:
        raise ValueError("invalid operation")
    if p["shape"] not in ("cube", "sphere", "torus") or not isinstance(p["color"], str) or not re.fullmatch(r"#[a-fA-F0-9]{6}", p["color"]):
        raise ValueError("invalid shape or color")
    integer(p["size"], 128, 512)
    if p["size"] % 2:
        raise ValueError("size must be even")
    integer(p["frames"], 2, 24)
    if p["format"] not in ("glb", "gltf", "obj", "fbx"):
        raise ValueError("invalid format")
    return p

def run_command(argv, timeout, cwd):
    # Only caller-owned fixed executable and argument construction; never shell=True.
    env = {"PATH": "/usr/local/bin:/usr/bin:/bin", "HOME": "/tmp", "TMPDIR": "/tmp",
           "XDG_DATA_HOME": "/tmp", "XDG_CONFIG_HOME": "/tmp", "XDG_CACHE_HOME": "/tmp",
           "OMP_NUM_THREADS": "1", "OPENBLAS_NUM_THREADS": "1", "LANG": "C.UTF-8"}
    # Synthetic qualification only: bounded tail of engine output helps diagnose failures.
    # No user files are accepted by this worker. Never enable on an arbitrary asset worker.
    diagnostic = os.environ.get("CM07_SYNTHETIC_DIAGNOSTICS") == "1"
    with tempfile.TemporaryFile() as log, subprocess.Popen(argv, cwd=cwd, env=env, stdin=subprocess.DEVNULL,
                          stdout=log if diagnostic else subprocess.DEVNULL, stderr=subprocess.STDOUT if diagnostic else subprocess.DEVNULL,
                          start_new_session=True) as child:
        try:
            if child.wait(timeout=timeout) != 0:
                if diagnostic:
                    log.seek(max(0, log.seek(0, os.SEEK_END)-8192))
                    print(log.read(8192).decode("utf-8", "replace"), file=sys.stderr)
                raise RuntimeError("engine failed")
        except BaseException:
            try:
                os.killpg(child.pid, signal.SIGKILL)
            except ProcessLookupError:
                pass
            child.wait()
            raise

def manifest(out):
    entries = []
    total = 0
    for p in sorted(out.rglob("*")):
        st = p.lstat()
        if stat.S_ISDIR(st.st_mode):
            continue
        if not stat.S_ISREG(st.st_mode) or st.st_nlink != 1 or st.st_size < 1:
            raise ValueError("invalid output")
        total += st.st_size
        if total > MAX_OUTPUT or len(entries) >= 100:
            raise ValueError("output quota")
        h = hashlib.sha256()
        with p.open("rb") as f:
            for chunk in iter(lambda: f.read(65536), b""):
                h.update(chunk)
        entries.append({"path": p.relative_to(out).as_posix(), "bytes": st.st_size, "sha256": h.hexdigest()})
    if not entries:
        raise ValueError("empty output")
    return entries

def godot_project(out, p):
    # Fixed template. User controls only bounded color, never executable code.
    project = out / "game"
    project.mkdir(mode=0o700)
    (project / "project.godot").write_text('config_version=5\n[application]\nconfig/name="SKLUBOT Creative Demo"\nrun/main_scene="res://main.tscn"\n[rendering]\nrenderer/rendering_method="gl_compatibility"\n', encoding="utf-8")
    (project / "main.tscn").write_text('[gd_scene load_steps=2 format=3]\n[ext_resource type="Script" path="res://main.gd" id="1"]\n[node name="Demo" type="Node3D"]\nscript = ExtResource("1")\n', encoding="utf-8")
    (project / "main.gd").write_text('extends Node3D\nfunc _ready():\n\tvar m = MeshInstance3D.new()\n\tm.mesh = BoxMesh.new()\n\tvar mat = StandardMaterial3D.new()\n\tmat.albedo_color = Color("' + p["color"] + '")\n\tm.material_override = mat\n\tadd_child(m)\n\tvar c = Camera3D.new()\n\tadd_child(c)\n\tc.position = Vector3(3, 3, 5)\n\tc.look_at(Vector3.ZERO)\n\tc.current = true\n\tvar light = DirectionalLight3D.new()\n\tadd_child(light)\n\tlight.rotation_degrees = Vector3(-45, -30, 0)\n', encoding="utf-8")
    run_command(["/usr/local/bin/godot", "--headless", "--path", str(project), "--script", "res://main.gd", "--check-only"], 30, out)
    run_command(["/usr/local/bin/godot", "--headless", "--path", str(project), "--quit-after", "3"], 30, out)
    # Godot cache is not a deliverable and may contain generated metadata.
    import shutil
    shutil.rmtree(project / ".godot", ignore_errors=True)

def execute(raw, out):
    p = parse(raw)
    if out.is_symlink() or not out.is_dir() or any(out.iterdir()):
        raise ValueError("output must be a fresh private directory")
    op = p["operation"]
    if op == "godot-export":
        godot_project(out, p)
        expected = ["game/project.godot", "game/main.tscn", "game/main.gd"]
    elif op == "ffmpeg-video":
        # Synthetic offline video; no arbitrary input media, URLs or filter expressions.
        size = str(p["size"])
        run_command(["/usr/bin/ffmpeg", "-nostdin", "-v", "error", "-f", "lavfi", "-i",
                     "testsrc2=size=" + size + "x" + size + ":rate=24", "-frames:v", str(p["frames"]),
                     "-threads", "1", "-c:v", "libx264", "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                     str(out / "preview.mp4")], 30, out)
        expected = ["preview.mp4"]
    else:
        # Validated JSON is canonicalized; no scripts are accepted from the request.
        plan = out / "_plan.json"
        plan.write_text(json.dumps(p), encoding="utf-8")
        try:
            run_command(["/usr/bin/blender", "--background", "--factory-startup", "--disable-autoexec",
                         "--threads", "1", "--python-exit-code", "1", "--python", str(ROOT / "blender_scene.py"),
                         "--", str(plan), str(out)], 120, out)
        finally:
            plan.unlink(missing_ok=True)
        expected = ["scene.blend", "model." + p["format"]]
        if op != "blender-model":
            expected.append("preview.png")
    entries = manifest(out)
    paths = {e["path"] for e in entries}
    if not set(expected).issubset(paths):
        raise RuntimeError("missing output")
    report = {"version": 1, "operation": op, "inputSha256": digest(raw), "artifacts": entries,
              "artisticQualityVerified": False, "productionQualified": False}
    (out / "manifest.json").write_text(json.dumps(report, indent=2), encoding="utf-8")
    return report

def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--expected-sha256", required=True)
    args = parser.parse_args()
    # Fixed mounts provided by the trusted dispatcher, not by a client.
    with Path("/input/request.json").open("rb") as f:
        raw = f.read(MAX_INPUT + 1)
    if digest(raw) != args.expected_sha256:
        raise ValueError("input digest mismatch")
    execute(raw, Path("/out"))

if __name__ == "__main__":
    try:
        main()
    except Exception as e:
        if os.environ.get("CM07_SYNTHETIC_DIAGNOSTICS") == "1":
            print(type(e).__name__ + ": " + str(e)[:400], file=sys.stderr)
        print("creative worker refused or failed", file=sys.stderr)
        sys.exit(1)

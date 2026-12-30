#!/usr/bin/env python3
"""Verify pinned local inputs or start a bounded private llama-server; no download or allocation."""
import argparse
import csv
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import signal
import stat
import tarfile
import time
import subprocess
import tempfile

CATALOG = json.loads(Path(__file__).with_name("ollobu-kaggle-models.json").read_text())
MODELS = CATALOG["text_models"]

# Historical official release archive digests used by the completed Kaggle test.
# This is not a trusted model-weight manifest or a guarantee of Kaggle availability.
ENGINE_ARCHIVES = {
    "llama-b13710-bin-ubuntu-cuda-12.8-x64.tar.gz": "9a5cfdffc0db01695cebe2f8ee542669d8c8c75b01cdebcfb7ecf897e942d02e",
    "cudart-llama-b13710-bin-ubuntu-cuda-12.8-x64.tar.gz": "a2ad746f9e1b88e04dd6475ec2ef0d6c4e1081f050da7c9b47810caaa1469dda",
}
MAX_WORKER_SECONDS = 900


def worker_seconds(value):
    if not re.fullmatch(r"[1-9][0-9]{0,2}", value) or int(value) > MAX_WORKER_SECONDS:
        raise argparse.ArgumentTypeError("Runtime must be 1–900 seconds.")
    return int(value)


def extract_verified_engine(archive_dir, dest):
    """No executable is invoked here. Only exact pinned archives are extracted.
    The destination is newly created by the caller inside a private temp directory.
    """
    if not dest.is_dir() or any(dest.iterdir()):
        raise SystemExit("Require an empty private engine directory.")
    root = dest.resolve()
    for name, trusted in ENGINE_ARCHIVES.items():
        path = archive_dir / name
        try:
            fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW | os.O_NONBLOCK)
            with os.fdopen(fd, "rb") as stream:
                info = os.fstat(stream.fileno())
                if not stat.S_ISREG(info.st_mode) or info.st_size <= 0:
                    raise SystemExit("Regular nonempty engine archive required.")
                # Hash a private byte-for-byte copy, then extract that exact
                # copy. A mutable input cannot change between hash and use.
                with tempfile.TemporaryFile(dir=root.parent) as verified:
                    digest = hashlib.sha256()
                    while chunk := stream.read(1024 * 1024):
                        digest.update(chunk)
                        verified.write(chunk)
                    if digest.hexdigest() != trusted:
                        raise SystemExit(f"Engine archive SHA-256 mismatch: {name}")
                    verified.seek(0)
                    with tarfile.open(fileobj=verified, mode="r:gz") as archive:
                        archive.extractall(root, filter="data")
        except (OSError, tarfile.TarError) as exc:
            raise SystemExit(f"Pinned engine archive unavailable or invalid: {name}") from exc
    servers = list(root.rglob("llama-server"))
    if len(servers) != 1 or servers[0].is_symlink() or not servers[0].is_file():
        raise SystemExit("Exact engine executable missing or ambiguous.")
    server = servers[0]
    with server.open("rb") as stream:
        if stream.read(4) != b"\x7fELF" or not os.access(server, os.X_OK):
            raise SystemExit("Expected executable ELF llama-server.")
    libraries = []
    for path in root.rglob("*.so*"):
        target = path.resolve()
        if not target.is_relative_to(root) or not target.is_file() or target.stat().st_size <= 0:
            raise SystemExit("Broken, empty or escaping engine shared library alias.")
        libraries.append(path)
    for prefix in ("libggml-cuda.so", "libcudart.so", "libcublas.so", "libcublasLt.so"):
        if not any(path.name.startswith(prefix) for path in libraries):
            raise SystemExit(f"Required CUDA library missing: {prefix}")
    return server, sorted({str(path.parent) for path in libraries})


def run_temporary_worker(argv, env, seconds):
    """Bound a trusted Linux local process group, never a Kaggle allocation."""
    if not 1 <= seconds <= MAX_WORKER_SECONDS:
        raise SystemExit("Worker budget exceeded before execution.")
    child = subprocess.Popen(argv, env=env, start_new_session=True, stdin=subprocess.DEVNULL)
    try:
        try:
            return child.wait(timeout=seconds)
        except subprocess.TimeoutExpired:
            return 124
    finally:
        try:
            os.killpg(child.pid, signal.SIGKILL)
        except ProcessLookupError:
            pass
        child.wait(timeout=10)


def require_isolated_lab(env):
    if env.get("OLLOBU_GPU_ISOLATED_LAB") != "1":
        raise SystemExit("Require owner-only isolated lab with outbound network disabled.")

def gpu_indexes(value):
    if not re.fullmatch(r"[0-9]+,[0-9]+", value):
        raise argparse.ArgumentTypeError("Two GPU indexes required, e.g. 0,1.")
    result = tuple(int(i) for i in value.split(","))
    if result[0] == result[1]:
        raise argparse.ArgumentTypeError("Two distinct GPUs required.")
    return result

def gpu_inventory():
    binary = shutil.which("nvidia-smi")
    if not binary:
        raise SystemExit("No NVIDIA GPU detected; no installation or download attempted.")
    result = subprocess.run([binary, "--query-gpu=index,uuid,memory.free", "--format=csv,noheader,nounits"],
                            capture_output=True, text=True, check=True, timeout=15)
    out = {}
    for idx, uuid, free in csv.reader(result.stdout.splitlines(), skipinitialspace=True):
        if not re.fullmatch(r"GPU-[A-Fa-f0-9-]+", uuid):
            raise SystemExit("Invalid GPU identity.")
        out[int(idx)] = (uuid, int(free))
    return out

def select_devices(inventory, indexes, minimum, *, single=False):
    count = 1 if single else 2
    if len(indexes) != count or len(set(indexes)) != count or any(i not in inventory for i in indexes):
        raise SystemExit("Explicitly selected distinct visible NVIDIA GPUs required.")
    devices = [inventory[i] for i in indexes]
    threshold = minimum * 2 if single else minimum
    if len({d[0] for d in devices}) != count or any(d[1] < threshold for d in devices):
        raise SystemExit("Insufficient independent free VRAM; refused before loading weights.")
    return devices

def token_and_port():
    token = os.environ.get("OLLOBU_GPU_TOKEN", "")
    port = os.environ.get("OLLOBU_GPU_PORT", "18081")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token) or not re.fullmatch(r"[0-9]{1,5}", port) or not 1024 <= int(port) <= 65535:
        raise SystemExit("Set a strong OLLOBU_GPU_TOKEN and valid OLLOBU_GPU_PORT.")
    return token, int(port)

def check_file(path, expected):
    if not isinstance(expected, str) or not re.fullmatch(r"[a-fA-F0-9]{64}", expected) or not path.is_file():
        raise SystemExit("Local files and trusted SHA-256 for every shard/draft required. No download attempted.")
    with path.open("rb") as stream:
        if stream.read(4) != b"GGUF":
            raise SystemExit("Expected GGUF file header.")
        stream.seek(0)
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != expected.lower():
        raise SystemExit("GGUF checksum mismatch; refused.")

def verify_weights(directory, profile, expected):
    root = directory.resolve()
    if not isinstance(expected, dict) or set(expected) != set(profile["files"]):
        raise SystemExit("SHA-256 manifest must match exactly the listed weight files.")
    paths = []
    for name in profile["files"]:
        candidate = root / name
        path = candidate.resolve()
        if path != candidate or not path.is_relative_to(root):
            raise SystemExit("Symlink or weight path escapes approved directory.")
        check_file(path, expected[name])
        paths.append(path)
    return paths

def build_args(binary, alias, profile, paths, port, key_path, *, single=False):
    args = [binary, "-m", str(paths[0]), "-a", alias, "-c", str(profile["context"]),
            "-np", "1", "-fa", "on", "--jinja", "--host", "127.0.0.1",
            "--port", str(port), "--api-key-file", str(key_path), "-ngl", "999"]
    args += ["--device", "CUDA0", "--split-mode", "none"] if single else ["--device", "CUDA0,CUDA1", "--split-mode", "layer", "--tensor-split", "1,1"]
    idx = profile["draft_file_index"]
    if idx is not None:
        args += ["--model-draft", str(paths[idx])]
    return args + profile["extra_args"]

def validate_runtime(binary, build, env, *, single=False):
    version = subprocess.run([binary, "--version"], env=env, capture_output=True, text=True, check=True, timeout=20)
    if not re.search(r"(?<!\d)" + str(build) + r"(?!\d)", version.stdout + version.stderr):
        raise SystemExit("Unexpected llama.cpp build; use the tested build and verify compatibility.")
    listing = subprocess.run([binary, "--list-devices"], env=env, capture_output=True, text=True, check=True, timeout=30)
    devices = listing.stdout + listing.stderr
    if not all(re.search(r"(?<!\w)" + d + r"\b", devices) for d in (("CUDA0",) if single else ("CUDA0", "CUDA1"))):
        raise SystemExit("llama.cpp must list the selected CUDA devices. CPU-only fallback refused.")

def request(port, token, method, path, body=None):
    if (method, path) not in (("GET", "/v1/models"), ("POST", "/v1/chat/completions")):
        raise SystemExit("Only the two fixed local API paths are allowed.")
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=180)
    try:
        conn.request(method, path, body=json.dumps(body) if body else None,
                     headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status != 200:
            raise SystemExit("Private GPU request failed: HTTP " + str(response.status))
        data = response.read(2_000_001)
        if len(data) > 2_000_000:
            raise SystemExit("Private GPU response too large.")
        return json.loads(data)
    finally:
        conn.close()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["describe", "plan", "verify", "serve", "probe"])
    parser.add_argument("--model", choices=MODELS, required=True)
    parser.add_argument("--weights-dir", type=Path, default=Path("weights"))
    parser.add_argument("--sha256-manifest", type=Path)
    parser.add_argument("--engine-archive-dir", type=Path, help="Local Kaggle-origin copies of both pinned release archives.")
    parser.add_argument("--runtime-seconds", type=worker_seconds, default=900)
    topology = parser.add_mutually_exclusive_group()
    topology.add_argument("--gpus", type=gpu_indexes, default=(0, 1))
    topology.add_argument("--single-gpu", type=int, metavar="INDEX", help="Explicit unqualified single-GPU profile; needs twice the per-device free VRAM threshold.")
    args = parser.parse_args()
    profile = MODELS[args.model]
    if args.action == "describe":
        print(json.dumps({"model": args.model, "profile": profile, "network": "none"}))
        return
    if args.action in ("serve", "probe"):
        require_isolated_lab(os.environ)
    if args.action == "probe":
        token, port = token_and_port()
        listed = request(port, token, "GET", "/v1/models")
        if not any(item.get("id") == args.model for item in listed.get("data", [])):
            raise SystemExit("Expected model not loaded.")
        response = request(port, token, "POST", "/v1/chat/completions", {"model":args.model,"messages":[{"role":"user","content":"Calculate 31 times 12. Reply with only the integer."}],"max_tokens":128,"temperature":0})
        answer = response["choices"][0]["message"].get("content", "").strip()
        print(json.dumps({"model":args.model,"arithmetic_probe":answer == "372","local_only":True}))
        if answer != "372":
            raise SystemExit(2)
        return
    if args.action == "verify":
        if not args.engine_archive_dir or not args.sha256_manifest:
            raise SystemExit("Both pinned engine archives and trusted model SHA-256 manifest required.")
        if profile["engine_build"] != 13710:
            raise SystemExit("No pinned archives for this engine build.")
        with tempfile.TemporaryDirectory(prefix="ollobu-verify-") as work:
            root = Path(work)
            extract_verified_engine(args.engine_archive_dir, root)
            paths = verify_weights(args.weights_dir, profile, json.loads(args.sha256_manifest.read_text()))
            print(json.dumps({"model": args.model, "model_files_verified": len(paths),
                              "engine_archives_verified": len(ENGINE_ARCHIVES), "engine_build_pin": 13710,
                              "engine_executed": False, "gpu_allocated": False, "inference_performed": False}))
        return
    minimum = profile["min_free_mib_each_of_two_gpus"]
    single = args.single_gpu is not None
    indexes = (args.single_gpu,) if single else args.gpus
    if args.action == "plan":
        devices = select_devices(gpu_inventory(), indexes, minimum, single=single)
        print(json.dumps({"model":args.model,"gpu_indexes":indexes,"topology":"single-unqualified" if single else "dual",
                          "free_mib":[d[1] for d in devices],"minimum_mib_each":minimum * 2 if single else minimum,
                          "weights":profile["files"],"network":"none"}))
        return
    # No executable from PATH. Verify fresh copies before even checking GPU devices.
    if not args.engine_archive_dir or not args.sha256_manifest or profile["engine_build"] != 13710:
        raise SystemExit("Pinned build archives and independently trusted model hashes required.")
    started = time.monotonic()
    token, port = token_and_port()
    with tempfile.TemporaryDirectory(prefix="ollobu-gpu-lab-") as work:
        root = Path(work)
        engine = root / "engine"
        engine.mkdir()
        binary, libraries = extract_verified_engine(args.engine_archive_dir, engine)
        paths = verify_weights(args.weights_dir, profile, json.loads(args.sha256_manifest.read_text()))
        if args.runtime_seconds - (time.monotonic() - started) < 55:
            raise SystemExit("Insufficient remaining budget before CUDA runtime checks.")
        devices = select_devices(gpu_inventory(), indexes, minimum, single=single)
        # No inherited API keys, LD_PRELOAD or arbitrary library directories.
        env = {"PATH":"/usr/bin:/bin", "HOME":str(root), "TMPDIR":str(root), "LANG":"C.UTF-8",
               "CUDA_VISIBLE_DEVICES":",".join(d[0] for d in devices), "LD_LIBRARY_PATH":":".join(libraries)}
        validate_runtime(str(binary), profile["engine_build"], env, single=single)
        remaining = int(args.runtime_seconds - (time.monotonic() - started))
        if remaining < 1:
            raise SystemExit("Worker budget exhausted before inference.")
        key_path = root / "key"
        fd = os.open(key_path, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
        with os.fdopen(fd, "w") as key_file:
            key_file.write(token + "\n")
        raise SystemExit(run_temporary_worker(build_args(str(binary), args.model, profile, paths, port, key_path, single=single),
                                              env, remaining))

if __name__ == "__main__":
    main()



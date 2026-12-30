#!/usr/bin/env python3
"""Prepare or start an already-installed private llama-server; no download or allocation."""
import argparse
import csv
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

CATALOG = json.loads(Path(__file__).with_name("ollobu-kaggle-models.json").read_text())
MODELS = CATALOG["text_models"]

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
    parser.add_argument("action", choices=["describe", "plan", "serve", "probe"])
    parser.add_argument("--model", choices=MODELS, required=True)
    parser.add_argument("--weights-dir", type=Path, default=Path("weights"))
    parser.add_argument("--sha256-manifest", type=Path)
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
    minimum = profile["min_free_mib_each_of_two_gpus"]
    single = args.single_gpu is not None
    indexes = (args.single_gpu,) if single else args.gpus
    devices = select_devices(gpu_inventory(), indexes, minimum, single=single)
    print(json.dumps({"model":args.model,"gpu_indexes":indexes,"topology":"single-unqualified" if single else "dual", "free_mib":[d[1] for d in devices],
                      "minimum_mib_each":minimum * 2 if single else minimum,"weights":profile["files"],"network":"none"}))
    if args.action == "plan":
        return
    binary = shutil.which("llama-server")
    if not binary:
        raise SystemExit("Install compatible upstream llama-server first.")
    if not args.sha256_manifest:
        raise SystemExit("Trusted SHA-256 manifest explicitly required.")
    paths = verify_weights(args.weights_dir, profile, json.loads(args.sha256_manifest.read_text()))
    token, port = token_and_port()
    env = dict(os.environ, CUDA_VISIBLE_DEVICES=",".join(d[0] for d in devices))
    env.pop("OLLOBU_GPU_TOKEN", None)
    validate_runtime(binary, profile["engine_build"], env, single=single)
    fd, key_path = tempfile.mkstemp(prefix="ollobu-gpu-key-")
    try:
        with os.fdopen(fd,"w") as key_file:
            key_file.write(token + "\n")
        result = subprocess.run(build_args(binary, args.model, profile, paths, port, key_path, single=single), env=env)
        raise SystemExit(result.returncode)
    finally:
        Path(key_path).unlink(missing_ok=True)

if __name__ == "__main__":
    main()


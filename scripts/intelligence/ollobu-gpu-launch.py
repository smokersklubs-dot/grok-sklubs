#!/usr/bin/env python3
"""Start a private, already-installed llama-server. No download or cloud allocation."""
import argparse
import hashlib
import http.client
import json
import os
from pathlib import Path
import re
import shutil
import subprocess
import tempfile

MODELS = {
    "minicpm5-15b": ("MiniCPM5-15B-A2.5B.Q4_K_M.gguf", 12288, None),
    "gpt-oss-120b": ("gpt-oss-120b-MXFP4.gguf", 71680, "582bd40f6886200101f4c4ed9f25f3fe80cc14c86e9e2b37746cd8904a0c622d"),
    "mistral-5-nano": ("NemoChonk-Nano-95B-A7B-Preview-MXFP4.gguf", 61440, None),
}

def gpu_memory(index):
    binary = shutil.which("nvidia-smi")
    if not binary:
        raise SystemExit("No NVIDIA GPU detected; no installation or download attempted.")
    result = subprocess.run([binary, "--query-gpu=index,memory.free", "--format=csv,noheader,nounits"], capture_output=True, text=True, check=True)
    for line in result.stdout.splitlines():
        device, memory = (part.strip() for part in line.split(","))
        if int(device) == index:
            return int(memory)
    raise SystemExit("Requested GPU not present.")

def token_and_port():
    token = os.environ.get("OLLOBU_GPU_TOKEN", "")
    port = os.environ.get("OLLOBU_GPU_PORT", "18081")
    if not re.fullmatch(r"[A-Za-z0-9_-]{32,128}", token) or not re.fullmatch(r"[0-9]{1,5}", port) or not 1024 <= int(port) <= 65535:
        raise SystemExit("Set a strong OLLOBU_GPU_TOKEN and valid OLLOBU_GPU_PORT.")
    return token, int(port)

def check_file(path, expected):
    if not re.fullmatch(r"[a-fA-F0-9]{64}", expected or "") or not path.is_file():
        raise SystemExit("Local GGUF and trusted SHA-256 required. No download attempted.")
    with path.open("rb") as stream:
        actual = hashlib.file_digest(stream, "sha256").hexdigest()
    if actual != expected.lower():
        raise SystemExit("GGUF checksum mismatch; refused.")

def request(port, token, method, path, body=None):
    conn = http.client.HTTPConnection("127.0.0.1", port, timeout=120)
    try:
        conn.request(method, path, body=json.dumps(body) if body else None, headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
        response = conn.getresponse()
        if response.status != 200:
            raise SystemExit("Private GPU request failed: HTTP " + str(response.status))
        return json.loads(response.read(2_000_000))
    finally:
        conn.close()

def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("action", choices=["plan", "serve", "probe"])
    parser.add_argument("--model", choices=MODELS, required=True)
    parser.add_argument("--weights-dir", type=Path, default=Path("weights"))
    parser.add_argument("--sha256")
    parser.add_argument("--gpu", type=int, default=0)
    args = parser.parse_args()
    name, min_vram, pinned = MODELS[args.model]
    if args.model == "mistral-5-nano" and os.environ.get("OLLOBU_GPU_MISTRAL_LAB_LICENSE") != "1":
        raise SystemExit("Mistral preview license must be reviewed before lab use.")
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
    free = gpu_memory(args.gpu)
    print(json.dumps({"model":args.model,"gpu":args.gpu,"free_mib":free,"minimum_mib":min_vram,"weights":name,"network":"none"}))
    if free < min_vram:
        raise SystemExit("Insufficient free VRAM; refused before loading weights.")
    if args.action == "plan":
        return
    binary = shutil.which("llama-server")
    if not binary:
        raise SystemExit("Install compatible upstream llama-server first.")
    token, port = token_and_port()
    path = (args.weights_dir / name).resolve()
    check_file(path, pinned or args.sha256)
    env = dict(os.environ, CUDA_VISIBLE_DEVICES=str(args.gpu))
    fd, key_path = tempfile.mkstemp(prefix="ollobu-gpu-key-")
    try:
        with os.fdopen(fd,"w") as key_file:
            key_file.write(token + "\n")
        result = subprocess.run([binary, "-m", str(path), "--alias", args.model, "--host", "127.0.0.1", "--port", str(port), "--api-key-file", key_path, "-ngl", "999", "-c", "2048", "-b", "128", "-ub", "128", "-np", "1"], env=env)
        raise SystemExit(result.returncode)
    finally:
        Path(key_path).unlink(missing_ok=True)

if __name__ == "__main__":
    main()

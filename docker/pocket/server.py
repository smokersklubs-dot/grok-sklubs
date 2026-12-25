"""Sklubot Pocket TTS sidecar — our own thin wrapper around Kyutai's pocket-tts binary.

Engine: the official standalone Rust binary (kyutai-labs/pocket-tts releases, MIT code;
each built-in voice keeps its own licence, listed on https://huggingface.co/kyutai/tts-voices).
Voice cloning needs the gated weights: accept the terms at
https://huggingface.co/kyutai/pocket-tts with a Hugging Face account and pass its token as
HF_TOKEN to this container; without it, catalog voices work and cloning answers 503.

Wire shape for our server (voice/pocket.ts, Kokoro-shaped):
  GET  /                       {status, languages: {fr: {ready, port}, ...}}
  GET  /v1/audio/voices        catalog voices (+ clones with their owner tag)
  POST /v1/audio/speech        {input, voice, language, speed?, owner?} -> audio/wav
                               voice = "<voice name>" | "clone:<id>"
  POST /v1/voices/clone        multipart {audio, name, owner} -> {id, name}
  DELETE /v1/voices/clone/{id}?owner=...

One `pocket-tts serve` process per language (the binary fixes its language at startup),
spawned lazily on first use and kept resident, so first-audio latency stays around a second
on CPU. Generation is forwarded to the binary's own /tts endpoint (multipart text +
voice_url, or voice_wav for a clone file).
"""

import json
import os
import subprocess
import threading
import time
import urllib.error
import urllib.request
import uuid
from pathlib import Path

from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

BIN = os.environ.get("POCKET_BIN", "/opt/pocket-tts/pocket-tts")
DATA_DIR = Path(os.environ.get("POCKET_DATA", "/data"))
CLONES_DIR = DATA_DIR / "clones"
REGISTRY_PATH = DATA_DIR / "clones.json"
HF_TOKEN = os.environ.get("HF_TOKEN", "")
BASE_PORT = int(os.environ.get("POCKET_BASE_PORT", "18100"))

app = FastAPI(title="Sklubot Pocket TTS sidecar")
_lock = threading.Lock()
_procs: dict[str, dict] = {}


def _registry() -> dict:
    try:
        return json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
    except Exception:
        return {}


def _save_registry(reg: dict) -> None:
    CLONES_DIR.mkdir(parents=True, exist_ok=True)
    tmp = REGISTRY_PATH.with_suffix(".tmp")
    tmp.write_text(json.dumps(reg, ensure_ascii=False), encoding="utf-8")
    tmp.replace(REGISTRY_PATH)


# Built-in catalog (names from the pocket-tts README catalog; licences per voice on
# https://huggingface.co/kyutai/tts-voices — commercial use must be checked there per voice). Cosette (expresso/) and
# Jean (ears/) are left out on purpose: « Non-commercial use only ». Only the voices of this list are spoken.
CATALOG = [
    {"id": "estelle", "name": "Estelle", "language": "fr", "gender": "female"},
    {"id": "giovanni", "name": "Giovanni", "language": "it", "gender": "male"},
    {"id": "lola", "name": "Lola", "language": "es", "gender": "female"},
    {"id": "juergen", "name": "Juergen", "language": "de", "gender": "male"},
    {"id": "rafael", "name": "Rafael", "language": "pt", "gender": "male"},
    {"id": "daan", "name": "Daan", "language": "nl", "gender": "male"},
    {"id": "alba", "name": "Alba", "language": "en", "gender": "female"},
    {"id": "anna", "name": "Anna", "language": "en", "gender": "female"},
    {"id": "azelma", "name": "Azelma", "language": "en", "gender": "female"},
    {"id": "bill_boerst", "name": "Bill Boerst", "language": "en", "gender": "male"},
    {"id": "caro_davy", "name": "Caro Davy", "language": "en", "gender": "female"},
    {"id": "charles", "name": "Charles", "language": "en", "gender": "male"},
    {"id": "eponine", "name": "Eponine", "language": "en", "gender": "female"},
    {"id": "eve", "name": "Eve", "language": "en", "gender": "female"},
    {"id": "fantine", "name": "Fantine", "language": "en", "gender": "female"},
    {"id": "george", "name": "George", "language": "en", "gender": "male"},
    {"id": "jane", "name": "Jane", "language": "en", "gender": "female"},
    {"id": "javert", "name": "Javert", "language": "en", "gender": "male"},
    {"id": "marius", "name": "Marius", "language": "en", "gender": "male"},
    {"id": "mary", "name": "Mary", "language": "en", "gender": "female"},
    {"id": "michael", "name": "Michael", "language": "en", "gender": "male"},
    {"id": "paul", "name": "Paul", "language": "en", "gender": "male"},
    {"id": "peter_yearsley", "name": "Peter Yearsley", "language": "en", "gender": "male"},
    {"id": "stuart_bell", "name": "Stuart Bell", "language": "en", "gender": "male"},
    {"id": "vera", "name": "Vera", "language": "en", "gender": "female"},
]
LANG_OF_VOICE = {v["id"]: v["language"] for v in CATALOG}
LANG_NAMES = {"fr": "french", "en": "english", "de": "german", "es": "spanish", "it": "italian", "pt": "portuguese", "nl": "dutch"}


def _serve_for(language: str) -> int:
    """Starts (once) the binary's serve process for a language; returns its port."""
    if language not in LANG_NAMES:
        raise HTTPException(400, f"Unsupported language: {language}")
    with _lock:
        cur = _procs.get(language)
        if cur and cur["proc"].poll() is None:
            return cur["port"]
        # Deterministic per-language port from the LANG_NAMES order (stable as long as that
        # order is not reshuffled): the old sum(language) % 200 collided for fr and es (both 216).
        port = BASE_PORT + list(LANG_NAMES).index(language)
        env = dict(os.environ)
        if HF_TOKEN:
            env["HF_TOKEN"] = HF_TOKEN
        proc = subprocess.Popen(
            [BIN, "serve", "--host", "127.0.0.1", "--port", str(port), "--language", LANG_NAMES[language], "--quantize"],
            stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL, env=env,
        )
        _procs[language] = {"proc": proc, "port": port}
    deadline = time.time() + 180
    while time.time() < deadline:
        try:
            with urllib.request.urlopen(f"http://127.0.0.1:{port}/", timeout=3) as r:
                if r.status == 200:
                    return port
        except Exception:
            pass
        if proc.poll() is not None:
            raise HTTPException(503, f"Pocket TTS ({language}) failed to start")
        time.sleep(2)
    raise HTTPException(503, f"Pocket TTS ({language}) is still loading")


@app.on_event("startup")
def _startup() -> None:
    CLONES_DIR.mkdir(parents=True, exist_ok=True)


@app.get("/")
def root():
    langs = {}
    for lang, cur in _procs.items():
        langs[lang] = {"ready": cur["proc"].poll() is None, "port": cur["port"]}
    return {"status": "ready", "binary": Path(BIN).exists(), "cloning": bool(HF_TOKEN), "languages": langs, "clones": len(_registry())}


@app.get("/v1/audio/voices")
def voices():
    out = [{**v, "kind": "catalog"} for v in CATALOG]
    for clone_id, meta in sorted(_registry().items(), key=lambda kv: kv[1].get("created_at", 0)):
        out.append({
            "id": f"clone:{clone_id}", "name": meta.get("name") or clone_id,
            "language": meta.get("language", ""), "gender": "", "kind": "clone", "owner": meta.get("owner", ""),
        })
    return {"voices": out}


def _multipart(fields: dict[str, str], file_field: tuple[str, str, bytes] | None) -> tuple[bytes, str]:
    boundary = f"----sklubot{uuid.uuid4().hex}"
    parts: list[bytes] = []
    for k, v in fields.items():
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"{k}\"\r\n\r\n{v}\r\n".encode())
    if file_field:
        fname, ctype, data = file_field
        parts.append(f"--{boundary}\r\nContent-Disposition: form-data; name=\"voice_wav\"; filename=\"{fname}\"\r\nContent-Type: {ctype}\r\n\r\n".encode() + data + b"\r\n")
    parts.append(f"--{boundary}--\r\n".encode())
    return b"".join(parts), f"multipart/form-data; boundary={boundary}"


@app.post("/v1/audio/speech")
def speech(payload: dict):
    text = str(payload.get("input") or "").strip()
    if not text:
        raise HTTPException(400, "Empty input")
    voice = str(payload.get("voice") or "").strip()
    language = str(payload.get("language") or "").strip()[:8]
    file_field = None
    if voice.startswith("clone:"):
        clone_id = voice[len("clone:"):]
        meta = _registry().get(clone_id)
        if not meta:
            raise HTTPException(404, f"Unknown clone: {clone_id}")
        owner = str(payload.get("owner") or "")
        if owner and meta.get("owner") and meta["owner"] != owner:
            raise HTTPException(403, "This clone belongs to another account")
        if not HF_TOKEN:
            raise HTTPException(503, "Voice cloning needs a Hugging Face token on this sidecar (HF_TOKEN)")
        language = language or meta.get("language") or "en"
        path = CLONES_DIR / f"{clone_id}.wav"
        if not path.exists():
            raise HTTPException(404, f"Unknown clone: {clone_id}")
        file_field = (path.name, "audio/wav", path.read_bytes())
        fields = {"text": text}
    else:
        if voice not in LANG_OF_VOICE:
            raise HTTPException(400, "Unknown voice")
        language = language or LANG_OF_VOICE[voice]
        fields = {"text": text, "voice_url": voice}
    port = _serve_for(language)
    body, ctype = _multipart(fields, file_field)
    req = urllib.request.Request(f"http://127.0.0.1:{port}/tts", data=body, headers={"Content-Type": ctype}, method="POST")
    started = time.time()
    try:
        with urllib.request.urlopen(req, timeout=300) as r:
            wav = r.read()
    except urllib.error.HTTPError as e:
        raise HTTPException(502, f"Pocket TTS answered {e.code}") from e
    except Exception as e:
        raise HTTPException(502, f"Pocket TTS unreachable: {type(e).__name__}") from e
    if len(wav) < 100:
        raise HTTPException(502, "Pocket TTS: empty answer")
    return Response(wav, media_type="audio/wav", headers={"X-Generation-Ms": str(int((time.time() - started) * 1000))})


@app.post("/v1/voices/clone")
async def create_clone(audio: UploadFile = File(...), name: str = Form(""), owner: str = Form(""), language: str = Form("en")):
    if not HF_TOKEN:
        raise HTTPException(503, "Voice cloning needs a Hugging Face token on this sidecar (HF_TOKEN): accept the terms at huggingface.co/kyutai/pocket-tts first")
    data = await audio.read()
    if not data:
        raise HTTPException(400, "Empty audio file")
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(400, "Reference audio is too large (25 MB at most)")
    CLONES_DIR.mkdir(parents=True, exist_ok=True)
    clone_id = uuid.uuid4().hex[:16]
    (CLONES_DIR / f"{clone_id}.wav").write_bytes(data)
    reg = _registry()
    reg[clone_id] = {"name": (name or "Clone")[:120], "owner": owner[:120], "language": (language or "en")[:8], "created_at": int(time.time() * 1000)}
    _save_registry(reg)
    return {"id": clone_id, "name": reg[clone_id]["name"], "owner": owner}


@app.delete("/v1/voices/clone/{clone_id}")
def delete_clone(clone_id: str, owner: str = ""):
    reg = _registry()
    meta = reg.get(clone_id)
    if not meta:
        raise HTTPException(404, f"Unknown clone: {clone_id}")
    if owner and meta.get("owner") and meta["owner"] != owner:
        raise HTTPException(403, "This clone belongs to another account")
    (CLONES_DIR / f"{clone_id}.wav").unlink(missing_ok=True)
    del reg[clone_id]
    _save_registry(reg)
    return {"deleted": clone_id}

"""Sklubot OmniVoice sidecar — our own thin HTTP wrapper around the OmniVoice TTS library.

Engine: `omnivoice` on PyPI, the inference code of https://github.com/k2-fsa/OmniVoice
(Apache-2.0), weights k2-fsa/OmniVoice (see NOTICE.md in this folder for the full
provenance). This file is Sklubot code: it only calls the library's public API
(`OmniVoice.from_pretrained`, `model.generate`, `model.create_voice_clone_prompt`,
`VoiceClonePrompt.load`) and exposes the same small HTTP shape the server already
uses for Kokoro-FastAPI (`voice/omnivoice.ts` mirrors `voice/kokoro.ts`):

  GET  /                     liveness/readiness probe ({status, model_loaded, sample_rate})
  GET  /v1/audio/voices      design presets + registered clones
  POST /v1/audio/speech      {input, voice, speed?, owner?} -> audio/wav
                               voice = "design:<instruct>" | "clone:<id>" | "" (auto)
  POST /v1/voices/clone      multipart {audio, name, owner, text?} -> {id, ...}
  DELETE /v1/voices/clone/{id}?owner=... 

Generation is serialized (one model, CPU): concurrent calls queue on a lock instead
of oversubscribing the machine. Clones are stored as saved VoiceClonePrompt files
under $OMNIVOICE_DATA/clones plus a small JSON registry (owner-checked here too).
"""

import io
import json
import os
import subprocess
import threading
import time
import uuid
import wave
from pathlib import Path

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import Response

MODEL_ID = os.environ.get("OMNIVOICE_MODEL_ID", "k2-fsa/OmniVoice")
DATA_DIR = Path(os.environ.get("OMNIVOICE_DATA", "/data"))
NUM_STEP = int(os.environ.get("OMNIVOICE_NUM_STEP", "16"))
ASR_MODEL = os.environ.get("OMNIVOICE_ASR_MODEL", "openai/whisper-small")
SAMPLE_RATE = 24000

CLONES_DIR = DATA_DIR / "clones"
REGISTRY_PATH = DATA_DIR / "clones.json"

app = FastAPI(title="Sklubot OmniVoice sidecar")
_model = None
_model_error: str | None = None
_load_lock = threading.Lock()
_gen_lock = threading.Lock()
_prompts: dict[str, object] = {}


def _load_model() -> None:
    global _model, _model_error
    with _load_lock:
        if _model is not None:
            return
    try:
        import torch
        from omnivoice import OmniVoice

        threads = int(os.environ.get("OMNIVOICE_THREADS", "0") or 0)
        if threads > 0:
            torch.set_num_threads(threads)
        _model = OmniVoice.from_pretrained(
            MODEL_ID,
            device_map="cpu",
            dtype=torch.float32,
            asr_model_name=ASR_MODEL,
            asr_device="cpu",
        )
    except Exception as exc:  # surfaced on / so the app can say the engine is down
        _model_error = f"{type(exc).__name__}: {exc}"[:300]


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


def _prompt_for(clone_id: str):
    if clone_id in _prompts:
        return _prompts[clone_id]
    from omnivoice import VoiceClonePrompt

    path = CLONES_DIR / f"{clone_id}.pt"
    if not path.exists():
        raise HTTPException(404, f"Unknown clone: {clone_id}")
    prompt = VoiceClonePrompt.load(str(path))
    _prompts[clone_id] = prompt
    return prompt


# Voice-design presets (OmniVoice `instruct` attributes: gender, age, pitch, style, accent —
# trained on English/Chinese, see k2-fsa/OmniVoice docs/voice-design.md).
DESIGN_PRESETS = [
    {"instruct": "female, young adult, british accent", "name": "Young British woman", "gender": "female"},
    {"instruct": "male, young adult, british accent", "name": "Young British man", "gender": "male"},
    {"instruct": "female, middle-aged, american accent", "name": "American woman (middle-aged)", "gender": "female"},
    {"instruct": "male, middle-aged, american accent", "name": "American man (middle-aged)", "gender": "male"},
    {"instruct": "female, elderly, american accent", "name": "Elderly American woman", "gender": "female"},
    {"instruct": "male, low pitch, british accent", "name": "Deep British man", "gender": "male"},
    {"instruct": "female, high pitch, american accent", "name": "Bright American woman", "gender": "female"},
    {"instruct": "female, whisper, british accent", "name": "Soft whisper", "gender": "female"},
]


@app.on_event("startup")
def _startup() -> None:
    CLONES_DIR.mkdir(parents=True, exist_ok=True)
    threading.Thread(target=_load_model, daemon=True).start()


@app.get("/")
def root():
    return {
        "status": "ready" if _model is not None else ("error" if _model_error else "loading"),
        "model_loaded": _model is not None,
        "model_error": _model_error,
        "sample_rate": SAMPLE_RATE,
        "clones": len(_registry()),
    }


@app.get("/v1/audio/voices")
def voices():
    out = [
        {"id": f"design:{p['instruct']}", "name": p["name"], "gender": p["gender"], "language": "", "kind": "design"}
        for p in DESIGN_PRESETS
    ]
    for clone_id, meta in sorted(_registry().items(), key=lambda kv: kv[1].get("created_at", 0)):
        out.append({
            "id": f"clone:{clone_id}",
            "name": meta.get("name") or clone_id,
            "gender": "",
            "language": "",
            "kind": "clone",
            "owner": meta.get("owner", ""),
        })
    return {"voices": out}


def _wav_bytes(samples: np.ndarray) -> bytes:
    pcm = np.clip(np.asarray(samples, dtype=np.float32).reshape(-1), -1.0, 1.0)
    raw = (pcm * 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as w:
        w.setnchannels(1)
        w.setsampwidth(2)
        w.setframerate(SAMPLE_RATE)
        w.writeframes(raw)
    return buf.getvalue()


@app.post("/v1/audio/speech")
def speech(payload: dict):
    if _model is None:
        raise HTTPException(503, "Model is still loading" if not _model_error else f"Model failed to load: {_model_error}")
    text = str(payload.get("input") or "").strip()
    if not text:
        raise HTTPException(400, "Empty input")
    voice = str(payload.get("voice") or "").strip()
    speed = payload.get("speed")
    kwargs: dict = {"text": text, "num_step": NUM_STEP}
    if isinstance(speed, (int, float)) and speed > 0:
        kwargs["speed"] = float(speed)
    if voice.startswith("clone:"):
        clone_id = voice[len("clone:"):]
        meta = _registry().get(clone_id)
        if not meta:
            raise HTTPException(404, f"Unknown clone: {clone_id}")
        owner = str(payload.get("owner") or "")
        if owner and meta.get("owner") and meta["owner"] != owner:
            raise HTTPException(403, "This clone belongs to another account")
        kwargs["voice_clone_prompt"] = _prompt_for(clone_id)
    elif voice.startswith("design:"):
        kwargs["instruct"] = voice[len("design:"):]
    elif voice:
        kwargs["instruct"] = voice
    started = time.time()
    try:
        with _gen_lock:
            audio = _model.generate(**kwargs)
    except ValueError as exc:  # e.g. an unsupported design instruct item
        raise HTTPException(400, str(exc)[:400]) from exc
    first = np.asarray(audio[0], dtype=np.float32) if isinstance(audio, (list, tuple)) else np.asarray(audio, dtype=np.float32)
    return Response(
        _wav_bytes(first),
        media_type="audio/wav",
        headers={"X-Sample-Rate": str(SAMPLE_RATE), "X-Generation-Ms": str(int((time.time() - started) * 1000))},
    )


def _normalize_ref(src: Path) -> tuple[Path, bool]:
    """Voice preparation (internal tool, same chain as the bots' voice_prep): trim silence at both ends,
    high-pass rumble, single-pass loudnorm — a clone reference at a consistent level clones cleaner.
    Falls back to the original file when ffmpeg is unavailable or fails."""
    dst = src.with_suffix(".clean.wav")
    try:
        r = subprocess.run(
            ["ffmpeg", "-y", "-hide_banner", "-loglevel", "error", "-i", str(src),
             "-af", "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse,"
                    "silenceremove=start_periods=1:start_threshold=-50dB:start_silence=0.1,areverse,"
                    "highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11,alimiter=limit=0.95",
             "-ar", "24000", "-ac", "1", str(dst)],
            capture_output=True, timeout=180, check=False,
        )
        if r.returncode == 0 and dst.exists() and dst.stat().st_size > 1000:
            return dst, True
    except Exception:
        pass
    return src, False


@app.post("/v1/voices/clone")
async def create_clone(audio: UploadFile = File(...), name: str = Form(""), owner: str = Form(""), text: str = Form("")):
    if _model is None:
        raise HTTPException(503, "Model is still loading" if not _model_error else f"Model failed to load: {_model_error}")
    data = await audio.read()
    if not data:
        raise HTTPException(400, "Empty audio file")
    if len(data) > 25 * 1024 * 1024:
        raise HTTPException(400, "Reference audio is too large (25 MB at most)")
    CLONES_DIR.mkdir(parents=True, exist_ok=True)
    clone_id = uuid.uuid4().hex[:16]
    ref_path = CLONES_DIR / f"{clone_id}.ref"
    ref_path.write_bytes(data)
    cleaned, normalized = _normalize_ref(ref_path)
    try:
        with _gen_lock:
            prompt = _model.create_voice_clone_prompt(ref_audio=str(cleaned), ref_text=text.strip() or None)
        prompt.save(str(CLONES_DIR / f"{clone_id}.pt"))
    finally:
        ref_path.unlink(missing_ok=True)
        if normalized:
            cleaned.unlink(missing_ok=True)
    _prompts[clone_id] = prompt
    reg = _registry()
    reg[clone_id] = {"name": (name or "Clone")[:120], "owner": owner[:120], "created_at": int(time.time() * 1000), "has_text": bool(text.strip()), "normalized": normalized}
    _save_registry(reg)
    return {"id": clone_id, "name": reg[clone_id]["name"], "owner": owner, "normalized": normalized}


@app.delete("/v1/voices/clone/{clone_id}")
def delete_clone(clone_id: str, owner: str = ""):
    reg = _registry()
    meta = reg.get(clone_id)
    if not meta:
        raise HTTPException(404, f"Unknown clone: {clone_id}")
    if owner and meta.get("owner") and meta["owner"] != owner:
        raise HTTPException(403, "This clone belongs to another account")
    (CLONES_DIR / f"{clone_id}.pt").unlink(missing_ok=True)
    _prompts.pop(clone_id, None)
    del reg[clone_id]
    _save_registry(reg)
    return {"deleted": clone_id}

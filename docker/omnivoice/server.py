"""SKLUBOT's optional OmniVoice laboratory adapter, not a streaming/commercial engine.

Weights: CC-BY-NC; see NOTICE.md. No model or ASR is downloaded by this process.
Run ONE uvicorn worker / replica per data directory. Every /v1 endpoint requires
the internal bearer secret and an owner; health exposes no tenant information.
The upstream generate API returns a complete waveform. One heavy operation may
run at a time; overload is rejected instead of building an unbounded queue.
"""

import asyncio
import hmac
import io
import json
import logging
import math
import os
import re
import subprocess
import tempfile
import threading
import time
import uuid
import wave
from collections import OrderedDict
from pathlib import Path

import numpy as np
from fastapi import FastAPI, File, Form, HTTPException, UploadFile
from fastapi.responses import JSONResponse, Response

MODEL_ID = "k2-fsa/OmniVoice"
MODEL_PATH = Path(os.environ.get("OMNIVOICE_MODEL_PATH", "/models/omnivoice"))
DATA_DIR = Path(os.environ.get("OMNIVOICE_DATA", "/data"))
CLONES_DIR = DATA_DIR / "clones"
REGISTRY_PATH = DATA_DIR / "clones.json"
API_KEY = os.environ.get("OMNIVOICE_API_KEY", "")
NONCOMMERCIAL_LAB = os.environ.get("OMNIVOICE_NONCOMMERCIAL_LAB", "0") == "1"
SAMPLE_RATE = 24000
MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_JSON_BYTES = 16 * 1024
MAX_TEXT_CHARS = 1000
MAX_TRANSCRIPT_CHARS = 2000
MIN_REF_SECONDS = 2
MAX_REF_SECONDS = 30
MAX_OUTPUT_SECONDS = 90
MAX_PROMPT_BYTES = 16 * 1024 * 1024
MAX_CLONES_PER_OWNER = 20
MAX_CLONES_TOTAL = 200
MAX_CACHED_PROMPTS = 16
MAX_HTTP_REQUESTS = 8
BODY_TIMEOUT_SECONDS = 20
JOB_TIMEOUT_SECONDS = 180
NUM_STEP = max(4, min(32, int(os.environ.get("OMNIVOICE_NUM_STEP", "16"))))
THREADS = max(1, min(4, int(os.environ.get("OMNIVOICE_THREADS", "2"))))
OWNER_RE = re.compile(r"[A-Za-z0-9_-]{1,120}\Z")
CLONE_RE = re.compile(r"[0-9a-f]{16}\Z")
logger = logging.getLogger("sklubot.omnivoice")

_model = None
_model_error = None
_load_lock = threading.Lock()
_job_lock = threading.Lock()
_registry_lock = threading.RLock()
_prompts: OrderedDict[str, object] = OrderedDict()


class RequestBoundary:
    """Authenticate and cap raw bytes BEFORE JSON/multipart parsing, including chunked bodies."""

    def __init__(self, app):
        self.app = app
        self.active = 0

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        if scope["path"] == "/" and scope["method"] == "GET":
            return await self.app(scope, receive, send)
        headers = dict(scope.get("headers", []))
        expected = ("Bearer " + API_KEY).encode()
        if len(API_KEY) < 32:
            return await JSONResponse({"detail": "Internal authentication is not configured"}, 503)(scope, receive, send)
        if not hmac.compare_digest(headers.get(b"authorization", b""), expected):
            return await JSONResponse({"detail": "Unauthorized"}, 401)(scope, receive, send)
        if self.active >= MAX_HTTP_REQUESTS:
            return await JSONResponse({"detail": "Too many requests"}, 429, headers={"Retry-After": "2"})(scope, receive, send)
        self.active += 1
        try:
            if scope["method"] == "POST":
                limit = MAX_AUDIO_BYTES + MAX_JSON_BYTES if scope["path"] == "/v1/voices/clone" else MAX_JSON_BYTES
                length = headers.get(b"content-length")
                if length is not None:
                    try:
                        if int(length) < 0 or int(length) > limit:
                            raise ValueError()
                    except ValueError:
                        return await JSONResponse({"detail": "Request body is too large or invalid"}, 413)(scope, receive, send)

                async def bounded_body():
                    body = bytearray()
                    while True:
                        message = await receive()
                        if message["type"] == "http.disconnect":
                            return None
                        chunk = message.get("body", b"")
                        if len(body) + len(chunk) > limit:
                            raise OverflowError()
                        body.extend(chunk)
                        if not message.get("more_body", False):
                            return bytes(body)

                try:
                    body = await asyncio.wait_for(bounded_body(), BODY_TIMEOUT_SECONDS)
                except OverflowError:
                    return await JSONResponse({"detail": "Request body is too large"}, 413)(scope, receive, send)
                except TimeoutError:
                    return await JSONResponse({"detail": "Request upload timed out"}, 408)(scope, receive, send)
                if body is None:
                    return
                consumed = False

                async def replay():
                    nonlocal consumed
                    if not consumed:
                        consumed = True
                        return {"type": "http.request", "body": body, "more_body": False}
                    return await receive()

                return await self.app(scope, replay, send)
            return await self.app(scope, receive, send)
        finally:
            self.active -= 1


app = FastAPI(title="SKLUBOT OmniVoice laboratory", docs_url=None, redoc_url=None, openapi_url=None)
app.add_middleware(RequestBoundary)


def _owner(value: str) -> str:
    if not isinstance(value, str) or not OWNER_RE.fullmatch(value):
        raise HTTPException(400, "A valid owner is required")
    return value


def _bounded_text(value, label: str, maximum: int, required: bool = True) -> str:
    if not isinstance(value, str) or len(value) > maximum or any(ord(c) < 32 and c not in "\n\r\t" for c in value):
        raise HTTPException(400, f"Invalid {label} (at most {maximum} characters)")
    value = value.strip()
    if required and not value:
        raise HTTPException(400, f"{label} is required")
    return value


def _load_model() -> None:
    global _model, _model_error
    with _load_lock:
        if _model is not None:
            return
        if os.environ.get("OMNIVOICE", "0") != "1" or os.environ.get("VOICE_LOCAL", "1") == "0":
            _model_error = "engine_disabled"
            return
        if not NONCOMMERCIAL_LAB:
            _model_error = "noncommercial_lab_disabled"
            return
        if len(API_KEY) < 32:
            _model_error = "authentication_not_configured"
            return
        # A local, operator-provisioned snapshot including the audio tokenizer is
        # required. This also prevents upstream's fallback tokenizer download.
        if not MODEL_PATH.is_absolute() or not (MODEL_PATH / "config.json").is_file() or not (MODEL_PATH / "audio_tokenizer" / "config.json").is_file():
            _model_error = "local_model_snapshot_missing"
            return
        try:
            os.environ["HF_HUB_OFFLINE"] = "1"
            os.environ["TRANSFORMERS_OFFLINE"] = "1"
            import torch
            from omnivoice import OmniVoice

            torch.set_num_threads(THREADS)
            _model = OmniVoice.from_pretrained(
                str(MODEL_PATH), device_map="cpu", dtype=torch.float32,
                local_files_only=True, use_safetensors=True, load_asr=False,
            )
            _model_error = None
        except Exception:
            _model_error = "local_model_load_failed"
            logger.exception("Local OmniVoice model could not be loaded")


@app.on_event("startup")
def _startup() -> None:
    CLONES_DIR.mkdir(parents=True, exist_ok=True, mode=0o700)
    threading.Thread(target=_load_model, daemon=True).start()


CAPABILITIES = {
    "batch": True, "streaming": False, "cloning": True, "voice_design": True,
    "auto_transcription": False, "device": "cpu", "commercial_use": False,
    "model_license": "CC-BY-NC", "max_audio_bytes": MAX_AUDIO_BYTES,
    "max_text_chars": MAX_TEXT_CHARS, "min_reference_seconds": MIN_REF_SECONDS,
    "max_reference_seconds": MAX_REF_SECONDS, "consent_required": True,
    "transcript_required": True, "sample_rate": SAMPLE_RATE,
}


@app.get("/")
def root():
    return {
        "status": "ready" if _model is not None else ("disabled" if not NONCOMMERCIAL_LAB else "error" if _model_error else "loading"),
        "model_loaded": _model is not None, "model_error": _model_error,
        "sample_rate": SAMPLE_RATE, "busy": _job_lock.locked(),
        "capabilities": CAPABILITIES,
    }


def _registry() -> dict:
    with _registry_lock:
        try:
            if not REGISTRY_PATH.exists():
                return {}
            if REGISTRY_PATH.stat().st_size > 1024 * 1024:
                raise ValueError("Oversized registry")
            reg = json.loads(REGISTRY_PATH.read_text(encoding="utf-8"))
            if not isinstance(reg, dict) or len(reg) > MAX_CLONES_TOTAL or any(not CLONE_RE.fullmatch(k) or not isinstance(v, dict) for k, v in reg.items()):
                raise ValueError("Invalid registry")
            return reg
        except (OSError, ValueError, TypeError) as exc:
            # Never replace unreadable/corrupt ownership records with an empty registry.
            raise HTTPException(503, "Voice registry unavailable") from exc


def _save_registry(reg: dict) -> None:
    """Caller holds the registry lock for the entire read/modify/write transaction."""
    DATA_DIR.mkdir(parents=True, exist_ok=True, mode=0o700)
    fd, filename = tempfile.mkstemp(prefix=".clones-", suffix=".json", dir=DATA_DIR)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as out:
            json.dump(reg, out, ensure_ascii=False)
            out.flush()
            os.fsync(out.fileno())
        os.replace(filename, REGISTRY_PATH)
        dirfd = os.open(DATA_DIR, os.O_RDONLY)
        try:
            os.fsync(dirfd)
        finally:
            os.close(dirfd)
    finally:
        Path(filename).unlink(missing_ok=True)


def _owned_clone(reg: dict, clone_id: str, owner: str) -> dict:
    meta = reg.get(clone_id) if CLONE_RE.fullmatch(clone_id) else None
    if not meta or not isinstance(meta.get("owner"), str) or not meta["owner"] or meta["owner"] != owner:
        # Old ownerless entries are inaccessible, never shared across tenants.
        raise HTTPException(404, "Unknown voice clone")
    return meta


def _cache_prompt(clone_id, prompt):
    _prompts[clone_id] = prompt
    _prompts.move_to_end(clone_id)
    while len(_prompts) > MAX_CACHED_PROMPTS:
        _prompts.popitem(last=False)


def _prompt_for(clone_id: str):
    # Called only while holding the job slot, after an ownership check.
    if clone_id in _prompts:
        _prompts.move_to_end(clone_id)
        return _prompts[clone_id]
    path = CLONES_DIR / f"{clone_id}.pt"
    if not path.is_file() or path.is_symlink() or path.stat().st_size > MAX_PROMPT_BYTES:
        raise HTTPException(404, "Unknown voice clone")
    from omnivoice import VoiceClonePrompt

    prompt = VoiceClonePrompt.load(str(path))
    _cache_prompt(clone_id, prompt)
    return prompt


# English accent attributes only affect English. These are instructions, not
# guaranteed persistent speaker identities; a saved reference clone is reusable.
DESIGN_PRESETS = [
    {"instruct": "female, young adult", "name": "Feminine — young adult", "gender": "female"},
    {"instruct": "male, young adult", "name": "Masculine — young adult", "gender": "male"},
    {"instruct": "female, middle-aged", "name": "Feminine — middle-aged", "gender": "female"},
    {"instruct": "male, middle-aged", "name": "Masculine — middle-aged", "gender": "male"},
    {"instruct": "female, elderly", "name": "Feminine — elderly", "gender": "female"},
    {"instruct": "male, low pitch", "name": "Masculine — low pitch", "gender": "male"},
    {"instruct": "female, high pitch", "name": "Feminine — high pitch", "gender": "female"},
    {"instruct": "female, whisper", "name": "Feminine — whisper", "gender": "female"},
]


@app.get("/v1/audio/voices")
def voices(owner: str = ""):
    owner = _owner(owner)
    out = [{"id": f"design:{p['instruct']}", "name": p["name"], "gender": p["gender"], "language": "", "kind": "design"} for p in DESIGN_PRESETS]
    for clone_id, meta in _registry().items():
        if meta.get("owner") == owner:
            out.append({"id": f"clone:{clone_id}", "name": meta.get("name") or clone_id,
                        "gender": "", "language": "", "kind": "clone", "owner": owner})
    return {"voices": out, "capabilities": CAPABILITIES}


async def _exclusive(operation):
    if not _job_lock.acquire(blocking=False):
        raise HTTPException(429, "Voice engine is busy; retry later", headers={"Retry-After": "2"})

    def run():
        try:
            return operation()
        finally:
            _job_lock.release()

    task = asyncio.create_task(asyncio.to_thread(run))

    def consume_result(done):
        if not done.cancelled():
            done.exception()

    try:
        return await asyncio.wait_for(asyncio.shield(task), JOB_TIMEOUT_SECONDS)
    except TimeoutError as exc:
        # Python cannot interrupt an in-flight PyTorch kernel. Keep the slot held
        # until the worker finishes, even after timeout/disconnection. A stuck
        # kernel requires restarting this optional sidecar, never spawning more.
        task.add_done_callback(consume_result)
        raise HTTPException(504, "Voice operation timed out; engine remains busy until it finishes") from exc
    except asyncio.CancelledError:
        task.add_done_callback(consume_result)
        raise


def _require_model():
    if _model is None:
        raise HTTPException(503, "Laboratory model is unavailable")


def _wav_bytes(samples: np.ndarray) -> bytes:
    pcm = np.asarray(samples, dtype=np.float32)
    if pcm.ndim != 1 or not 0 < pcm.size <= SAMPLE_RATE * MAX_OUTPUT_SECONDS or not np.isfinite(pcm).all():
        raise HTTPException(502, "Invalid or oversized generated waveform")
    raw = (np.clip(pcm, -1.0, 1.0) * 32767).astype("<i2").tobytes()
    buf = io.BytesIO()
    with wave.open(buf, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(SAMPLE_RATE)
        out.writeframes(raw)
    return buf.getvalue()


@app.post("/v1/audio/speech")
async def speech(payload: dict):
    _require_model()
    owner = _owner(payload.get("owner", ""))
    text = _bounded_text(payload.get("input", ""), "input", MAX_TEXT_CHARS)
    voice = _bounded_text(payload.get("voice", ""), "voice", 167, required=False)
    speed = payload.get("speed", 1.0)
    if isinstance(speed, bool) or not isinstance(speed, (int, float)) or not math.isfinite(speed) or not 0.5 <= speed <= 3:
        raise HTTPException(400, "speed must be between 0.5 and 3")
    language = payload.get("language")
    if language is not None and (not isinstance(language, str) or not re.fullmatch(r"[A-Za-z][A-Za-z -]{0,39}", language)):
        raise HTTPException(400, "Invalid language")
    if voice and not (voice.startswith("clone:") and CLONE_RE.fullmatch(voice[6:]) or voice.startswith("design:") and 0 < len(voice[7:]) <= 160 and ".." not in voice):
        raise HTTPException(400, "Invalid voice identifier")
    started = time.monotonic()

    def generate():
        kwargs = {"text": text, "num_step": NUM_STEP, "speed": float(speed)}
        if language:
            kwargs["language"] = language
        if voice.startswith("clone:"):
            with _registry_lock:
                _owned_clone(_registry(), voice[6:], owner)
                kwargs["voice_clone_prompt"] = _prompt_for(voice[6:])
        elif voice.startswith("design:"):
            kwargs["instruct"] = voice[7:]
        try:
            audio = _model.generate(**kwargs)
        except ValueError as exc:
            raise HTTPException(400, "Unsupported voice design or synthesis input") from exc
        first = audio[0] if isinstance(audio, (list, tuple)) and audio else audio
        return _wav_bytes(first)

    result = await _exclusive(generate)
    return Response(result, media_type="audio/wav", headers={
        "X-Sample-Rate": str(SAMPLE_RATE), "X-Audio-Mode": "batch",
        "X-Generation-Ms": str(int((time.monotonic() - started) * 1000)),
    })


def _audio_format(data: bytes) -> str:
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "wav"
    if data.startswith(b"fLaC"):
        return "flac"
    if data.startswith(b"OggS"):
        return "ogg"
    if data.startswith(b"ID3") or len(data) >= 2 and data[0] == 255 and data[1] & 0xE0 == 0xE0:
        return "mp3"
    if data.startswith(b"\x1aE\xdf\xa3"):
        return "matroska"
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return "mov"
    raise HTTPException(415, "Use WAV, FLAC, MP3, Ogg, WebM or M4A audio")


def _ffmpeg_pcm(data: bytes, input_args: list[str], filters: str | None = None) -> bytes:
    # A forced audio/container demuxer plus pipe-only protocols: no URL, playlist,
    # filesystem reference or user-selected filename is ever opened by FFmpeg.
    args = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error", "-xerror", "-max_alloc", "33554432",
            "-threads", "1", "-filter_threads", "1", "-protocol_whitelist", "pipe", *input_args,
            "-i", "pipe:0", "-map", "0:a:0", "-vn", "-sn", "-dn", "-t", str(MAX_REF_SECONDS + 1)]
    if filters:
        args += ["-af", filters]
    args += ["-ar", str(SAMPLE_RATE), "-ac", "1", "-f", "s16le", "pipe:1"]
    try:
        result = subprocess.run(args, input=data, capture_output=True, timeout=20, check=False)
    except (OSError, subprocess.TimeoutExpired) as exc:
        raise HTTPException(422, "Reference audio could not be decoded within the limit") from exc
    if result.returncode or not result.stdout or len(result.stdout) > (MAX_REF_SECONDS + 1) * SAMPLE_RATE * 2 + 4096:
        raise HTTPException(422, "Invalid reference audio; export a standalone WAV if needed")
    return result.stdout


def _normalize_ref(data: bytes) -> np.ndarray:
    pcm = _ffmpeg_pcm(data, ["-f", _audio_format(data)])
    duration = len(pcm) / (SAMPLE_RATE * 2)
    if not MIN_REF_SECONDS <= duration <= MAX_REF_SECONDS:
        raise HTTPException(400, f"Reference audio must last {MIN_REF_SECONDS}–{MAX_REF_SECONDS} seconds")
    pcm = _ffmpeg_pcm(pcm, ["-f", "s16le", "-ar", str(SAMPLE_RATE), "-ac", "1"],
                      "highpass=f=80,loudnorm=I=-16:TP=-1.5:LRA=11,alimiter=limit=0.95")
    samples = np.frombuffer(pcm, dtype="<i2").astype(np.float32) / 32768
    if len(samples) > MAX_REF_SECONDS * SAMPLE_RATE or float(np.max(np.abs(samples))) < 0.001:
        raise HTTPException(400, "Reference audio has no usable signal or is too long")
    return samples


@app.post("/v1/voices/clone")
async def create_clone(audio: UploadFile = File(...), name: str = Form(""), owner: str = Form(""), text: str = Form(""), consent: str = Form("")):
    try:
        _require_model()
        owner = _owner(owner)
        name = _bounded_text(name or "Clone", "name", 120)
        text = _bounded_text(text, "reference transcript", MAX_TRANSCRIPT_CHARS)
        if consent != "true":
            raise HTTPException(400, "Explicit voice rights/consent confirmation is required")
        data = bytearray()
        while chunk := await audio.read(64 * 1024):
            if len(data) + len(chunk) > MAX_AUDIO_BYTES:
                raise HTTPException(413, "Reference audio exceeds 10 MiB")
            data.extend(chunk)
        if not data:
            raise HTTPException(400, "Empty reference audio")
    finally:
        await audio.close()

    def clone():
        with _registry_lock:
            reg = _registry()
            if len(reg) >= MAX_CLONES_TOTAL or sum(meta.get("owner") == owner for meta in reg.values()) >= MAX_CLONES_PER_OWNER:
                raise HTTPException(409, "Voice clone storage quota reached")
        samples = _normalize_ref(bytes(data))
        # Non-empty text is mandatory: create_voice_clone_prompt(None) otherwise
        # loads Whisper on-the-fly in upstream OmniVoice, which is not permitted.
        prompt = _model.create_voice_clone_prompt(ref_audio=(samples, SAMPLE_RATE), ref_text=text)
        clone_id = uuid.uuid4().hex[:16]
        CLONES_DIR.mkdir(parents=True, exist_ok=True, mode=0o700)
        path = CLONES_DIR / f"{clone_id}.pt"
        tmp = CLONES_DIR / f".{clone_id}.pt"
        try:
            prompt.save(str(tmp))
            os.chmod(tmp, 0o600)
            if tmp.stat().st_size > MAX_PROMPT_BYTES:
                raise HTTPException(422, "Voice prompt exceeds storage limit")
            os.replace(tmp, path)
            meta = {"name": name, "owner": owner, "created_at": int(time.time() * 1000),
                    "has_text": True, "normalized": True, "consent_at": int(time.time() * 1000),
                    "reference_seconds": round(len(samples) / SAMPLE_RATE, 3)}
            with _registry_lock:
                reg = _registry()
                reg[clone_id] = meta
                _save_registry(reg)
            _cache_prompt(clone_id, prompt)
        except Exception:
            path.unlink(missing_ok=True)
            raise
        finally:
            tmp.unlink(missing_ok=True)
        return {"id": clone_id, "name": name, "owner": owner, "normalized": True}

    return await _exclusive(clone)


@app.delete("/v1/voices/clone/{clone_id}")
async def delete_clone(clone_id: str, owner: str = ""):
    owner = _owner(owner)

    def delete():
        with _registry_lock:
            reg = _registry()
            _owned_clone(reg, clone_id, owner)
            _prompts.pop(clone_id, None)
            (CLONES_DIR / f"{clone_id}.pt").unlink(missing_ok=True)
            del reg[clone_id]
            _save_registry(reg)
        return {"deleted": True}

    return await _exclusive(delete)

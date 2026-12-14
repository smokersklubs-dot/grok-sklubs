"""Private native Pocket TTS worker. No model or voice downloads at runtime.

The ASGI boundary is deliberately importable with the Python standard library.
Pocket/Torch/PyYAML are loaded only after the explicit local startup checks.
See NOTICE.md for the model access gate, licenses and qualification limits.
"""

from __future__ import annotations

import array
import asyncio
import contextlib
import datetime as dt
import email.policy
import fcntl
import hashlib
import hmac
import importlib.metadata
import importlib
import io
import json
import math
import os
from pathlib import Path
import queue
import re
import secrets
import shutil
import socket
import struct
import subprocess
import sys
import tempfile
import threading
import time
import types
from collections import OrderedDict
from dataclasses import dataclass
from email.parser import BytesParser
from urllib.parse import parse_qs
import wave


SAMPLE_RATE = 24_000
MAX_AUDIO_BYTES = 10 * 1024 * 1024
MAX_FORM_BYTES = MAX_AUDIO_BYTES + 32 * 1024
MAX_JSON_BYTES = 16 * 1024
MIN_REF_SECONDS = 2
MAX_REF_SECONDS = 30
MAX_PREPARED_BYTES = MAX_REF_SECONDS * SAMPLE_RATE * 2 + 44
MAX_CLONES_PER_OWNER = 100
MAX_CLONES_TOTAL = 1000
MAX_REGISTRY_BYTES = 12 * 1024 * 1024
MAX_STORAGE_BYTES = MAX_CLONES_TOTAL * (MAX_AUDIO_BYTES + MAX_PREPARED_BYTES + 16 * 1024)
MAX_CACHE_ENTRIES = 8
MAX_CACHE_BYTES = 256 * 1024 * 1024
MAX_PRESETS = 64
MAX_HTTP_REQUESTS = 8
MAX_OUTPUT_BYTES = 120 * SAMPLE_RATE * 2
MAX_NATIVE_CHUNK_FRAMES = SAMPLE_RATE * 10
PCM_CHUNK_BYTES = 8192
QUEUE_CHUNKS = 4
GENERATION_TIMEOUT = 60.0
UPLOAD_TIMEOUT = 20.0
OWNER_RE = re.compile(r"u-[a-f0-9]{32}\Z")
CLONE_RE = re.compile(r"[a-f0-9]{16}\Z")
PRESET_RE = re.compile(r"[a-z0-9][a-z0-9_-]{0,63}\Z")
SHA_RE = re.compile(r"[a-f0-9]{64}\Z")
LANGUAGE_RE = re.compile(r"[a-z]{2}(?:-[a-z]{2})?\Z")
PINNED_POCKET_VERSION = "4.0.1"
PINNED_TTS_SOURCE_SHA256 = "e76f622aa734eec9ffd806f136b70a7f028abf0cc7b5fc51e948e853d37e879d"


class WorkerError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status
        self.message = message


class ClientGone(Exception):
    pass


def bounded_text(value, label: str, limit: int) -> str:
    if not isinstance(value, str) or not value.strip() or len(value) > limit or "\0" in value:
        raise WorkerError(400, f"Invalid {label}")
    return value.strip()


def owner_tag(value) -> str:
    if not isinstance(value, str) or not OWNER_RE.fullmatch(value):
        raise WorkerError(400, "Invalid owner")
    return value


def unique_json(raw: bytes):
    def pairs(items):
        result = {}
        for key, value in items:
            if key in result:
                raise ValueError("Duplicate JSON key")
            result[key] = value
        return result

    def invalid_constant(_):
        raise ValueError("Non-finite JSON value")

    return json.loads(raw, object_pairs_hook=pairs, parse_constant=invalid_constant)


def wav_bytes(pcm: bytes) -> bytes:
    if not pcm or len(pcm) % 2 or len(pcm) > MAX_OUTPUT_BYTES:
        raise WorkerError(422, "Invalid audio output")
    return (b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt "
            + struct.pack("<IHHIIHH", 16, 1, 1, SAMPLE_RATE, SAMPLE_RATE * 2, 2, 16)
            + b"data" + struct.pack("<I", len(pcm)) + pcm)


def sync_directory(path: Path) -> None:
    fd = os.open(path, os.O_RDONLY | os.O_DIRECTORY)
    try:
        os.fsync(fd)
    finally:
        os.close(fd)


def audio_format(data: bytes) -> str:
    if data[:4] == b"RIFF" and data[8:12] == b"WAVE":
        return "wav"
    if data.startswith(b"fLaC"):
        return "flac"
    if data.startswith(b"OggS"):
        return "ogg"
    if data.startswith(b"ID3") or (len(data) >= 2 and data[0] == 255 and data[1] & 0xE0 == 0xE0):
        return "mp3"
    if data.startswith(b"\x1aE\xdf\xa3"):
        return "matroska"
    if len(data) >= 12 and data[4:8] == b"ftyp":
        return "mov"
    raise WorkerError(415, "Use standalone WAV, FLAC, MP3, Ogg, WebM or M4A audio")


def prepare_reference(data: bytes) -> bytes:
    """Decode only a sniffed demuxer over pipes; never open a client path/URL.

    A 31-second output ceiling detects/rejects references longer than 30 seconds.
    It does not silently truncate them into an accepted reference. stderr goes
    to DEVNULL so a hostile file cannot inflate the diagnostic buffer.
    """
    if not data or len(data) > MAX_AUDIO_BYTES:
        raise WorkerError(413, "Reference audio must be at most 10 MiB")
    args = ["ffmpeg", "-nostdin", "-hide_banner", "-loglevel", "error",
            "-max_alloc", "33554432", "-threads", "1", "-filter_threads", "1",
            "-protocol_whitelist", "pipe", "-f", audio_format(data), "-i", "pipe:0",
            "-map", "0:a:0", "-vn", "-sn", "-dn", "-t", str(MAX_REF_SECONDS + 1),
            "-ar", str(SAMPLE_RATE), "-ac", "1", "-f", "s16le", "pipe:1"]
    try:
        result = subprocess.run(args, input=data, stdout=subprocess.PIPE,
                                stderr=subprocess.DEVNULL, timeout=20, check=False)
    except (OSError, subprocess.TimeoutExpired):
        raise WorkerError(422, "Reference audio could not be decoded within the limit") from None
    pcm = result.stdout
    if result.returncode or not pcm or len(pcm) % 2:
        raise WorkerError(422, "Invalid reference audio")
    if not MIN_REF_SECONDS * SAMPLE_RATE * 2 <= len(pcm) <= MAX_REF_SECONDS * SAMPLE_RATE * 2:
        raise WorkerError(400, "Reference audio must last 2–30 seconds")
    samples = array.array("h")
    samples.frombytes(pcm)
    if sys.byteorder != "little":
        samples.byteswap()
    if max(abs(x) for x in samples) < 33:
        raise WorkerError(400, "Reference audio has no usable signal")
    # Preserve the signal's timbre/prosody; resampling is preparation, not training.
    return wav_bytes(pcm)


def validate_prepared_wav(data: bytes) -> None:
    if len(data) > MAX_PREPARED_BYTES or len(data) < 44 or data[:4] != b"RIFF" or data[8:12] != b"WAVE":
        raise WorkerError(503, "Invalid prepared voice audio")
    if struct.unpack_from("<I", data, 4)[0] + 8 != len(data):
        raise WorkerError(503, "Invalid prepared voice audio")
    try:
        with wave.open(io.BytesIO(data), "rb") as wav:
            if (wav.getframerate() != SAMPLE_RATE or wav.getnchannels() != 1 or wav.getsampwidth() != 2
                    or wav.getcomptype() != "NONE" or not MIN_REF_SECONDS * SAMPLE_RATE <= wav.getnframes() <= MAX_REF_SECONDS * SAMPLE_RATE):
                raise ValueError("Invalid format")
            if len(wav.readframes(wav.getnframes())) != wav.getnframes() * 2:
                raise ValueError("Truncated audio")
    except (ValueError, EOFError, wave.Error):
        raise WorkerError(503, "Invalid prepared voice audio") from None


def pcm16(chunk) -> bytes:
    """Bound and convert each upstream chunk, without accumulating the utterance."""
    if hasattr(chunk, "numel"):
        count = int(chunk.numel())
        if count > MAX_NATIVE_CHUNK_FRAMES:
            raise WorkerError(502, "Oversized native audio chunk")
        shape = tuple(chunk.shape)
        if len(shape) > 2 or (len(shape) == 2 and shape[0] != 1):
            raise WorkerError(502, "Native audio must be mono")
        values = chunk.detach().cpu().float().reshape(-1).tolist()
    else:
        if not isinstance(chunk, (list, tuple, array.array)) or len(chunk) > MAX_NATIVE_CHUNK_FRAMES:
            raise WorkerError(502, "Invalid native audio chunk")
        values = chunk
    result = array.array("h")
    for value in values:
        value = float(value)
        if not math.isfinite(value):
            raise WorkerError(502, "Invalid native audio samples")
        result.append(max(-32768, min(32767, round(value * 32768))))
    if sys.byteorder != "little":
        result.byteswap()
    return result.tobytes()


def local_file(path, root: Path, *, suffixes=()) -> Path:
    if not isinstance(path, str) or not path or "://" in path or not Path(path).is_absolute():
        raise WorkerError(503, "Model and catalogue paths must be absolute local files")
    candidate = Path(path)
    try:
        resolved = candidate.resolve(strict=True)
        resolved.relative_to(root.resolve(strict=True))
        if not resolved.is_file() or candidate.is_symlink() or (suffixes and resolved.suffix not in suffixes):
            raise ValueError("Invalid file")
    except (OSError, ValueError):
        raise WorkerError(503, "Missing or invalid local model/catalogue file") from None
    return resolved


def require_readonly(path: Path) -> None:
    if not os.statvfs(path).f_flag & os.ST_RDONLY:
        raise WorkerError(503, "Model and catalogue mounts must be read-only")


def validate_local_config(path: Path, root: Path) -> Path:
    """Reject downloader defaults before importing/initialising the model."""
    config = local_file(str(path), root, suffixes=(".yaml", ".yml"))
    require_readonly(config)
    if config.stat().st_size > 64 * 1024:
        raise WorkerError(503, "Model configuration is too large")
    import yaml

    raw = config.read_text("utf-8")
    try:
        if any(isinstance(token, (yaml.tokens.AliasToken, yaml.tokens.AnchorToken)) for token in yaml.scan(raw)):
            raise ValueError("YAML aliases are not accepted")
        data = yaml.safe_load(raw)
        if not isinstance(data, dict):
            raise ValueError("Invalid configuration")
        # A missing cloning bundle must never select an automatic HF fallback.
        if "weights_path_without_voice_cloning" not in data or data["weights_path_without_voice_cloning"] is not None:
            raise ValueError("Disable the no-cloning fallback explicitly")
        if not isinstance(data.get("weights_path"), str):
            raise ValueError("A local complete cloning bundle is required")
        lookup = data["flow_lm"]["lookup_table"]
        if not isinstance(lookup.get("tokenizer_path"), str):
            raise ValueError("A local tokenizer is required")
        if data["mimi"]["sample_rate"] != SAMPLE_RATE or data["mimi"]["channels"] != 1:
            raise ValueError("Only mono 24 kHz configurations are accepted")

        def walk(value, key=""):
            if isinstance(value, dict):
                for child_key, child in value.items():
                    if not isinstance(child_key, str):
                        raise ValueError("Invalid configuration key")
                    walk(child, child_key)
            elif isinstance(value, list):
                for child in value:
                    walk(child, key)
            elif isinstance(value, str):
                if "://" in value:
                    raise ValueError("Remote references are forbidden")
                if key.endswith("_path"):
                    extensions = (".safetensors",) if "weights" in key else (".json", ".model")
                    file = local_file(value, root, suffixes=extensions)
                    require_readonly(file)
            elif value is not None and key.endswith("_path"):
                raise ValueError("Invalid path")

        walk(data)
    except (KeyError, TypeError, ValueError, yaml.YAMLError):
        raise WorkerError(503, "Invalid offline Pocket YAML configuration") from None
    return config


def install_offline_guard() -> None:
    """Deny outbound sockets; HTTP listening/accepting remains available.

    Compose also confines this worker to the existing internal voice network.
    This guard supplements local path validation and HF's offline settings.
    """
    def audit(event, args):
        if event in {"socket.connect", "socket.sendto"} and args:
            if getattr(args[0], "family", None) in {socket.AF_INET, socket.AF_INET6}:
                raise PermissionError("Pocket worker outbound network is disabled")
    sys.addaudithook(audit)


@dataclass(frozen=True)
class Settings:
    enabled: bool = False
    api_key: str = ""
    data: Path = Path("/data")
    models_dir: Path = Path("/models/pocket")
    model_config: Path = Path("/models/pocket/config.yaml")
    presets_dir: Path = Path("/presets")
    presets_file: str = ""
    language: str = "fr"
    threads: int = 2

    @classmethod
    def from_env(cls):
        try:
            threads = min(8, max(1, int(os.environ.get("POCKET_THREADS", "2"))))
        except ValueError:
            threads = 2
        return cls(
            enabled=os.environ.get("POCKET_ENABLED", "0") == "1" and os.environ.get("VOICE_LOCAL", "1") != "0",
            api_key=os.environ.get("POCKET_API_KEY", ""), data=Path(os.environ.get("POCKET_DATA", "/data")),
            models_dir=Path(os.environ.get("POCKET_MODELS_DIR", "/models/pocket")),
            model_config=Path(os.environ.get("POCKET_MODEL_CONFIG", "/models/pocket/config.yaml")),
            presets_dir=Path(os.environ.get("POCKET_PRESETS_DIR", "/presets")),
            presets_file=os.environ.get("POCKET_PRESETS_FILE", ""),
            language=os.environ.get("POCKET_LANGUAGE", "fr"), threads=threads,
        )


def load_model(settings: Settings):
    config = validate_local_config(settings.model_config, settings.models_dir)
    for key in ("HF_HUB_OFFLINE", "TRANSFORMERS_OFFLINE", "HF_DATASETS_OFFLINE", "HF_HUB_DISABLE_TELEMETRY", "DO_NOT_TRACK"):
        os.environ[key] = "1"
    os.environ["POCKET_TTS_SAVE_WEIGHTS"] = "0"
    install_offline_guard()
    if importlib.metadata.version("pocket-tts") != PINNED_POCKET_VERSION:
        raise WorkerError(503, "Unexpected Pocket package version")
    import torch
    from pocket_tts import TTSModel

    native_module = importlib.import_module("pocket_tts.models.tts_model")
    if hashlib.sha256(Path(native_module.__file__).read_bytes()).hexdigest() != PINNED_TTS_SOURCE_SHA256:
        raise WorkerError(503, "Pocket source version differs from the qualified streaming adapter")

    if torch.version.cuda is not None:
        raise WorkerError(503, "A CPU-only Torch build is required")
    torch.set_num_threads(settings.threads)
    # Exact upstream API: pass config, never language/default config/checkpoint.
    model = TTSModel.load_model(config=str(config), quantize=False)
    if getattr(model, "sample_rate", None) != SAMPLE_RATE or not getattr(model, "has_voice_cloning", False):
        raise WorkerError(503, "Pocket model must support cloning and mono 24 kHz output")
    if not callable(getattr(model, "generate_audio_stream", None)) or any(p.device.type != "cpu" for p in model.parameters()):
        raise WorkerError(503, "Unsupported Pocket model capabilities")
    model.eval()
    # 4.0.1 uses unbounded module-local queues and two background threads.
    # Bind only that module's queue/thread factories; do not change stdlib globals,
    # generation math, the public API or any model weights.
    model._native_runtime = NativeRuntime(native_module)
    return model


class StopAwareQueue(queue.Queue):
    def __init__(self, stop, deadline, maxsize=8, on_error=None):
        super().__init__(maxsize=maxsize)
        self.stop_event = stop
        self.deadline = deadline
        self.on_error = on_error

    def put(self, item, block=True, timeout=None):
        # Upstream control messages are None (latents) or error/done tuples.
        control = item is None or (isinstance(item, tuple) and item and item[0] in {"done", "error"})
        if isinstance(item, tuple) and item and item[0] == "error":
            # Upstream joins its decoder BEFORE raising a generation error. Stop
            # producers now so that join cannot wait behind a full result queue.
            self.stop_event.set()
            if self.on_error is not None:
                self.on_error()
            while True:
                try:
                    self.get_nowait()
                except queue.Empty:
                    break
        while True:
            if time.monotonic() >= self.deadline:
                self.stop_event.set()
            if self.stop_event.is_set() and not control:
                return
            try:
                return super().put(item, block=False)
            except queue.Full:
                if self.stop_event.is_set() and control:
                    # Completion must not deadlock behind cancelled audio, even if
                    # a decoder failed. The client will never receive these samples.
                    with contextlib.suppress(queue.Empty):
                        self.get_nowait()
                elif not block:
                    raise
                else:
                    time.sleep(0.01)


class NativeSession:
    def __init__(self, stop, deadline):
        self.stop = stop
        self.deadline = deadline
        self.queues = []
        self.threads = []
        self.failed = threading.Event()

    def cancel(self):
        self.stop.set()
        # For this pinned source every first queue in a pair carries latents.
        # This also releases a decoder if text preparation failed before the
        # generation thread could start. Join below covers in-flight native work.
        for channel in self.queues[::2]:
            channel.put(None)

    def join(self):
        for thread in self.threads:
            if thread.ident is not None and thread is not threading.current_thread():
                thread.join()


class NativeRuntime:
    """Version-checked queue/thread adapter for Pocket's public streaming API."""
    def __init__(self, module=None):
        self.local = threading.local()
        self.queue_proxy = types.SimpleNamespace(Queue=self.new_queue, Empty=queue.Empty, Full=queue.Full)
        self.thread_proxy = types.SimpleNamespace(Thread=self.new_thread, Event=threading.Event)
        if module is not None:
            module.queue = self.queue_proxy
            module.threading = self.thread_proxy

    def current(self):
        session = getattr(self.local, "session", None)
        if session is None:
            raise RuntimeError("Native streaming must run inside its bounded session")
        return session

    def new_queue(self, maxsize=0):
        session = self.current()
        channel = StopAwareQueue(session.stop, session.deadline, min(maxsize, 8) if maxsize > 0 else 8,
                                 on_error=session.failed.set)
        session.queues.append(channel)
        return channel

    def new_thread(self, *args, **kwargs):
        session = self.current()
        thread = threading.Thread(*args, **kwargs)
        session.threads.append(thread)
        return thread

    @contextlib.contextmanager
    def session(self, stop, deadline):
        current = NativeSession(stop, deadline)
        self.local.session = current
        try:
            yield current
        finally:
            current.cancel()
            current.join()
            del self.local.session


def state_bytes(value, seen=None) -> int:
    seen = set() if seen is None else seen
    if id(value) in seen:
        return 0
    seen.add(id(value))
    if hasattr(value, "numel") and hasattr(value, "element_size"):
        return int(value.numel()) * int(value.element_size()) + sys.getsizeof(value)
    size = sys.getsizeof(value)
    if isinstance(value, dict):
        size += sum(state_bytes(k, seen) + state_bytes(v, seen) for k, v in value.items())
    elif isinstance(value, (list, tuple)):
        size += sum(state_bytes(v, seen) for v in value)
    return size


class StateCache:
    def __init__(self, max_entries=MAX_CACHE_ENTRIES, max_bytes=MAX_CACHE_BYTES):
        self.items = OrderedDict()
        self.bytes = 0
        self.max_entries = max_entries
        self.max_bytes = max_bytes
        self.lock = threading.RLock()

    def get(self, key):
        with self.lock:
            if key not in self.items:
                return None
            self.items.move_to_end(key)
            return self.items[key][0]

    def remove(self, key):
        with self.lock:
            item = self.items.pop(key, None)
            if item is not None:
                self.bytes -= item[1]

    def put(self, key, value):
        size = state_bytes(value)
        with self.lock:
            self.remove(key)
            if size > self.max_bytes:
                return
            while self.items and (len(self.items) >= self.max_entries or self.bytes + size > self.max_bytes):
                _, (_, removed) = self.items.popitem(last=False)
                self.bytes -= removed
            self.items[key] = (value, size)
            self.bytes += size


class VoiceStore:
    """One private volume, an atomic registry and a cross-process writer lease."""
    def __init__(self, data: Path):
        self.root = data.resolve()
        self.root.mkdir(mode=0o700, parents=True, exist_ok=True)
        os.chmod(self.root, 0o700)
        self.clones = self.root / "clones"
        if self.clones.is_symlink():
            raise WorkerError(503, "Invalid private voice volume")
        self.clones.mkdir(mode=0o700, exist_ok=True)
        os.chmod(self.clones, 0o700)
        self.path = self.root / "registry.json"
        self.lock = threading.RLock()
        self.lease = os.fdopen(os.open(self.root / ".worker.lock", os.O_RDWR | os.O_CREAT | os.O_NOFOLLOW, 0o600), "a+b")
        try:
            fcntl.flock(self.lease, fcntl.LOCK_EX | fcntl.LOCK_NB)
        except OSError:
            self.lease.close()
            raise WorkerError(503, "The private volume already has an active worker") from None
        try:
            self.records = self._read()
            self._recover()
        except Exception:
            self.close()
            raise

    def close(self):
        if not self.lease.closed:
            fcntl.flock(self.lease, fcntl.LOCK_UN)
            self.lease.close()

    def _read(self):
        if not self.path.exists():
            return {}
        try:
            if self.path.is_symlink() or self.path.stat().st_size > MAX_REGISTRY_BYTES:
                raise ValueError("Invalid registry")
            records = unique_json(self.path.read_bytes())
            if not isinstance(records, dict) or len(records) > MAX_CLONES_TOTAL:
                raise ValueError("Invalid registry")
            totals = {}
            total_bytes = 0
            for clone_id, meta in records.items():
                if not CLONE_RE.fullmatch(clone_id) or not isinstance(meta, dict):
                    raise ValueError("Invalid registry")
                owner = owner_tag(meta.get("owner"))
                bounded_text(meta.get("name"), "name", 120)
                bounded_text(meta.get("text"), "reference transcript", 2000)
                if (meta.get("consent") is not True or not SHA_RE.fullmatch(meta.get("source_sha256", ""))
                        or not SHA_RE.fullmatch(meta.get("prepared_sha256", ""))
                        or not isinstance(meta.get("created_at"), str)
                        or not LANGUAGE_RE.fullmatch(meta.get("language", ""))
                        or type(meta.get("source_bytes")) is not int or not 1 <= meta["source_bytes"] <= MAX_AUDIO_BYTES
                        or type(meta.get("prepared_bytes")) is not int or not 44 <= meta["prepared_bytes"] <= MAX_PREPARED_BYTES):
                    raise ValueError("Invalid registry")
                totals[owner] = totals.get(owner, 0) + 1
                total_bytes += meta["source_bytes"] + meta["prepared_bytes"] + 16 * 1024
            if max(totals.values(), default=0) > MAX_CLONES_PER_OWNER or total_bytes > MAX_STORAGE_BYTES:
                raise ValueError("Registry quota exceeded")
            return records
        except (OSError, TypeError, ValueError, WorkerError):
            # Never overwrite a damaged registry with an empty registry.
            raise WorkerError(503, "Private voice registry requires repair") from None

    def _recover(self):
        temporary_registries = list(self.root.glob(".registry-*"))
        if len(temporary_registries) > 32:
            raise WorkerError(503, "Private voice storage requires repair")
        for path in temporary_registries:
            if path.is_symlink() or not path.is_file() or path.stat().st_size > MAX_REGISTRY_BYTES:
                raise WorkerError(503, "Private voice storage requires repair")
            path.unlink()
        children = list(self.clones.iterdir())
        if len(children) > MAX_CLONES_TOTAL + 2:
            raise WorkerError(503, "Private voice storage requires repair")
        for path in children:
            if path.is_symlink() or not path.is_dir():
                raise WorkerError(503, "Private voice storage requires repair")
            if CLONE_RE.fullmatch(path.name):
                if path.name not in self.records:
                    shutil.rmtree(path)
            elif re.fullmatch(r"\.new-[a-f0-9]{16}", path.name):
                shutil.rmtree(path)
            else:
                raise WorkerError(503, "Private voice storage requires repair")
        for clone_id, meta in self.records.items():
            directory = self.clones / clone_id
            for filename, size in (("source.audio", meta["source_bytes"]), ("prepared.wav", meta["prepared_bytes"])):
                path = directory / filename
                if path.is_symlink() or not path.is_file() or path.stat().st_size != size:
                    raise WorkerError(503, "Private voice storage requires repair")

    def _save(self, records):
        raw = json.dumps(records, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        if len(raw) > MAX_REGISTRY_BYTES:
            raise WorkerError(409, "Voice metadata storage quota reached")
        temporary = None
        try:
            with tempfile.NamedTemporaryFile(dir=self.root, prefix=".registry-", delete=False) as file:
                temporary = Path(file.name)
                os.chmod(temporary, 0o600)
                file.write(raw)
                file.flush()
                os.fsync(file.fileno())
            os.replace(temporary, self.path)
            # os.replace is the commit point. If durability sync fails afterwards,
            # keep memory aligned with disk and retain referenced audio for repair.
            self.records = records
            sync_directory(self.root)
        finally:
            if temporary is not None:
                temporary.unlink(missing_ok=True)

    def check_quota(self, owner, extra_bytes=MAX_AUDIO_BYTES + MAX_PREPARED_BYTES + 16 * 1024):
        with self.lock:
            used = sum(m["source_bytes"] + m["prepared_bytes"] + 16 * 1024 for m in self.records.values())
            if (len(self.records) >= MAX_CLONES_TOTAL
                    or sum(m["owner"] == owner for m in self.records.values()) >= MAX_CLONES_PER_OWNER
                    or used + extra_bytes > MAX_STORAGE_BYTES):
                raise WorkerError(409, "Voice clone storage quota reached")
            if shutil.disk_usage(self.root).free < extra_bytes + MAX_REGISTRY_BYTES * 2:
                raise WorkerError(507, "Insufficient private voice storage")

    def create(self, owner, name, text, source, prepared, language):
        with self.lock:
            self.check_quota(owner, len(source) + len(prepared) + 16 * 1024)
            clone_id = secrets.token_hex(8)
            if clone_id in self.records or (self.clones / clone_id).exists():
                raise WorkerError(503, "Unable to allocate a voice identifier")
            meta = {"owner": owner, "name": name, "text": text, "consent": True,
                    "created_at": dt.datetime.now(dt.timezone.utc).isoformat(), "language": language,
                    "source_sha256": hashlib.sha256(source).hexdigest(), "source_bytes": len(source),
                    "prepared_sha256": hashlib.sha256(prepared).hexdigest(), "prepared_bytes": len(prepared),
                    "preparation": "ffmpeg-pipe-to-pcm16-mono-24000-v1"}
            temporary = self.clones / f".new-{clone_id}"
            destination = self.clones / clone_id
            temporary.mkdir(mode=0o700)
            try:
                for filename, contents in (("source.audio", source), ("prepared.wav", prepared)):
                    fd = os.open(temporary / filename, os.O_WRONLY | os.O_CREAT | os.O_EXCL, 0o600)
                    with os.fdopen(fd, "wb") as file:
                        file.write(contents)
                        file.flush()
                        os.fsync(file.fileno())
                os.replace(temporary, destination)
                sync_directory(destination)
                sync_directory(self.clones)
                self._save({**self.records, clone_id: meta})
            except Exception:
                shutil.rmtree(temporary, ignore_errors=True)
                if clone_id not in self.records:
                    shutil.rmtree(destination, ignore_errors=True)
                raise
            return clone_id

    def voice(self, clone_id, owner):
        if not CLONE_RE.fullmatch(clone_id):
            raise WorkerError(400, "Invalid clone identifier")
        with self.lock:
            meta = self.records.get(clone_id)
            if meta is None or meta["owner"] != owner:
                raise WorkerError(404, "Voice not found")
            return dict(meta), self.clones / clone_id / "prepared.wav"

    def list(self, owner):
        with self.lock:
            return [{"id": f"clone:{clone_id}", "name": meta["name"], "kind": "clone", "owner": owner,
                     "language": meta["language"], "gender": ""}
                    for clone_id, meta in self.records.items() if meta["owner"] == owner]

    def delete(self, clone_id, owner):
        with self.lock:
            self.voice(clone_id, owner)
            records = dict(self.records)
            del records[clone_id]
            self._save(records)
            # On an interrupted removal, startup removes the now-unreferenced directory.
            shutil.rmtree(self.clones / clone_id)
            sync_directory(self.clones)


def read_presets(settings: Settings):
    if not settings.presets_file:
        return {}
    path = local_file(settings.presets_file, settings.presets_dir, suffixes=(".json",))
    require_readonly(path)
    if path.stat().st_size > 256 * 1024:
        raise WorkerError(503, "Preset catalogue is too large")
    try:
        document = unique_json(path.read_bytes())
        entries = document["voices"]
        if not isinstance(entries, list) or len(entries) > MAX_PRESETS:
            raise ValueError("Invalid catalogue")
        presets = {}
        for entry in entries:
            preset_id = entry["id"]
            if not isinstance(preset_id, str) or not PRESET_RE.fullmatch(preset_id) or preset_id in presets:
                raise ValueError("Invalid preset")
            name = bounded_text(entry.get("name"), "preset name", 120)
            bounded_text(entry.get("text"), "preset transcript", 2000)
            bounded_text(entry.get("rights"), "preset rights provenance", 1000)
            if entry.get("consent") is not True or entry.get("language") != settings.language:
                raise ValueError("Invalid preset rights/language")
            if entry.get("gender", "") not in {"female", "male", ""}:
                raise ValueError("Invalid preset gender")
            audio = local_file(entry["path"], settings.presets_dir, suffixes=(".wav",))
            require_readonly(audio)
            if audio.stat().st_size > MAX_PREPARED_BYTES:
                raise ValueError("Invalid preset audio")
            data = audio.read_bytes()
            validate_prepared_wav(data)
            digest = hashlib.sha256(data).hexdigest()
            if entry.get("source_sha256") != digest:
                raise ValueError("Preset provenance hash mismatch")
            presets[preset_id] = {"id": f"preset:{preset_id}", "name": name, "kind": "preset",
                                  "language": settings.language, "gender": entry.get("gender", ""),
                                  "path": audio, "sha256": digest}
        return presets
    except (KeyError, TypeError, ValueError, OSError):
        raise WorkerError(503, "Invalid private preset catalogue") from None


class StreamJob:
    def __init__(self, worker, path: Path, digest: str, cache_key: str, text: str):
        self.worker = worker
        self.path = path
        self.digest = digest
        self.cache_key = cache_key
        self.text = text
        self.queue = queue.Queue(maxsize=QUEUE_CHUNKS)
        self.stop = threading.Event()
        self.cancelled = threading.Event()
        self.done = threading.Event()
        self.error = None
        self.deadline = time.monotonic() + GENERATION_TIMEOUT
        self.thread = threading.Thread(target=self._produce, daemon=True, name="pocket-audio")

    def start(self):
        self.thread.start()

    def cancel(self):
        self.cancelled.set()
        self.stop.set()

    def _check(self):
        if time.monotonic() >= self.deadline:
            raise WorkerError(504, "Voice generation timed out")

    def _produce(self):
        iterator = None
        produced = 0
        runtime = getattr(self.worker.model, "_native_runtime", NativeRuntime())
        native = runtime.session(self.stop, self.deadline)
        session = native.__enter__()
        try:
            state = self.worker.reference_state(self.path, self.digest, self.cache_key)
            if self.stop.is_set():
                return
            self._check()
            # Real upstream incremental generator. Never call generate_audio/slice a whole WAV.
            iterator = iter(self.worker.model.generate_audio_stream(state, self.text, copy_state=True, stop=self.stop))
            while not self.stop.is_set():
                self._check()
                try:
                    samples = next(iterator)
                except StopIteration:
                    break
                if self.stop.is_set():
                    break
                self._check()
                pcm = pcm16(samples)
                produced += len(pcm)
                if produced > MAX_OUTPUT_BYTES:
                    raise WorkerError(502, "Voice output duration limit exceeded")
                for offset in range(0, len(pcm), PCM_CHUNK_BYTES):
                    while not self.stop.is_set():
                        self._check()
                        try:
                            self.queue.put(pcm[offset:offset + PCM_CHUNK_BYTES], timeout=0.05)
                            break
                        except queue.Full:
                            continue
                    if self.stop.is_set():
                        break
            if not produced and not self.stop.is_set():
                raise WorkerError(502, "Voice model returned no audio")
        except WorkerError as exc:
            self.error = exc
        except Exception:
            self.error = WorkerError(502, "Native voice generation failed")
        finally:
            # Signal the upstream generators, unblock decoder control messages and
            # drain the native iterator without emitting any more network audio.
            # Closing without draining would skip upstream's decoder join in 4.0.1.
            session.cancel()
            if iterator is not None:
                try:
                    for _ in iterator:
                        pass
                except Exception:
                    if self.error is None:
                        self.error = WorkerError(502, "Native voice generation failed")
                with contextlib.suppress(Exception):
                    iterator.close()
            try:
                native.__exit__(None, None, None)
                if session.failed.is_set():
                    self.error = WorkerError(502, "Native voice generation failed")
            except Exception:
                self.error = WorkerError(502, "Native voice shutdown failed")
            finally:
                self.worker.job_lock.release()
                self.done.set()

    async def next_chunk(self):
        while True:
            if self.cancelled.is_set():
                raise ClientGone()
            self._check()
            try:
                return self.queue.get_nowait()
            except queue.Empty:
                if self.done.is_set():
                    if self.error:
                        raise self.error
                    return None
                await asyncio.sleep(0.01)


class Worker:
    def __init__(self, settings: Settings):
        self.settings = settings
        self.model = None
        self.store = None
        self.presets = {}
        self.cache = StateCache()
        self.job_lock = threading.Lock()
        self.status = "disabled" if not settings.enabled else "loading"
        self.error = None
        self.active_job = None

    def start(self):
        if not self.settings.enabled:
            return
        try:
            if len(self.settings.api_key) < 32:
                raise WorkerError(503, "POCKET_API_KEY must contain at least 32 characters")
            if not LANGUAGE_RE.fullmatch(self.settings.language):
                raise WorkerError(503, "Invalid configured language")
            self.presets = read_presets(self.settings)
            self.store = VoiceStore(self.settings.data)
            self.model = load_model(self.settings)
            self.status = "ready"
        except Exception as exc:
            self.error = exc.message if isinstance(exc, WorkerError) else "Pocket startup failed; check local model provisioning"
            self.status = "error"
            self.model = None
            if self.store:
                self.store.close()
                self.store = None

    def health(self):
        return {"ready": self.status == "ready", "status": self.status, "error": self.error,
                "capabilities": {"streaming": True, "cloning": True, "voice_design": False,
                                 "training": False, "sample_rate": SAMPLE_RATE, "audio_format": "s16le-mono",
                                 "language": self.settings.language, "max_active_jobs": 1,
                                 "max_clones_per_owner": MAX_CLONES_PER_OWNER}}

    def require_ready(self):
        if self.status != "ready" or self.model is None or self.store is None:
            raise WorkerError(503, "Pocket voice worker is not ready")

    def acquire(self):
        self.require_ready()
        if not self.job_lock.acquire(blocking=False):
            raise WorkerError(429, "Pocket voice worker is busy")

    def reference_state(self, path, digest, key):
        cached = self.cache.get(key)
        if cached is not None:
            return cached
        if path.is_symlink() or not path.is_file() or path.stat().st_size > MAX_PREPARED_BYTES:
            raise WorkerError(503, "Private voice reference is unavailable")
        data = path.read_bytes()
        validate_prepared_wav(data)
        if hashlib.sha256(data).hexdigest() != digest:
            raise WorkerError(503, "Private voice reference integrity check failed")
        # This is always our prepared local WAV, never an uploaded .pt/.safetensors,
        # a preset alias handled by upstream, or a client URL/file path.
        state = self.model.get_state_for_audio_prompt(path, truncate=False)
        self.cache.put(key, state)
        return state

    def create(self, fields):
        owner = owner_tag(fields.get("owner"))
        name = bounded_text(fields.get("name"), "name", 120)
        text = bounded_text(fields.get("text"), "reference transcript", 2000)
        if fields.get("consent") != "true":
            raise WorkerError(400, "Explicit voice rights/consent confirmation is required")
        source = fields.get("audio")
        if not isinstance(source, bytes) or not source or len(source) > MAX_AUDIO_BYTES:
            raise WorkerError(413, "Reference audio must be at most 10 MiB")
        self.acquire()
        try:
            self.store.check_quota(owner)
            prepared = prepare_reference(source)
            clone_id = self.store.create(owner, name, text, source, prepared, self.settings.language)
            # Cloning stores a reference profile. There is no optimisation/training pass.
            return {"id": clone_id, "name": name}
        finally:
            self.job_lock.release()

    def delete(self, clone_id, owner):
        owner = owner_tag(owner)
        self.acquire()
        try:
            self.store.voice(clone_id, owner)
            self.cache.remove(f"{owner}:{clone_id}")
            self.store.delete(clone_id, owner)
        finally:
            self.job_lock.release()

    def list(self, owner):
        self.require_ready()
        owner = owner_tag(owner)
        return {"voices": self.store.list(owner) + [
            {key: value for key, value in preset.items() if key not in {"path", "sha256"}}
            for preset in self.presets.values()]}

    def speech(self, data):
        if not isinstance(data, dict) or set(data) - {"input", "voice", "owner", "language", "stream", "response_format"}:
            raise WorkerError(400, "Invalid speech request")
        text = bounded_text(data.get("input"), "speech input", 1000)
        owner = owner_tag(data.get("owner"))
        if data.get("language", self.settings.language) != self.settings.language:
            raise WorkerError(400, "Language does not match the locally configured model")
        stream = data.get("stream", False)
        if type(stream) is not bool:
            raise WorkerError(400, "stream must be boolean")
        response_format = data.get("response_format", "pcm" if stream else "wav")
        if not isinstance(response_format, str) or response_format not in {"pcm", "wav"} or (stream and response_format != "pcm"):
            raise WorkerError(400, "Streaming requires pcm; batch supports pcm or wav")
        voice = data.get("voice")
        if not isinstance(voice, str):
            raise WorkerError(400, "A private voice is required")
        self.acquire()
        try:
            if voice.startswith("clone:") and CLONE_RE.fullmatch(voice[6:]):
                meta, path = self.store.voice(voice[6:], owner)
                if meta["language"] != self.settings.language:
                    raise WorkerError(400, "Voice language does not match the configured model")
                digest, key = meta["prepared_sha256"], f"{owner}:{voice[6:]}"
            elif voice.startswith("preset:") and PRESET_RE.fullmatch(voice[7:]):
                preset = self.presets.get(voice[7:])
                if preset is None:
                    raise WorkerError(404, "Voice not found")
                path, digest, key = preset["path"], preset["sha256"], voice
            else:
                raise WorkerError(400, "Use clone:<id> or an explicit private preset:<id>")
            job = StreamJob(self, path, digest, key, text)
            self.active_job = job
            job.start()
            return job, stream, response_format
        except Exception:
            self.job_lock.release()
            raise


def multipart_fields(raw: bytes, content_type: str):
    if len(raw) > MAX_FORM_BYTES or len(content_type) > 256 or "\r" in content_type or "\n" in content_type:
        raise WorkerError(413, "Voice upload is too large")
    if not content_type.lower().startswith("multipart/form-data;"):
        raise WorkerError(415, "Expected multipart/form-data")
    try:
        message = BytesParser(policy=email.policy.HTTP).parsebytes(
            b"Content-Type: " + content_type.encode("ascii") + b"\r\nMIME-Version: 1.0\r\n\r\n" + raw)
        if not message.is_multipart() or message.defects:
            raise ValueError("Invalid multipart")
        fields = {}
        for part in message.iter_parts():
            if part.is_multipart() or part.defects or part.get_content_disposition() != "form-data":
                raise ValueError("Invalid form part")
            name = part.get_param("name", header="Content-Disposition")
            if name not in {"audio", "name", "owner", "text", "consent"} or name in fields:
                raise ValueError("Unknown/duplicate form field")
            payload = part.get_payload(decode=True)
            if not isinstance(payload, bytes):
                raise ValueError("Invalid payload")
            if name == "audio":
                if not payload or len(payload) > MAX_AUDIO_BYTES:
                    raise WorkerError(413, "Reference audio must be at most 10 MiB")
                fields[name] = payload
            else:
                if len(payload) > 8000:
                    raise ValueError("Invalid form text")
                fields[name] = payload.decode("utf-8")
        if set(fields) != {"audio", "name", "owner", "text", "consent"}:
            raise ValueError("Missing field")
        return fields
    except (UnicodeError, ValueError, TypeError):
        raise WorkerError(400, "Invalid voice clone form") from None


class PocketApp:
    def __init__(self, worker: Worker):
        self.worker = worker
        self.active_requests = 0

    async def __call__(self, scope, receive, send):
        if scope["type"] == "lifespan":
            while True:
                event = await receive()
                if event["type"] == "lifespan.startup":
                    threading.Thread(target=self.worker.start, daemon=True, name="pocket-loader").start()
                    await send({"type": "lifespan.startup.complete"})
                elif event["type"] == "lifespan.shutdown":
                    if self.worker.active_job:
                        self.worker.active_job.cancel()
                    await send({"type": "lifespan.shutdown.complete"})
                    return
        if scope["type"] != "http":
            return
        started = False

        async def tracked_send(message):
            nonlocal started
            if message["type"] == "http.response.start":
                started = True
            await send(message)

        admitted = False
        try:
            if scope.get("method") == "GET" and scope.get("path") == "/":
                await self._json(tracked_send, 200, self.worker.health())
                return
            if not scope.get("path", "").startswith("/v1/"):
                raise WorkerError(404, "Not found")
            headers = {}
            for key, value in scope.get("headers", []):
                key = key.lower()
                if key in headers and key in {b"authorization", b"content-length", b"content-type"}:
                    raise WorkerError(400, "Duplicate request header")
                headers[key] = value
            key = self.worker.settings.api_key
            if len(key) < 32:
                raise WorkerError(503, "Internal voice authentication is not configured")
            if not hmac.compare_digest(headers.get(b"authorization", b""), b"Bearer " + key.encode("utf-8")):
                raise WorkerError(401, "Unauthorized")
            self.worker.require_ready()
            if self.active_requests >= MAX_HTTP_REQUESTS:
                raise WorkerError(429, "Pocket request limit reached")
            self.active_requests += 1
            admitted = True
            await self._route(scope, headers, receive, tracked_send)
        except ClientGone:
            return
        except WorkerError as exc:
            if started:
                # Abort an incomplete PCM stream: do not append JSON or a false end marker.
                raise RuntimeError("Pocket audio stream interrupted") from None
            await self._json(tracked_send, exc.status, {"error": exc.message})
        except Exception:
            if started:
                raise RuntimeError("Pocket response interrupted") from None
            await self._json(tracked_send, 503, {"error": "Pocket request could not be completed"})
        finally:
            if admitted:
                self.active_requests -= 1

    @staticmethod
    async def _json(send, status, value):
        body = json.dumps(value, ensure_ascii=False, separators=(",", ":")).encode("utf-8")
        headers = [(b"content-type", b"application/json"), (b"content-length", str(len(body)).encode()),
                   (b"cache-control", b"no-store")]
        if status == 429:
            headers.append((b"retry-after", b"2"))
        if status >= 400:
            headers.append((b"connection", b"close"))
        await send({"type": "http.response.start", "status": status, "headers": headers})
        await send({"type": "http.response.body", "body": body})

    @staticmethod
    def _owner_query(scope):
        try:
            raw = scope.get("query_string", b"")
            if len(raw) > 256:
                raise ValueError("Too long")
            values = parse_qs(raw.decode("ascii"), keep_blank_values=True, strict_parsing=True, max_num_fields=2)
            if set(values) != {"owner"} or len(values["owner"]) != 1:
                raise ValueError("Invalid owner query")
            return owner_tag(values["owner"][0])
        except (UnicodeError, ValueError):
            raise WorkerError(400, "Exactly one owner query parameter is required") from None

    @staticmethod
    async def _body(headers, receive, limit):
        length = headers.get(b"content-length")
        if length is not None:
            try:
                if not length.isdigit():
                    raise ValueError("Invalid content length")
                length = int(length)
                if length > limit:
                    raise WorkerError(413, "Request body is too large")
            except ValueError:
                raise WorkerError(400, "Invalid content length") from None
        body = bytearray()
        deadline = time.monotonic() + UPLOAD_TIMEOUT
        while True:
            try:
                event = await asyncio.wait_for(receive(), max(0.001, deadline - time.monotonic()))
            except asyncio.TimeoutError:
                raise WorkerError(408, "Request body timed out") from None
            if event["type"] == "http.disconnect":
                raise ClientGone()
            if event["type"] != "http.request":
                raise WorkerError(400, "Invalid HTTP body")
            chunk = event.get("body", b"")
            if len(body) + len(chunk) > limit:
                raise WorkerError(413, "Request body is too large")
            body.extend(chunk)
            if not event.get("more_body", False):
                if length is not None and len(body) != length:
                    raise WorkerError(400, "Content length mismatch")
                return bytes(body)

    async def _route(self, scope, headers, receive, send):
        method, path = scope["method"], scope["path"]
        if method == "GET" and path == "/v1/audio/voices":
            await self._json(send, 200, self.worker.list(self._owner_query(scope)))
        elif method == "DELETE" and path.startswith("/v1/voices/clone/"):
            clone_id = path.removeprefix("/v1/voices/clone/")
            if not CLONE_RE.fullmatch(clone_id):
                raise WorkerError(400, "Invalid clone identifier")
            owner = self._owner_query(scope)
            await asyncio.to_thread(self.worker.delete, clone_id, owner)
            await self._json(send, 200, {"deleted": True})
        elif method == "POST" and path == "/v1/voices/clone":
            raw = await self._body(headers, receive, MAX_FORM_BYTES)
            fields = multipart_fields(raw, headers.get(b"content-type", b"").decode("ascii", errors="replace"))
            result = await asyncio.to_thread(self.worker.create, fields)
            await self._json(send, 200, result)
        elif method == "POST" and path == "/v1/audio/speech":
            if headers.get(b"content-type", b"").split(b";", 1)[0].strip().lower() != b"application/json":
                raise WorkerError(415, "Expected application/json")
            raw = await self._body(headers, receive, MAX_JSON_BYTES)
            try:
                data = unique_json(raw)
            except (UnicodeError, ValueError):
                raise WorkerError(400, "Invalid speech JSON") from None
            job, stream, response_format = self.worker.speech(data)
            await self._audio(job, stream, response_format, receive, send)
        else:
            raise WorkerError(404, "Not found")

    @staticmethod
    async def _audio(job, stream, response_format, receive, send):
        async def disconnected():
            while True:
                event = await receive()
                if event["type"] == "http.disconnect":
                    job.cancel()
                    return

        monitor = asyncio.create_task(disconnected())

        async def emit(message):
            sending = asyncio.create_task(send(message))
            try:
                done, _ = await asyncio.wait((sending, monitor),
                                             timeout=max(0.001, job.deadline - time.monotonic()),
                                             return_when=asyncio.FIRST_COMPLETED)
                if monitor in done:
                    raise ClientGone()
                if sending not in done:
                    raise WorkerError(504, "Voice delivery timed out")
                await sending
            finally:
                if not sending.done():
                    sending.cancel()
                await asyncio.gather(sending, return_exceptions=True)

        headers = [(b"content-type", b"audio/pcm" if response_format == "pcm" else b"audio/wav"),
                   (b"x-sample-rate", b"24000"), (b"x-audio-format", b"s16le-mono"),
                   (b"cache-control", b"no-store"), (b"x-content-type-options", b"nosniff"),
                   (b"x-audio-mode", b"stream" if stream else b"batch")]
        try:
            first = await job.next_chunk()
            if first is None:
                raise WorkerError(502, "Voice model returned no audio")
            if stream:
                await emit({"type": "http.response.start", "status": 200, "headers": headers})
                chunk = first
                while chunk is not None:
                    await emit({"type": "http.response.body", "body": chunk, "more_body": True})
                    chunk = await job.next_chunk()
                await emit({"type": "http.response.body", "body": b"", "more_body": False})
            else:
                pcm = bytearray(first)
                while (chunk := await job.next_chunk()) is not None:
                    pcm.extend(chunk)
                    if len(pcm) > MAX_OUTPUT_BYTES:
                        raise WorkerError(502, "Voice output duration limit exceeded")
                body = wav_bytes(bytes(pcm)) if response_format == "wav" else bytes(pcm)
                headers.append((b"content-length", str(len(body)).encode()))
                await emit({"type": "http.response.start", "status": 200, "headers": headers})
                await emit({"type": "http.response.body", "body": body})
        finally:
            job.cancel()
            monitor.cancel()
            await asyncio.gather(monitor, return_exceptions=True)
            # A native inference step cannot be force-killed safely in a thread.
            # Stop is observed at the next yield, with no additional generation;
            # the producer closes its generator and retains the CPU lease until then.


app = PocketApp(Worker(Settings.from_env()))

"""Boundary tests with fake model/prompts and synthetic tones. No model downloads.

Run: python -m unittest discover -s docker/omnivoice -p 'test_*.py' -v
Real FFmpeg exercises the upload decoder; it does not exercise a voice model.
"""

import asyncio
import importlib.util
import io
import json
import shutil
import tempfile
import threading
import time
import types
import unittest
import wave
from collections import OrderedDict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path
from unittest.mock import patch

import numpy as np
from fastapi.testclient import TestClient

spec = importlib.util.spec_from_file_location("sklubot_omnivoice_sidecar", Path(__file__).with_name("server.py"))
server = importlib.util.module_from_spec(spec)
spec.loader.exec_module(server)

KEY = "test-internal-key-which-is-never-a-production-secret"
AUTH = {"Authorization": f"Bearer {KEY}"}


def tone(seconds=3.0, silent=False):
    samples = np.zeros(int(24000 * seconds)) if silent else np.sin(np.arange(int(24000 * seconds)) * (2 * np.pi * 220 / 24000)) * 0.3
    stream = io.BytesIO()
    with wave.open(stream, "wb") as out:
        out.setnchannels(1)
        out.setsampwidth(2)
        out.setframerate(24000)
        out.writeframes((samples * 32767).astype("<i2").tobytes())
    return stream.getvalue()


class FakePrompt:
    def __init__(self, transcript):
        self.transcript = transcript

    def save(self, path):
        Path(path).write_text(json.dumps({"transcript": self.transcript}))

    @classmethod
    def load(cls, path):
        return cls(json.loads(Path(path).read_text())["transcript"])


class FakeModel:
    def __init__(self):
        self.generated = []
        self.cloned = []

    def generate(self, **kwargs):
        self.generated.append(kwargs)
        return [np.sin(np.arange(2400) * 0.1).astype(np.float32) * 0.1]

    def create_voice_clone_prompt(self, **kwargs):
        if not kwargs.get("ref_text"):
            raise AssertionError("An absent transcript would trigger upstream ASR")
        audio, rate = kwargs["ref_audio"]
        if rate != 24000 or audio.ndim != 1:
            raise AssertionError("Reference must be normalized mono 24 kHz")
        self.cloned.append(kwargs)
        return FakePrompt(kwargs["ref_text"])


class SidecarTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.data = Path(self.temp.name)
        self.fake = FakeModel()
        self.state = patch.multiple(server, API_KEY=KEY, NONCOMMERCIAL_LAB=True,
                                    DATA_DIR=self.data, CLONES_DIR=self.data / "clones",
                                    REGISTRY_PATH=self.data / "clones.json", _model=self.fake,
                                    _model_error=None, _job_lock=threading.Lock(),
                                    _registry_lock=threading.RLock(), _prompts=OrderedDict())
        self.state.start()
        self.modules = patch.dict("sys.modules", {"omnivoice": types.SimpleNamespace(VoiceClonePrompt=FakePrompt)})
        self.modules.start()
        self.client = TestClient(server.app)
        self.client.__enter__()

    def tearDown(self):
        self.client.__exit__(None, None, None)
        self.modules.stop()
        self.state.stop()
        self.temp.cleanup()

    def speech(self, **overrides):
        payload = {"input": "Bonjour, ceci est un test.", "voice": "design:female, young adult", "owner": "u-alice", "language": "fr"}
        payload.update(overrides)
        return self.client.post("/v1/audio/speech", json=payload, headers=AUTH)

    def clone(self, audio=None, **overrides):
        data = {"name": "Voix laboratoire", "owner": "u-alice", "text": "Bonjour, ceci est une référence autorisée.", "consent": "true"}
        data.update(overrides)
        return self.client.post("/v1/voices/clone", data=data,
                                files={"audio": ("reference.wav", tone() if audio is None else audio, "audio/wav")}, headers=AUTH)

    def seed(self, clone_id="a" * 16, owner="u-alice"):
        meta = {"name": "Seed", "owner": owner, "created_at": 1}
        with server._registry_lock:
            reg = server._registry()
            reg[clone_id] = meta
            server._save_registry(reg)
        FakePrompt("Seed transcript").save(server.CLONES_DIR / f"{clone_id}.pt")
        return clone_id

    def test_authentication_and_health_are_separate(self):
        health = self.client.get("/")
        self.assertEqual(health.status_code, 200)
        self.assertFalse(health.json()["capabilities"]["streaming"])
        self.assertFalse(health.json()["capabilities"]["commercial_use"])
        self.assertNotIn("clones", health.json())
        self.assertEqual(self.client.get("/v1/audio/voices?owner=u-alice").status_code, 401)
        self.assertEqual(self.client.get("/v1/audio/voices?owner=u-alice", headers={"Authorization": "Bearer wrong"}).status_code, 401)
        with patch.object(server, "API_KEY", ""):
            self.assertEqual(self.client.get("/v1/audio/voices?owner=u-alice", headers=AUTH).status_code, 503)

    def test_owner_is_required_and_lists_are_filtered(self):
        self.seed()
        self.seed("b" * 16, "u-bob")
        self.seed("c" * 16, "")  # Old unsafe registry entry must never become public.
        self.assertEqual(self.client.get("/v1/audio/voices", headers=AUTH).status_code, 400)
        own = self.client.get("/v1/audio/voices?owner=u-alice", headers=AUTH).json()["voices"]
        self.assertEqual([v["id"] for v in own if v["kind"] == "clone"], ["clone:" + "a" * 16])
        self.assertEqual(self.speech(owner="").status_code, 400)
        self.assertEqual(self.speech(voice="clone:" + "b" * 16).status_code, 404)
        self.assertEqual(self.speech(voice="clone:" + "c" * 16).status_code, 404)
        self.assertEqual(self.client.delete("/v1/voices/clone/" + "b" * 16 + "?owner=u-alice", headers=AUTH).status_code, 404)
        self.assertEqual(self.client.delete("/v1/voices/clone/" + "a" * 16, headers=AUTH).status_code, 400)

    def test_complete_waveform_contract_and_validation(self):
        response = self.speech()
        self.assertEqual(response.status_code, 200)
        self.assertEqual(response.headers["x-audio-mode"], "batch")
        with wave.open(io.BytesIO(response.content), "rb") as audio:
            self.assertEqual((audio.getframerate(), audio.getnchannels(), audio.getsampwidth()), (24000, 1, 2))
        self.assertEqual(self.fake.generated[0]["language"], "fr")
        self.assertEqual(self.speech(input="x" * (server.MAX_TEXT_CHARS + 1)).status_code, 400)
        self.assertEqual(self.speech(voice="clone:../private").status_code, 400)
        self.assertEqual(self.speech(voice="design:../../private").status_code, 400)
        self.assertEqual(self.speech(language="https://internal/").status_code, 400)
        for value in [False, 0, 3.1]:
            self.assertEqual(self.speech(speed=value).status_code, 400)

    def test_generated_waveform_must_be_finite_and_bounded(self):
        with patch.object(self.fake, "generate", return_value=[np.array([np.nan])]):
            self.assertEqual(self.speech().status_code, 502)
        with patch.object(server, "MAX_OUTPUT_SECONDS", 0):
            self.assertEqual(self.speech().status_code, 502)

    def test_raw_body_is_capped_before_json_parsing(self):
        with patch.object(server, "MAX_JSON_BYTES", 128):
            response = self.client.post("/v1/audio/speech", content=b"x" * 129,
                                        headers={**AUTH, "Content-Type": "application/json"})
            self.assertEqual(response.status_code, 413)
        self.assertEqual(self.fake.generated, [])

    def test_chunked_body_without_length_is_also_capped(self):
        with patch.object(server, "MAX_JSON_BYTES", 128):
            response = self.client.post("/v1/audio/speech", content=iter([b"x" * 100, b"y" * 100]),
                                        headers={**AUTH, "Content-Type": "application/json"})
            self.assertEqual(response.status_code, 413)
        self.assertEqual(self.fake.generated, [])

    def test_clone_requires_transcript_and_consent(self):
        self.assertEqual(self.clone(text="").status_code, 400)
        self.assertEqual(self.clone(consent="false").status_code, 400)
        self.assertEqual(self.clone(owner="").status_code, 400)
        self.assertEqual(self.fake.cloned, [])

    def test_upload_file_is_capped(self):
        with patch.object(server, "MAX_AUDIO_BYTES", 1024):
            self.assertEqual(self.clone(audio=b"x" * 1025).status_code, 413)
        self.assertEqual(self.fake.cloned, [])

    def test_playlists_and_urls_never_reach_a_decoder(self):
        with patch.object(server.subprocess, "run", side_effect=AssertionError("No decoder expected")):
            for content in [b"#EXTM3U\nhttp://internal/secret\n", b"https://example.com/audio.wav", b"file:///data/clones.json"]:
                self.assertEqual(self.clone(audio=content).status_code, 415)
        self.assertEqual(self.fake.cloned, [])

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg unavailable: real decoding is not qualified")
    def test_clone_persists_reopens_and_deletes_with_real_decoder(self):
        with patch.object(server.subprocess, "run", wraps=server.subprocess.run) as decoder:
            created = self.clone()
        self.assertEqual(created.status_code, 200, created.text)
        for call in decoder.call_args_list:
            args = call.args[0]
            self.assertEqual(args[args.index("-protocol_whitelist") + 1], "pipe")
            self.assertEqual(args[args.index("-i") + 1], "pipe:0")
            self.assertEqual(call.kwargs["timeout"], 20)
        clone_id = created.json()["id"]
        record = server._registry()[clone_id]
        self.assertEqual(record["owner"], "u-alice")
        self.assertTrue(record["consent_at"])
        self.assertEqual(record["reference_seconds"], 3)
        server._prompts.clear()  # Reopen the persisted prompt, no cached object.
        self.assertEqual(self.speech(voice="clone:" + clone_id).status_code, 200)
        self.assertIsInstance(self.fake.generated[-1]["voice_clone_prompt"], FakePrompt)
        deleted = self.client.delete(f"/v1/voices/clone/{clone_id}?owner=u-alice", headers=AUTH)
        self.assertEqual(deleted.status_code, 200)
        self.assertNotIn(clone_id, server._registry())
        self.assertNotIn(clone_id, server._prompts)
        self.assertFalse((server.CLONES_DIR / f"{clone_id}.pt").exists())
        self.assertEqual(self.speech(voice="clone:" + clone_id).status_code, 404)
        self.assertEqual(list(server.CLONES_DIR.iterdir()), [])

    @unittest.skipUnless(shutil.which("ffmpeg"), "FFmpeg unavailable: duration/silence decoding unqualified")
    def test_short_long_silent_and_corrupt_audio_are_rejected(self):
        self.assertEqual(self.clone(audio=tone(1)).status_code, 400)
        self.assertEqual(self.clone(audio=tone(31)).status_code, 400)
        self.assertEqual(self.clone(audio=tone(3, silent=True)).status_code, 400)
        self.assertEqual(self.clone(audio=b"RIFF0000WAVE" + b"#EXTM3U\nhttp://internal/secret").status_code, 422)
        self.assertEqual(self.fake.cloned, [])

    def test_corrupt_registry_fails_closed_without_erasing_it(self):
        server.REGISTRY_PATH.write_text("{invalid-json")
        self.assertEqual(self.client.get("/v1/audio/voices?owner=u-alice", headers=AUTH).status_code, 503)
        self.assertEqual(self.clone().status_code, 503)
        self.assertEqual(server.REGISTRY_PATH.read_text(), "{invalid-json")

    def test_quota_and_prompt_cache_are_bounded(self):
        self.seed()
        with patch.object(server, "MAX_CLONES_PER_OWNER", 1):
            self.assertEqual(self.clone().status_code, 409)
        self.assertEqual(self.fake.cloned, [])
        for i in range(server.MAX_CACHED_PROMPTS + 2):
            server._cache_prompt(f"{i:016x}", FakePrompt("fake"))
        self.assertEqual(len(server._prompts), server.MAX_CACHED_PROMPTS)
        self.assertNotIn("0" * 16, server._prompts)

    def test_overload_rejects_without_blocking_health_or_starting_second_model_call(self):
        entered, release = threading.Event(), threading.Event()
        original = self.fake.generate

        def blocked(**kwargs):
            entered.set()
            if not release.wait(5):
                raise AssertionError("Test worker timed out")
            return original(**kwargs)

        with patch.object(self.fake, "generate", side_effect=blocked), ThreadPoolExecutor(max_workers=1) as pool:
            future = pool.submit(self.speech)
            try:
                self.assertTrue(entered.wait(2))
                self.assertEqual(self.speech().status_code, 429)
                self.assertEqual(self.client.get("/").status_code, 200)
                self.assertTrue(self.client.get("/").json()["busy"])
            finally:
                release.set()
            self.assertEqual(future.result(2).status_code, 200)
        self.assertEqual(len(self.fake.generated), 1)

    def test_timeout_keeps_the_job_slot_until_actual_completion(self):
        release = threading.Event()
        original = self.fake.generate

        def blocked(**kwargs):
            release.wait(3)
            return original(**kwargs)

        with patch.object(self.fake, "generate", side_effect=blocked), patch.object(server, "JOB_TIMEOUT_SECONDS", 0.03):
            try:
                self.assertEqual(self.speech().status_code, 504)
                self.assertEqual(self.speech().status_code, 429)
            finally:
                release.set()
                deadline = time.monotonic() + 2
                while server._job_lock.locked() and time.monotonic() < deadline:
                    time.sleep(0.005)
        self.assertFalse(server._job_lock.locked())

    def test_disabled_or_missing_local_model_never_imports_engine(self):
        with patch.dict(server.os.environ, {"OMNIVOICE": "1", "VOICE_LOCAL": "1"}):
            with patch.object(server, "_model", None), patch.object(server, "NONCOMMERCIAL_LAB", False):
                server._load_model()
                self.assertEqual(server._model_error, "noncommercial_lab_disabled")
            with patch.object(server, "_model", None), patch.object(server, "MODEL_PATH", self.data / "missing"):
                server._load_model()
                self.assertEqual(server._model_error, "local_model_snapshot_missing")

    def test_compute_switches_prevent_loading_even_with_laboratory_opt_in(self):
        with patch.object(server, "_model", None), patch.object(server, "NONCOMMERCIAL_LAB", True):
            for flags in ({"OMNIVOICE": "0", "VOICE_LOCAL": "1"}, {"OMNIVOICE": "1", "VOICE_LOCAL": "0"}):
                with patch.dict(server.os.environ, flags):
                    server._load_model()
                    self.assertEqual(server._model_error, "engine_disabled")

    def test_slow_upload_is_bounded_before_application(self):
        async def run():
            messages = []

            async def should_not_run(*args):
                raise AssertionError("The inner application should not receive a slow body")

            async def receive():
                await asyncio.sleep(0.1)
                return {"type": "http.request", "body": b"", "more_body": True}

            async def send(message):
                messages.append(message)

            with patch.object(server, "BODY_TIMEOUT_SECONDS", 0.005):
                await server.RequestBoundary(should_not_run)({"type": "http", "path": "/v1/audio/speech", "method": "POST",
                                                             "headers": [(b"authorization", ("Bearer " + KEY).encode())]}, receive, send)
            self.assertEqual(messages[0]["status"], 408)

        asyncio.run(run())


if __name__ == "__main__":
    unittest.main()

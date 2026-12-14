"""Offline worker contract tests: stdlib unittest, synthetic WAVs and model doubles.

No Pocket/Torch import, model installation, voice download or paid provider call.
FFmpeg tests execute the local decoder when installed; all protocol/ownership/
streaming tests use deterministic original synthetic data.
"""

import array
import asyncio
import dataclasses
import hashlib
import importlib.util
import io
import json
import math
import os
from pathlib import Path
import shutil
import struct
import sys
import tempfile
import threading
import time
import types
import unittest
from unittest import mock
import wave

SPEC = importlib.util.spec_from_file_location("pocket_worker_tested", Path(__file__).with_name("server.py"))
server = importlib.util.module_from_spec(SPEC)
sys.modules[SPEC.name] = server
SPEC.loader.exec_module(server)

KEY = "test-internal-key-" + "a" * 32
OWNER = "u-" + "a" * 32
OTHER = "u-" + "b" * 32


def reference(seconds=2, signal=True, rate=24000):
    samples = array.array("h", (round(4000 * math.sin(i * 2 * math.pi * 220 / rate)) if signal else 0
                               for i in range(round(seconds * rate))))
    if sys.byteorder != "little":
        samples.byteswap()
    output = io.BytesIO()
    with wave.open(output, "wb") as wav:
        wav.setnchannels(1)
        wav.setsampwidth(2)
        wav.setframerate(rate)
        wav.writeframes(samples.tobytes())
    return output.getvalue()


REFERENCE = reference()


def clone_form(owner=OWNER, audio=REFERENCE, **overrides):
    return {"owner": owner, "audio": audio, "text": "Bonjour, ceci est mon enregistrement original.",
            "name": "Voix originale", "consent": "true", **overrides}


def multipart(fields, duplicates=()):
    parts = []
    for key, value in list(fields.items()) + list(duplicates):
        parts.append(b"--native-test\r\nContent-Disposition: form-data; name=\"" + key.encode() + b"\""
                     + (b"; filename=\"reference.audio\"" if key == "audio" else b"") + b"\r\n\r\n"
                     + (value if isinstance(value, bytes) else str(value).encode()) + b"\r\n")
    return b"".join(parts) + b"--native-test--\r\n"


class ModelDouble:
    sample_rate = 24000
    has_voice_cloning = True

    def __init__(self, chunks=4):
        self.chunks = chunks
        self.references = []
        self.calls = []
        self.produced = 0
        self.closed = threading.Event()
        self.finished = False
        self.after_first = None
        self.release_step = None
        self.step_entered = threading.Event()

    def get_state_for_audio_prompt(self, path, truncate=False):
        assert isinstance(path, Path) and path.suffix == ".wav" and truncate is False
        self.references.append(path)
        return {"reference": str(path), "state": [0, 1, 2]}

    def generate_audio(self, *_args, **_kwargs):
        raise AssertionError("Batch generation must never masquerade as streaming")

    def generate_audio_stream(self, state, text, copy_state=True, stop=None):
        assert copy_state is True and isinstance(stop, threading.Event)
        self.calls.append((state, text, stop))
        try:
            for index in range(self.chunks):
                if stop.is_set():
                    break
                self.produced += 1
                yield [0.25, -0.5, 1.0, -1.0] * 120
                if index == 0 and self.after_first:
                    while not self.after_first.wait(0.01) and not stop.is_set():
                        pass
                if index == 0 and self.release_step:
                    self.step_entered.set()
                    self.release_step.wait(3)
            self.finished = True
        finally:
            self.closed.set()


class ThreadedModelDouble(ModelDouble):
    """The two-queue/two-thread topology of the verified upstream 4.0.1 API."""
    def __init__(self):
        super().__init__(10000)
        self._native_runtime = server.NativeRuntime()
        self.native_threads = []
        self.native_channels = []
        self.generated = 0

    def generate_audio_stream(self, state, text, copy_state=True, stop=None):
        self.calls.append((state, text, stop))
        latents = self._native_runtime.new_queue()
        results = self._native_runtime.new_queue()
        self.native_channels = [latents, results]

        def produce():
            for _ in range(self.chunks):
                if stop.is_set():
                    break
                self.generated += 1
                latents.put([0.25] * 480)
            latents.put(None)

        def decode():
            while True:
                item = latents.get()
                if item is None:
                    results.put(("done", None))
                    return
                results.put(("chunk", item))

        decoder = self._native_runtime.new_thread(target=decode, daemon=True)
        generator = self._native_runtime.new_thread(target=produce, daemon=True)
        self.native_threads = [decoder, generator]
        decoder.start()
        generator.start()
        try:
            while True:
                kind, chunk = results.get()
                if kind == "done":
                    break
                yield chunk
            decoder.join()
            self.finished = True
        finally:
            self.closed.set()


class Fixture(unittest.TestCase):
    def setUp(self):
        self.temporary = tempfile.TemporaryDirectory()
        self.root = Path(self.temporary.name)
        self.model = ModelDouble()
        self.settings = server.Settings(enabled=True, api_key=KEY, data=self.root / "private")
        self.worker = server.Worker(self.settings)
        self.worker.model = self.model
        self.worker.store = server.VoiceStore(self.settings.data)
        self.worker.status = "ready"
        self.app = server.PocketApp(self.worker)

    def tearDown(self):
        job = self.worker.active_job
        if job:
            job.cancel()
            if self.model.release_step:
                self.model.release_step.set()
            job.thread.join(3)
            self.assertFalse(job.thread.is_alive(), "Cancelled producer leaked")
        self.worker.store.close()
        self.temporary.cleanup()

    def create(self, **overrides):
        with mock.patch.object(server, "prepare_reference", return_value=REFERENCE):
            return self.worker.create(clone_form(**overrides))["id"]

    def speech(self, clone_id, **overrides):
        return {"input": "Bonjour, comment allez-vous ?", "voice": f"clone:{clone_id}", "owner": OWNER,
                "language": "fr", "stream": True, "response_format": "pcm", **overrides}

    async def request(self, method, path, body=b"", query=b"", headers=None, callback=None, events=None):
        messages = []
        incoming = asyncio.Queue()
        for event in events or [{"type": "http.request", "body": body}]:
            incoming.put_nowait(event)
        request_headers = [(b"authorization", b"Bearer " + KEY.encode())]
        if headers is not None:
            request_headers = headers

        async def send(message):
            messages.append(message)
            if callback:
                await callback(message, incoming)

        scope = {"type": "http", "method": method, "path": path, "query_string": query, "headers": request_headers}
        await asyncio.wait_for(self.app(scope, incoming.get, send), 5)
        status = next((message["status"] for message in messages if message["type"] == "http.response.start"), None)
        return status, b"".join(message.get("body", b"") for message in messages), messages

    def run_request(self, *args, **kwargs):
        return asyncio.run(self.request(*args, **kwargs))

    def post_json(self, data, **kwargs):
        headers = [(b"authorization", b"Bearer " + KEY.encode()), (b"content-type", b"application/json")]
        return self.run_request("POST", "/v1/audio/speech", json.dumps(data).encode(), headers=headers, **kwargs)


class BoundaryTests(Fixture):
    def test_public_health_has_capabilities_and_no_account_data(self):
        self.create()
        status, body, _ = self.run_request("GET", "/", headers=[])
        self.assertEqual(status, 200)
        report = json.loads(body)
        self.assertTrue(report["ready"])
        self.assertTrue(report["capabilities"]["streaming"])
        self.assertFalse(report["capabilities"]["training"])
        self.assertNotIn(OWNER.encode(), body)
        self.assertNotIn(b"original", body)

    def test_authentication_rejects_before_reading_upload_or_calling_model(self):
        for headers in ([], [(b"authorization", b"Bearer wrong")],
                        [(b"authorization", b"Bearer " + KEY.encode())] * 2):
            status, _, _ = self.run_request("POST", "/v1/voices/clone", headers=headers)
            self.assertIn(status, {400, 401})
        self.assertEqual(self.model.references, [])
        self.assertEqual(self.worker.store.records, {})

    def test_short_internal_secret_fails_closed(self):
        self.worker.settings = dataclasses.replace(self.settings, api_key="short")
        status, _, _ = self.run_request("GET", "/v1/audio/voices", query=f"owner={OWNER}".encode())
        self.assertEqual(status, 503)

    def test_owner_is_mandatory_strict_and_unambiguous(self):
        for query in (b"", b"owner=alice", b"owner=../private", f"owner={OWNER}&owner={OTHER}".encode(),
                      f"owner={OWNER}&url=https://example.com".encode()):
            self.assertEqual(self.run_request("GET", "/v1/audio/voices", query=query)[0], 400)

    def test_size_limits_apply_to_content_length_and_chunked_uploads(self):
        auth = (b"authorization", b"Bearer " + KEY.encode())
        self.assertEqual(self.run_request("POST", "/v1/voices/clone", headers=[auth, (b"content-length", b"99999999")])[0], 413)
        with mock.patch.object(server, "MAX_FORM_BYTES", 8):
            events = [{"type": "http.request", "body": b"12345", "more_body": True},
                      {"type": "http.request", "body": b"6789", "more_body": False}]
            self.assertEqual(self.run_request("POST", "/v1/voices/clone", events=events)[0], 413)
        self.assertEqual(self.worker.store.records, {})

    def test_multipart_clone_endpoint_preserves_provenance(self):
        body = multipart(clone_form())
        headers = [(b"authorization", b"Bearer " + KEY.encode()),
                   (b"content-type", b"multipart/form-data; boundary=native-test")]
        with mock.patch.object(server, "prepare_reference", return_value=REFERENCE):
            status, output, _ = self.run_request("POST", "/v1/voices/clone", body, headers=headers)
        self.assertEqual(status, 200)
        clone_id = json.loads(output)["id"]
        self.assertRegex(clone_id, r"^[a-f0-9]{16}$")
        meta = self.worker.store.records[clone_id]
        self.assertEqual(meta["text"], clone_form()["text"])
        self.assertIs(meta["consent"], True)
        self.assertEqual(meta["source_sha256"], hashlib.sha256(REFERENCE).hexdigest())
        self.assertIn("+00:00", meta["created_at"])
        directory = self.worker.store.clones / clone_id
        self.assertEqual((directory / "source.audio").read_bytes(), REFERENCE)
        self.assertEqual((directory / "prepared.wav").read_bytes(), REFERENCE)
        self.assertEqual((directory / "source.audio").stat().st_mode & 0o777, 0o600)

    def test_consent_transcript_duplicates_and_tensor_uploads_are_refused(self):
        for fields in (clone_form(consent="false"), clone_form(text=""), clone_form(owner="arbitrary")):
            with self.assertRaises(server.WorkerError):
                self.worker.create(fields)
        for duplicates in ((('owner', OTHER),), (('audio', REFERENCE),)):
            with self.assertRaises(server.WorkerError):
                server.multipart_fields(multipart(clone_form(), duplicates), "multipart/form-data; boundary=native-test")
        for data in (b"https://example.com/voice.wav", b"\x80\x04pickle-model", b"{\"__metadata__\":\"safetensors\"}"):
            with self.assertRaises(server.WorkerError) as raised:
                self.worker.create(clone_form(audio=data))
            self.assertEqual(raised.exception.status, 415)
        self.assertEqual(self.worker.store.records, {})
        self.assertEqual(self.model.references, [])

    def test_tenant_list_speech_delete_isolation(self):
        clone_id = self.create()
        own = self.worker.list(OWNER)["voices"]
        self.assertEqual(own[0]["owner"], OWNER)
        self.assertEqual(own[0]["kind"], "clone")
        self.assertEqual(self.worker.list(OTHER), {"voices": []})
        self.assertEqual(self.post_json(self.speech(clone_id, owner=OTHER))[0], 404)
        status, _, _ = self.run_request("DELETE", f"/v1/voices/clone/{clone_id}", query=f"owner={OTHER}".encode())
        self.assertEqual(status, 404)
        self.assertTrue((self.worker.store.clones / clone_id).exists())
        self.worker.cache.put(f"{OWNER}:{clone_id}", {"private": "state"})
        self.assertEqual(self.run_request("DELETE", f"/v1/voices/clone/{clone_id}", query=f"owner={OWNER}".encode())[0], 200)
        self.assertEqual(self.worker.list(OWNER), {"voices": []})
        self.assertFalse((self.worker.store.clones / clone_id).exists())
        self.assertIsNone(self.worker.cache.get(f"{OWNER}:{clone_id}"))
        self.assertNotIn(clone_form()["text"], self.worker.store.path.read_text())
        self.assertEqual(self.model.calls, [])

    def test_speech_validation_happens_before_inference(self):
        clone_id = self.create()
        invalid = [{"input": "x" * 1001}, {"input": ""}, {"language": "en"}, {"stream": "true"},
                   {"voice": "https://example.com/a.wav"}, {"voice": "alba"}, {"voice": "../prepared.wav"},
                   {"response_format": "wav"}, {"response_format": []}, {"speed": 1.2}, {"owner": "bad"}]
        for override in invalid:
            with self.subTest(override=override):
                self.assertEqual(self.post_json(self.speech(clone_id, **override))[0], 400)
        self.assertEqual(self.model.calls, [])
        self.assertEqual(self.model.references, [])

    def test_http_request_count_is_bounded_with_retry_after(self):
        self.app.active_requests = server.MAX_HTTP_REQUESTS
        status, _, messages = self.run_request("GET", "/v1/audio/voices", query=f"owner={OWNER}".encode())
        self.assertEqual(status, 429)
        self.assertIn((b"retry-after", b"2"), messages[0]["headers"])


class StreamingTests(Fixture):
    def test_progressive_pcm_matches_exact_contract_and_precedes_completion(self):
        clone_id = self.create()
        self.model.after_first = threading.Event()
        observations = []

        async def on_message(message, _incoming):
            if message["type"] == "http.response.body" and message.get("body"):
                observations.append(self.model.finished)
                self.model.after_first.set()

        status, body, messages = self.post_json(self.speech(clone_id), callback=on_message)
        self.assertEqual(status, 200)
        self.assertFalse(observations[0], "First audio was buffered until completion")
        self.assertGreater(len(observations), 1)
        headers = dict(messages[0]["headers"])
        self.assertEqual(headers[b"content-type"], b"audio/pcm")
        self.assertEqual(headers[b"x-sample-rate"], b"24000")
        self.assertEqual(headers[b"x-audio-format"], b"s16le-mono")
        self.assertEqual(struct.unpack_from("<hhhh", body), (8192, -16384, 32767, -32768))
        self.assertEqual(len(body), 4 * 480 * 2)
        self.assertEqual(len(self.model.calls), 1)
        self.assertTrue(self.model.closed.is_set())

    def test_complete_wav_has_exact_riff_length_and_audio_frames(self):
        clone_id = self.create()
        status, body, messages = self.post_json(self.speech(clone_id, stream=False, response_format="wav"))
        self.assertEqual(status, 200)
        self.assertEqual(struct.unpack_from("<I", body, 4)[0] + 8, len(body))
        self.assertEqual(dict(messages[0]["headers"])[b"content-length"], str(len(body)).encode())
        with wave.open(io.BytesIO(body), "rb") as wav:
            self.assertEqual((wav.getframerate(), wav.getnchannels(), wav.getsampwidth()), (24000, 1, 2))
            self.assertEqual(wav.getnframes(), 4 * 480)

    def test_backpressure_bounds_producer_and_busy_requests_get_429(self):
        clone_id = self.create()
        self.model.chunks = 10000
        job, _, _ = self.worker.speech(self.speech(clone_id))
        deadline = time.monotonic() + 1
        while job.queue.qsize() < server.QUEUE_CHUNKS and time.monotonic() < deadline:
            time.sleep(0.005)
        self.assertEqual(job.queue.qsize(), server.QUEUE_CHUNKS)
        self.assertLessEqual(self.model.produced, server.QUEUE_CHUNKS + 1)
        status, _, messages = self.post_json(self.speech(clone_id))
        self.assertEqual(status, 429)
        self.assertIn((b"retry-after", b"2"), messages[0]["headers"])
        job.cancel()
        self.assertTrue(job.done.wait(1))
        self.assertTrue(self.model.closed.is_set())
        self.assertFalse(self.worker.job_lock.locked())

    def test_disconnect_sets_upstream_stop_and_closes_generator(self):
        clone_id = self.create()
        self.model.chunks = 10000

        async def disconnect(message, incoming):
            if message["type"] == "http.response.body" and message.get("body"):
                incoming.put_nowait({"type": "http.disconnect"})

        status, _, messages = self.post_json(self.speech(clone_id), callback=disconnect)
        self.assertEqual(status, 200)
        self.assertTrue(self.worker.active_job.done.wait(1))
        self.assertTrue(self.model.calls[0][2].is_set())
        self.assertTrue(self.model.closed.is_set())
        self.assertLess(self.model.produced, 10000)
        self.assertFalse(any(m["type"] == "http.response.body" and not m.get("more_body", False) for m in messages))

    def test_cancel_keeps_calculation_lease_until_inflight_native_step_finishes(self):
        clone_id = self.create()
        self.model.release_step = threading.Event()
        job, _, _ = self.worker.speech(self.speech(clone_id))
        self.assertTrue(self.model.step_entered.wait(1))
        job.cancel()
        with self.assertRaises(server.WorkerError) as busy:
            self.worker.speech(self.speech(clone_id))
        self.assertEqual(busy.exception.status, 429)
        self.model.release_step.set()
        self.assertTrue(job.done.wait(1))
        self.assertFalse(self.worker.job_lock.locked())

    def test_upstream_native_queues_are_bounded_and_all_threads_join_on_cancel(self):
        clone_id = self.create()
        self.model = ThreadedModelDouble()
        self.worker.model = self.model
        job, _, _ = self.worker.speech(self.speech(clone_id))
        deadline = time.monotonic() + 1
        while self.model.generated < 20 and time.monotonic() < deadline:
            time.sleep(0.005)
        self.assertLessEqual(self.model.generated, 25)
        self.assertTrue(all(channel.qsize() <= 8 for channel in self.model.native_channels))
        job.cancel()
        self.assertTrue(job.done.wait(2))
        self.assertTrue(self.model.closed.is_set())
        self.assertTrue(all(not thread.is_alive() for thread in self.model.native_threads))
        self.assertFalse(self.worker.job_lock.locked())

    def test_native_error_before_audio_is_a_failure_not_empty_success(self):
        clone_id = self.create()

        def failure(*_args, **_kwargs):
            raise RuntimeError("Private model diagnostics must not be sent to clients")
            yield

        self.model.generate_audio_stream = failure
        status, body, _ = self.post_json(self.speech(clone_id))
        self.assertEqual(status, 502)
        self.assertNotIn(b"diagnostics", body)
        self.assertFalse(self.worker.job_lock.locked())

    def test_partial_error_aborts_stream_without_appending_json_or_success_marker(self):
        clone_id = self.create()

        def failure(*_args, **_kwargs):
            yield [0.25] * 480
            raise RuntimeError("private failure")

        self.model.generate_audio_stream = failure
        messages = []

        async def observe(message, _incoming):
            messages.append(message)

        with self.assertRaisesRegex(RuntimeError, "stream interrupted"):
            self.post_json(self.speech(clone_id), callback=observe)
        body = b"".join(message.get("body", b"") for message in messages)
        self.assertEqual(len(body), 960)
        self.assertNotIn(b"error", body)
        self.assertTrue(all(m.get("more_body") for m in messages if m["type"] == "http.response.body"))

    def test_native_error_stop_signal_cannot_turn_partial_failure_into_clean_success(self):
        clone_id = self.create()
        runtime = server.NativeRuntime()
        self.model._native_runtime = runtime

        def failure(*_args, **_kwargs):
            runtime.new_queue()
            results = runtime.new_queue()
            yield [0.25] * 480
            results.put(("error", RuntimeError("synthetic inference failure")))
            # One decoded chunk may already be in flight when the native error
            # sets stop. The producer must remember the failure while draining.
            yield [0.3] * 480
            raise RuntimeError("synthetic inference failure")

        self.model.generate_audio_stream = failure
        messages = []

        async def observe(message, _incoming):
            messages.append(message)

        with self.assertRaisesRegex(RuntimeError, "stream interrupted"):
            self.post_json(self.speech(clone_id), callback=observe)
        self.assertEqual(self.worker.active_job.error.status, 502)
        self.assertTrue(all(m.get("more_body") for m in messages if m["type"] == "http.response.body"))

    def test_output_duration_is_bounded_and_nonfinite_audio_is_rejected(self):
        clone_id = self.create()
        with mock.patch.object(server, "MAX_OUTPUT_BYTES", 100):
            self.assertEqual(self.post_json(self.speech(clone_id))[0], 502)
        for value in (float("nan"), float("inf")):
            with self.assertRaises(server.WorkerError):
                server.pcm16([value])


class StorageTests(Fixture):
    def test_owner_and_global_quotas_refuse_before_audio_decode(self):
        clone_id = self.create()
        meta = self.worker.store.records[clone_id]
        for amount, owner in ((100, OWNER), (1000, OTHER)):
            self.worker.store.records = {f"{index:016x}": {**meta, "owner": owner} for index in range(amount)}
            with mock.patch.object(server, "prepare_reference") as decode:
                with self.assertRaises(server.WorkerError) as quota:
                    self.worker.create(clone_form())
                self.assertEqual(quota.exception.status, 409)
                decode.assert_not_called()

    def test_source_and_prepared_bytes_count_toward_disk_budget(self):
        self.create()
        with mock.patch.object(server, "MAX_STORAGE_BYTES", len(REFERENCE) * 2):
            with self.assertRaises(server.WorkerError) as quota:
                self.worker.create(clone_form(owner=OTHER))
        self.assertEqual(quota.exception.status, 409)

    def test_atomic_registry_failure_does_not_publish_or_retain_new_clone(self):
        clone_id = self.create()
        before = self.worker.store.path.read_bytes()
        actual_replace = os.replace

        def fail_registry(source, destination):
            if Path(destination) == self.worker.store.path:
                raise OSError("simulated full disk")
            actual_replace(source, destination)

        with mock.patch.object(server.os, "replace", side_effect=fail_registry):
            with self.assertRaises(OSError):
                self.create()
        self.assertEqual(self.worker.store.path.read_bytes(), before)
        self.assertEqual(set(self.worker.store.records), {clone_id})
        self.assertEqual([path.name for path in self.worker.store.clones.iterdir()], [clone_id])

    def test_corrupted_registry_is_not_replaced_with_empty_data(self):
        self.create()
        self.worker.store.close()
        self.worker.store.path.write_bytes(b"not-json")
        with self.assertRaises(server.WorkerError):
            server.VoiceStore(self.settings.data)
        self.assertEqual(self.worker.store.path.read_bytes(), b"not-json")

    def test_post_commit_sync_failure_keeps_registry_and_audio_consistent(self):
        real_sync = server.sync_directory

        def fail_registry_sync(path):
            if path == self.worker.store.root:
                raise OSError("simulated durability sync failure")
            real_sync(path)

        with mock.patch.object(server, "sync_directory", side_effect=fail_registry_sync):
            with self.assertRaises(OSError):
                self.create()
        self.assertEqual(len(self.worker.store.records), 1)
        self.assertEqual(json.loads(self.worker.store.path.read_bytes()), self.worker.store.records)
        clone_id = next(iter(self.worker.store.records))
        self.assertTrue((self.worker.store.clones / clone_id / "source.audio").exists())
        self.worker.store.close()
        self.worker.store = server.VoiceStore(self.settings.data)
        self.assertEqual(self.worker.store.list(OWNER)[0]["id"], f"clone:{clone_id}")

    def test_second_process_lease_is_rejected_and_saved_owner_survives_reload(self):
        clone_id = self.create()
        with self.assertRaises(server.WorkerError):
            server.VoiceStore(self.settings.data)
        self.worker.store.close()
        self.worker.store = server.VoiceStore(self.settings.data)
        self.assertEqual(self.worker.store.list(OWNER)[0]["id"], f"clone:{clone_id}")
        self.assertEqual(self.worker.store.list(OTHER), [])

    def test_interrupted_creation_is_recovered_without_retaining_orphan_audio(self):
        self.create()
        orphan = self.worker.store.clones / ("f" * 16)
        orphan.mkdir()
        (orphan / "source.audio").write_bytes(REFERENCE)
        self.worker.store.close()
        self.worker.store = server.VoiceStore(self.settings.data)
        self.assertFalse(orphan.exists())

    def test_reference_hash_checked_before_model_load_and_cache_is_bounded(self):
        clone_id = self.create()
        audio = self.worker.store.clones / clone_id / "prepared.wav"
        audio.write_bytes(reference(signal=False))
        self.assertEqual(self.post_json(self.speech(clone_id))[0], 503)
        self.assertEqual(self.model.references, [])
        cache = server.StateCache(max_entries=2, max_bytes=1024)
        cache.put("one", b"a" * 100)
        cache.put("two", b"b" * 100)
        cache.put("three", b"c" * 100)
        self.assertIsNone(cache.get("one"))
        self.assertLessEqual(cache.bytes, 1024)
        cache.put("too-big", b"d" * 1025)
        self.assertIsNone(cache.get("too-big"))
        self.assertLessEqual(len(cache.items), 2)


class ProvisioningTests(unittest.TestCase):
    def test_disabled_or_missing_auth_never_initialises_model_or_store(self):
        with mock.patch.object(server, "load_model") as model, mock.patch.object(server, "VoiceStore") as store:
            worker = server.Worker(server.Settings())
            worker.start()
            self.assertEqual(worker.status, "disabled")
            worker = server.Worker(server.Settings(enabled=True, api_key="short"))
            worker.start()
            self.assertEqual(worker.status, "error")
            self.assertFalse(worker.health()["ready"])
            model.assert_not_called()
            store.assert_not_called()

    def test_no_presets_are_enabled_implicitly(self):
        self.assertEqual(server.read_presets(server.Settings()), {})

    def test_outbound_guard_does_not_block_listening_but_blocks_network_connect(self):
        hooks = []
        with mock.patch.object(server.sys, "addaudithook", side_effect=hooks.append):
            server.install_offline_guard()
        sock = types.SimpleNamespace(family=server.socket.AF_INET)
        for event in ("socket.connect", "socket.sendto"):
            with self.assertRaises(PermissionError):
                hooks[0](event, (sock, ("example.com", 443)))
        hooks[0]("socket.bind", (sock, ("0.0.0.0", 8000)))

    def test_yaml_requires_local_readonly_weights_tokenizer_and_disabled_fallback(self):
        # JSON is a YAML subset. The parser double keeps this policy test stdlib-
        # only; PyYAML.safe_load itself is the explicitly pinned runtime dependency.
        yaml = types.SimpleNamespace(safe_load=json.loads, scan=lambda _: [], YAMLError=ValueError,
                                     tokens=types.SimpleNamespace(AliasToken=type("Alias", (), {}), AnchorToken=type("Anchor", (), {})))
        with tempfile.TemporaryDirectory() as temporary, mock.patch.dict(sys.modules, {"yaml": yaml}):
            root = Path(temporary)
            (root / "model.safetensors").write_bytes(b"operator-provisioned-test-placeholder")
            (root / "tokenizer.json").write_bytes(b"{}")
            config = root / "config.yaml"
            document = {"weights_path": str(root / "model.safetensors"), "weights_path_without_voice_cloning": None,
                        "flow_lm": {"lookup_table": {"tokenizer_path": str(root / "tokenizer.json")}},
                        "mimi": {"sample_rate": 24000, "channels": 1}}
            config.write_text(json.dumps(document))
            with self.assertRaises(server.WorkerError):
                server.validate_local_config(config, root)
            with mock.patch.object(server, "require_readonly"):
                self.assertEqual(server.validate_local_config(config, root), config)
                for override in ({"weights_path": "hf://kyutai/pocket-tts/model.safetensors"},
                                 {"weights_path_without_voice_cloning": "https://example.com/fallback"},
                                 {"weights_path": "model.safetensors"}, {"weights_path": str(root / "missing.safetensors")}):
                    config.write_text(json.dumps({**document, **override}))
                    with self.assertRaises(server.WorkerError):
                        server.validate_local_config(config, root)
                outside = root.parent / "outside.safetensors"
                config.write_text(json.dumps({**document, "weights_path": str(outside)}))
                with self.assertRaises(server.WorkerError):
                    server.validate_local_config(config, root)

    def test_presets_require_explicit_private_catalogue_consent_hash_and_readonly_mount(self):
        with tempfile.TemporaryDirectory() as temporary:
            root = Path(temporary)
            audio = root / "original.wav"
            audio.write_bytes(REFERENCE)
            catalogue = root / "catalog.json"
            entry = {"id": "original-fr", "name": "Voix originale", "path": str(audio), "language": "fr",
                     "text": "Ceci est ma voix originale.", "consent": True, "rights": "Enregistrement du propriétaire",
                     "source_sha256": hashlib.sha256(REFERENCE).hexdigest()}
            catalogue.write_text(json.dumps({"voices": [entry]}))
            settings = server.Settings(presets_dir=root, presets_file=str(catalogue))
            with self.assertRaises(server.WorkerError):
                server.read_presets(settings)
            with mock.patch.object(server, "require_readonly"):
                self.assertEqual(server.read_presets(settings)["original-fr"]["id"], "preset:original-fr")
                for override in ({"consent": False}, {"source_sha256": "0" * 64}, {"path": "https://example.com/voice.wav"},
                                 {"language": "en"}, {"text": ""}, {"rights": ""}):
                    catalogue.write_text(json.dumps({"voices": [{**entry, **override}]}))
                    with self.assertRaises(server.WorkerError):
                        server.read_presets(settings)


@unittest.skipUnless(shutil.which("ffmpeg"), "ffmpeg unavailable: real decoder tests not executed")
class DecoderTests(unittest.TestCase):
    def test_real_decode_resamples_to_mono_24k_and_preserves_signal(self):
        prepared = server.prepare_reference(reference(rate=16000))
        server.validate_prepared_wav(prepared)
        with wave.open(io.BytesIO(prepared), "rb") as wav:
            self.assertEqual((wav.getframerate(), wav.getnchannels(), wav.getsampwidth()), (24000, 1, 2))
            self.assertEqual(wav.getnframes(), 48000)

    def test_short_long_and_silent_references_are_rejected_without_truncation(self):
        for audio in (reference(seconds=1), reference(seconds=31), reference(signal=False)):
            with self.assertRaises(server.WorkerError) as invalid:
                server.prepare_reference(audio)
            self.assertEqual(invalid.exception.status, 400)

    def test_decoder_uses_pipe_only_forced_demuxer_and_a_duration_limit(self):
        pcm = REFERENCE[44:]
        with mock.patch.object(server.subprocess, "run", return_value=types.SimpleNamespace(returncode=0, stdout=pcm)) as run:
            server.prepare_reference(REFERENCE)
        args = run.call_args.args[0]
        self.assertEqual(args[args.index("-protocol_whitelist") + 1], "pipe")
        self.assertEqual(args[args.index("-f") + 1], "wav")
        self.assertEqual(args[args.index("-i") + 1], "pipe:0")
        self.assertEqual(args[args.index("-t") + 1], "31")
        self.assertEqual(run.call_args.kwargs["timeout"], 20)
        self.assertEqual(run.call_args.kwargs["stderr"], server.subprocess.DEVNULL)


if __name__ == "__main__":
    unittest.main()

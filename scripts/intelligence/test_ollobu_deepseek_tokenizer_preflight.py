"""Synthetic unit tests; do not claim model or tokenizer execution."""
import hashlib
import importlib.util
import pathlib
import tempfile
import types
import unittest
from unittest.mock import patch

spec = importlib.util.spec_from_file_location("preflight", pathlib.Path(__file__).with_name("ollobu-deepseek-tokenizer-preflight.py"))
preflight = importlib.util.module_from_spec(spec)
spec.loader.exec_module(preflight)

class FixtureTokenizer:
    def __init__(self, broken=False):
        self.broken = broken

    def encode(self, text, add_special_tokens):
        assert not add_special_tokens
        return types.SimpleNamespace(ids=[list(preflight.FIXTURES.values()).index(text)])

    def decode(self, ids, skip_special_tokens):
        assert not skip_special_tokens
        value = list(preflight.FIXTURES.values())[ids[0]]
        return value.replace(" ", "Ġ").replace("\n", "Ċ").replace("ê", "Ãª") if self.broken else value

class WrapperFixture:
    def __init__(self, broken=False):
        self.broken = broken

    def encode(self, text, add_special_tokens):
        assert not add_special_tokens
        return [list(preflight.FIXTURES.values()).index(text)]

    def decode(self, ids, skip_special_tokens):
        assert skip_special_tokens
        value = list(preflight.FIXTURES.values())[ids[0]]
        return value.replace(" ", "Ġ").replace("\n", "Ċ").replace("ê", "Ãª") if self.broken else value

class BackendFixture(FixtureTokenizer):
    def decode(self, ids, skip_special_tokens):
        value = list(preflight.FIXTURES.values())[ids[0]]
        return value.replace(" ", "Ġ").replace("\n", "Ċ").replace("ê", "Ãª") if self.broken else value

class PreflightTest(unittest.TestCase):
    def test_compare_decoders_same_ids_and_exact_outputs(self):
        rows = preflight.compare_decode_paths(BackendFixture(), WrapperFixture())
        self.assertTrue(all(all(checks.values()) for checks in rows.values()))

    def test_compare_decoders_detects_wrapper_only_regression(self):
        rows = preflight.compare_decode_paths(BackendFixture(), WrapperFixture(True))
        for checks in rows.values():
            self.assertTrue(checks["same_ids"])
            self.assertTrue(checks["backend_decoded_exact"])
            self.assertFalse(checks["wrapper_decoded_exact"])
            self.assertFalse(checks["wrapper_roundtrip_exact"])

    def test_verified_config_only_and_version_gate(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            data = {
                "tokenizer.json": '{"decoder":{"type":"ByteLevel"}}',
                "tokenizer_config.json": '{"tokenizer_class":"LlamaTokenizerFast"}',
                "config.json": '{"model_type":"qwen3"}',
            }
            for name, contents in data.items():
                (root / name).write_text(contents)
            (root / "untrusted.py").write_text("raise RuntimeError('must never be loaded')")
            hashes = {name: hashlib.sha256(contents.encode()).hexdigest() for name, contents in data.items()}
            def from_pretrained(path, **kwargs):
                self.assertEqual(kwargs, {"local_files_only":True,"trust_remote_code":False,"use_fast":True})
                dest = pathlib.Path(path)
                self.assertEqual(set(x.name for x in dest.iterdir()), set(data))
                self.assertTrue(all((dest / name).read_text() == contents for name, contents in data.items()))
                return WrapperFixture()
            backend = types.SimpleNamespace(Tokenizer=types.SimpleNamespace(from_str=lambda raw: BackendFixture()))
            wrapper = types.SimpleNamespace(__version__=preflight.V7_TRANSFORMERS_VERSION, AutoTokenizer=types.SimpleNamespace(from_pretrained=from_pretrained))
            with patch.dict("sys.modules", {"tokenizers":backend,"transformers":wrapper}):
                report = preflight.preflight(root, hashes)
                self.assertTrue(report["cpu_preflight_passed"])
                self.assertFalse(report["gpu_qualified"])
                self.assertFalse(report["actual_transformers_decode_path_qualified"])
                wrapper.__version__ = "other"
                with self.assertRaisesRegex(ValueError, "Exact V7 Transformers"):
                    preflight.preflight(root, hashes)

    def test_exact_fixtures(self):
        self.assertEqual(preflight.check_roundtrip(FixtureTokenizer()), [])

    def test_v7_style_decoding_is_not_repaired(self):
        self.assertEqual(preflight.check_roundtrip(FixtureTokenizer(True)), list(preflight.FIXTURES))

    def test_checksum_gate_before_backend(self):
        with tempfile.TemporaryDirectory() as tmp:
            root = pathlib.Path(tmp)
            for filename in preflight.FILES:
                (root / filename).write_text("{}")
            hashes = {name: hashlib.sha256(b"{}").hexdigest() for name in preflight.FILES}
            self.assertEqual(set(preflight.verified_files(root, hashes)), set(preflight.FILES))
            (root / "tokenizer.json").write_text('{"altered":true}')
            with patch.dict("sys.modules", {"tokenizers": None}):
                with self.assertRaisesRegex(ValueError, "Unverified tokenizer file"):
                    preflight.preflight(root, hashes)

    def test_missing_manifest_is_refused(self):
        with self.assertRaisesRegex(ValueError, "All three trusted"):
            preflight.verified_files(pathlib.Path("."), {})

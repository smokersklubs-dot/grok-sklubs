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

class PreflightTest(unittest.TestCase):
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
        with self.assertRaisesRegex(ValueError, "Both trusted"):
            preflight.verified_files(pathlib.Path("."), {})

"""Offline regression tests for the two private FIN03 archive layouts."""
import hashlib
import importlib.util
import io
import tempfile
import unittest
from pathlib import Path
from unittest.mock import patch
from urllib.error import HTTPError

spec = importlib.util.spec_from_file_location("fin03", Path(__file__).with_name("install-fin03-private-r2.py"))
fin03 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(fin03)
DATA = b"verified archive"
SHA = hashlib.sha256(DATA).hexdigest()
KEYS = fin03.archive_keys(42, "fin03-original-test", SHA)
BASE = "https://example.invalid"
AUTH = "test-token"

def error(code):
    return HTTPError(BASE, code, "test", {}, None)

class RestoreTests(unittest.TestCase):
    def restore(self, responses):
        with tempfile.TemporaryDirectory() as d, patch.object(fin03, "urlopen", side_effect=responses) as fetch:
            keys = {}
            path = fin03.artifact(Path(d), 42, "fin03-original-test", SHA, len(DATA), restore_base=BASE, token=AUTH, source_keys=keys)
            self.assertEqual(path.read_bytes(), DATA)
            self.assertEqual(len(list(Path(d).iterdir())), 1)
            return [c.args[0].full_url for c in fetch.call_args_list], keys[42]

    def test_canonical(self):
        urls, key = self.restore([io.BytesIO(DATA)])
        self.assertEqual(urls, [BASE + "/objects/" + KEYS[0]])
        self.assertEqual(key, KEYS[0])

    def test_flat_only_after_exact_404(self):
        urls, key = self.restore([error(404), io.BytesIO(DATA)])
        self.assertEqual(urls, [BASE + "/objects/" + k for k in KEYS])
        self.assertEqual(key, KEYS[1])

    def test_fail_closed_and_no_temporary_archive(self):
        for response, exception in [(error(403), HTTPError), (error(500), HTTPError), (io.BytesIO(b"x"), ValueError), (io.BytesIO(DATA+b"x"), ValueError), (io.BytesIO(b"x"*len(DATA)), ValueError)]:
            with self.subTest(exception=exception), tempfile.TemporaryDirectory() as d, patch.object(fin03, "urlopen", side_effect=[response]) as fetch:
                with self.assertRaises(exception):
                    fin03.artifact(Path(d), 42, "fin03-original-test", SHA, len(DATA), restore_base=BASE, token=AUTH)
                self.assertEqual(fetch.call_count, 1)
                self.assertEqual(list(Path(d).iterdir()), [])

    def test_both_missing(self):
        with self.assertRaises(FileNotFoundError):
            self.restore([error(404), error(404)])

    def test_no_duplicate_upload_when_flat_exists(self):
        with patch.object(fin03, "urlopen", side_effect=[error(404), io.BytesIO(DATA)]) as fetch:
            status, key = fin03.r2_copy(Path("not-needed"), KEYS[0], SHA, len(DATA), BASE+"/objects/", AUTH, KEYS[1])
            self.assertEqual((status, key), ("already_verified", KEYS[1]))
            self.assertTrue(all(c.args[0].get_method() == "GET" for c in fetch.call_args_list))

    def test_receipt_distinguishes_custody_from_canonical_upload_and_playback(self):
        keys = [fin03.archive_keys(i, "fin03-original-test", SHA) for i in range(1, 41)]
        rows = [{"key": canonical, "verified_r2_key": flat} for canonical, flat in keys]
        summary = fin03.r2_summary(rows, upload=True)
        self.assertTrue(summary["r2_custody_verified"])
        self.assertFalse(summary["r2_upload_complete"])
        self.assertEqual(summary["r2_flat_only_count"], 40)
        self.assertEqual(summary["r2_canonical_count"], 0)
        self.assertFalse(summary["playback_verified"])
        for row in rows:
            row["verified_r2_key"] = row["key"]
        self.assertTrue(fin03.r2_summary(rows, upload=True)["r2_upload_complete"])
        self.assertFalse(fin03.r2_summary(rows, upload=True)["playback_verified"])
        self.assertFalse(fin03.r2_summary(rows, upload=False)["r2_upload_complete"])
        self.assertFalse(fin03.r2_summary(rows[:-1] + rows[:1], upload=True)["r2_custody_verified"])
        rows[0]["verified_r2_key"] = None
        summary = fin03.r2_summary(rows, upload=False)
        self.assertFalse(summary["r2_custody_verified"])
        self.assertEqual(summary["r2_flat_only_count"], 0)
        self.assertEqual(summary["r2_canonical_count"], 39)

    def test_reject_invalid_archive_name(self):
        with self.assertRaises(ValueError):
            fin03.archive_keys(42, "../unsafe", SHA)

if __name__ == "__main__":
    unittest.main()

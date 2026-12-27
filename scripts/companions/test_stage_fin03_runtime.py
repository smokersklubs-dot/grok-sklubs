"""Offline tests. No private art, credentials or Docker required."""
import hashlib
import json
import tempfile
import unittest
import zipfile
from pathlib import Path
from unittest.mock import patch

if __package__:
    from . import stage_fin03_runtime as runtime
else:
    import stage_fin03_runtime as runtime


def sha(data):
    return hashlib.sha256(data).hexdigest()


class RuntimeTest(unittest.TestCase):
    def setUp(self):
        temp = tempfile.TemporaryDirectory()
        self.addCleanup(temp.cleanup)
        root = Path(temp.name)
        self.packs, self.bundled, self.output = root / "packs", root / "build", root / "staging"
        self.packs.mkdir()
        self.bundled.mkdir()
        self.name = "SKLUBOT-FIN03-animations-96.zip"
        self.first = "96/coeur-menthe-talk.webp"
        self.second = "96/lune-bleu-talk.webp"
        self.entries = {self.first: b"old", self.second: b"mirror"}
        (self.bundled / "96").mkdir()
        (self.bundled / self.first).write_bytes(b"bundled")
        self.pack()

    def pack(self):
        archive = self.packs / self.name
        files = []
        with zipfile.ZipFile(archive, "w") as z:
            for name, data in self.entries.items():
                path = runtime.PREFIX + name
                z.writestr(path, data)
                files.append(dict(path=path, sha256=sha(data), bytes=len(data), pack=self.name))
        desc = dict(name=self.name, files=len(files), bytes=archive.stat().st_size, sha256=sha(archive.read_bytes()))
        self.manifest = json.dumps(dict(packs=[desc], files=files)).encode()
        (self.packs / runtime.MANIFEST).write_bytes(self.manifest)

    def settings(self):
        effective = {self.first: sha(b"bundled"), self.second: sha(b"mirror")}
        return patch.multiple(runtime, MANIFEST_SHA=sha(self.manifest), PACKS=1, FILES=2, BUNDLED=1,
                              MIRROR_SHA=runtime.fingerprint({self.second: effective[self.second]}, runtime.PREFIX),
                              SERVED_SHA=runtime.fingerprint(effective, "/companions/anim/"))

    def test_roundtrip_and_recheck(self):
        with self.settings():
            runtime.stage(self.packs, self.output, self.bundled)
            mirror = self.output / "companions/anim"
            self.assertFalse((mirror / self.first).exists())
            self.assertEqual((self.bundled / self.first).read_bytes(), b"bundled")
            self.assertEqual((mirror / self.second).read_bytes(), b"mirror")
            runtime.verify(mirror, self.bundled)
            (mirror / self.second).write_bytes(b"changed")
            with self.assertRaises(ValueError):
                runtime.verify(mirror, self.bundled)

    def test_empty_or_misplaced_mirror(self):
        self.output.mkdir()
        with self.settings(), self.assertRaises(ValueError):
            runtime.verify(self.output, self.bundled)

    def test_wrong_pack_or_manifest_never_publishes(self):
        for name in (self.name, runtime.MANIFEST):
            self.pack()
            with self.settings(), self.assertRaises(ValueError):
                (self.packs / name).write_bytes(b"bad")
                runtime.stage(self.packs, self.output, self.bundled)
            self.assertFalse(self.output.exists())

    def test_detects_build_drift_and_cleans_scratch(self):
        (self.bundled / self.first).write_bytes(b"wrong")
        with self.settings(), self.assertRaises(ValueError):
            runtime.stage(self.packs, self.output, self.bundled)
        self.assertEqual(set(self.output.parent.iterdir()), {self.packs, self.bundled})

    def test_never_overwrites_a_previous_volume(self):
        self.output.mkdir()
        marker = self.output / "keep"
        marker.write_bytes(b"original")
        with self.settings(), self.assertRaises(FileExistsError):
            runtime.stage(self.packs, self.output, self.bundled)
        self.assertEqual(marker.read_bytes(), b"original")

    def test_invalid_member_even_in_trusted_fixture(self):
        self.entries = {self.first: b"old", "../escape.webp": b"no"}
        self.pack()
        with self.settings(), self.assertRaises(ValueError):
            runtime.stage(self.packs, self.output, self.bundled)
        self.assertFalse(self.output.exists())

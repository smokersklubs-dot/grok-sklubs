"""Real-weights tests require PINNED_MODNET and NASA_PORTRAIT local files."""
import hashlib
import os
from pathlib import Path
import tempfile
import unittest

import numpy as np
from PIL import Image
import modnet

MODEL = Path(os.environ["PINNED_MODNET"])
FIXTURE = Path(os.environ["NASA_PORTRAIT"])
FIXTURE_SHA = "88431cd9653ccd539741b555fb0a46b61558b301d4110412b5bc28b5e3ea6cb5"


class CutoutTests(unittest.TestCase):
    def setUp(self):
        self.temp = tempfile.TemporaryDirectory()
        self.addCleanup(self.temp.cleanup)
        self.directory = Path(self.temp.name)
        assert hashlib.sha256(FIXTURE.read_bytes()).hexdigest() == FIXTURE_SHA
        self.source = self.directory / "source.png"
        self.source.write_bytes(FIXTURE.read_bytes())
        self.dest = self.directory / "cutout.png"

    def test_real_portrait(self):
        original = self.source.read_bytes()
        modnet.run(self.source, self.dest, MODEL, enabled=True)
        a = np.array(Image.open(self.dest))
        self.assertEqual(a.shape, (512, 512, 4))
        np.testing.assert_array_equal(a[:, :, :3], np.array(Image.open(self.source).convert("RGB")))
        self.assertGreater(a[95:140, 195:245, 3].mean(), 240)
        self.assertLess(a[20:65, 465:505, 3].mean(), 20)
        self.assertTrue(((a[:, :, 3] > 0) & (a[:, :, 3] < 255)).any())
        self.assertEqual(original, self.source.read_bytes())

    def test_non_square_existing_alpha(self):
        x = np.array(Image.open(self.source).crop((0, 0, 512, 384)).convert("RGBA"))
        x[300:325, 125:150, 3] = 0
        x[325:350, 125:150, 3] = 128
        Image.fromarray(x).save(self.source)
        original = self.source.read_bytes()
        modnet.run(self.source, self.dest, MODEL, enabled=True)
        a = np.array(Image.open(self.dest))
        self.assertEqual(a.shape, x.shape)
        np.testing.assert_array_equal(a[:, :, :3], x[:, :, :3])
        self.assertTrue((a[:, :, 3] <= x[:, :, 3]).all())
        self.assertEqual(a[300:325, 125:150, 3].max(), 0)
        self.assertGreater(a[325:350, 125:150, 3].mean(), 100)
        self.assertEqual(self.source.read_bytes(), original)

    def test_disabled_missing_and_corrupt_weights(self):
        with self.assertRaisesRegex(ValueError, "disabled"):
            modnet.run(self.source, self.dest, MODEL)
        with self.assertRaises(ValueError):
            modnet.run(self.source, self.dest, self.directory / "missing", enabled=True)
        bad = self.directory / "bad.onnx"
        data = bytearray(MODEL.read_bytes())
        data[-1] ^= 1
        bad.write_bytes(data)
        with self.assertRaisesRegex(ValueError, "checksum"):
            modnet.run(self.source, self.dest, bad, enabled=True)
        self.assertFalse(self.dest.exists())

    def test_existing_destination_source_unchanged(self):
        self.dest.write_bytes(b"existing")
        with self.assertRaises(FileExistsError):
            modnet.run(self.source, self.dest, MODEL, enabled=True)
        with self.assertRaises(FileExistsError):
            modnet.run(self.source, self.source, MODEL, enabled=True)
        self.assertEqual(self.dest.read_bytes(), b"existing")
        self.assertEqual(self.source.read_bytes(), FIXTURE.read_bytes())

    def test_tiny_budget_rejects_without_output(self):
        with self.assertRaisesRegex(ValueError, "output budget"):
            modnet.run(self.source, self.dest, MODEL, enabled=True, max_png_bytes=10)
        self.assertFalse(self.dest.exists())
        self.assertEqual(list(self.directory.glob(".cutout-*")), [])
        self.assertEqual(self.source.read_bytes(), FIXTURE.read_bytes())

    def test_invalid_animation_and_output(self):
        frames = [Image.new("RGBA", (12, 12), c) for c in ("red", "blue")]
        frames[0].save(self.source, save_all=True, append_images=[frames[1]], duration=50)
        with self.assertRaisesRegex(ValueError, "animated"):
            modnet.run(self.source, self.dest, MODEL, enabled=True)
        self.source.write_bytes(b"invalid")
        with self.assertRaises(OSError):
            modnet.run(self.source, self.dest, MODEL, enabled=True)
        self.assertFalse(self.dest.exists())


if __name__ == "__main__":
    unittest.main()

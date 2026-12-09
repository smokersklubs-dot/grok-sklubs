"""Real FFmpeg mux/decode tests with generated frames, not model inference."""
import subprocess
import tempfile
import unittest
from pathlib import Path
from preview_mux import encode_preview, probe


class PreviewMuxTests(unittest.TestCase):
    def run_case(self, audio):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            subprocess.run(["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=64x48:r=4:d=2", "-frames:v", "8", "-threads", "1", "-start_number", "0", str(root / "frame-%06d.png")], check=True, timeout=20)
            source = root / "source.mp4"
            args = ["ffmpeg", "-v", "error", "-f", "lavfi", "-i", "testsrc2=s=64x48:r=24:d=2"]
            if audio:
                args += ["-f", "lavfi", "-i", "sine=frequency=440:sample_rate=48000:duration=1.2", "-c:a", "aac"]
            subprocess.run([*args, "-c:v", "libx264", "-pix_fmt", "yuv420p", "-threads", "1", str(source)], check=True, timeout=20)
            output = root / "out.mp4"
            result = encode_preview(source, root, output, (64, 48))
            self.assertEqual(result["audio_present"], audio)
            self.assertTrue(result["decoded"])
            if audio:
                self.assertAlmostEqual(result["audio_duration_seconds"], 2, delta=.08)
                self.assertAlmostEqual(result["audio_start_seconds"], 0, delta=.08)
                # Confirm real source tone remains audible and tail is padded with silence.
                pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", str(output), "-map", "0:a:0", "-ac", "1", "-ar", "48000", "-f", "s16le", "pipe:1"], check=True, stdout=subprocess.PIPE, timeout=10).stdout
                from array import array
                samples = array("h", pcm)
                self.assertGreater(max(abs(v) for v in samples[4800:24000]), 500)
                self.assertLess(max(abs(v) for v in samples[72000:84000]), 100)
            else:
                self.assertIsNone(result["audio_duration_seconds"])
            self.assertEqual(len([s for s in probe(output)["streams"] if s["codec_type"] == "video"]), 1)
            with self.assertRaisesRegex(ValueError, "GEOMETRY"):
                encode_preview(source, root, root / "wrong.mp4", (32, 24))

    def test_audio_and_padding(self):
        self.run_case(True)

    def test_silent_video(self):
        self.run_case(False)


if __name__ == "__main__":
    unittest.main()

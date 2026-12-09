import subprocess
import tempfile
import unittest
from fractions import Fraction
from pathlib import Path
from preview_mux import encode_preview, probe
from video_timing import source_cfr, frame_times


class CfrMuxTests(unittest.TestCase):
    def test_roundtrip(self):
        for rate, count in [('24', 48), ('30000/1001', 60)]:
            with self.subTest(rate=rate), tempfile.TemporaryDirectory() as td:
                root = Path(td)
                source, output = root / 'source.mp4', root / 'out.mp4'
                subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=64x48:r=' + rate, '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=1.2', '-frames:v', str(count), '-c:v', 'libx264', '-threads', '1', '-c:a', 'aac', str(source)], check=True, timeout=20)
                stream = next(s for s in probe(source)['streams'] if s['codec_type'] == 'video')
                actual_rate, actual_count = source_cfr(source, stream)
                self.assertEqual((actual_rate, actual_count), (Fraction(rate), count))
                subprocess.run(['ffmpeg', '-v', 'error', '-i', str(source), '-map', '0:v:0', '-vsync', '0', '-threads', '1', '-start_number', '0', str(root / 'frame-%06d.png')], check=True, timeout=20)
                evidence = encode_preview(source, root, output, (64, 48), rate=actual_rate, count=count, preserve_cfr=True)
                self.assertTrue(evidence['audio_present'] and evidence['decoded'])
                self.assertAlmostEqual(evidence['audio_duration_seconds'], float(count / actual_rate), delta=.08)
                self.assertEqual(len(frame_times(source)), len(frame_times(output)))
                self.assertTrue(all(abs(a-b) <= Fraction(1, 1000) for a,b in zip(frame_times(source), frame_times(output))))


if __name__ == '__main__':
    unittest.main()

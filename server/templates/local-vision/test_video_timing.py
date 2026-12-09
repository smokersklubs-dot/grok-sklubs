import json
import subprocess
import tempfile
import unittest
from fractions import Fraction
from pathlib import Path
from video_timing import source_cfr, check_cfr, frame_times


class TimingTests(unittest.TestCase):
    def test_real_fractional_and_integer_rates(self):
        with tempfile.TemporaryDirectory() as td:
            for rate, count in [('24', 48), ('30000/1001', 60)]:
                path = Path(td) / ('clip-' + str(count) + '.mp4')
                subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=64x48:r=' + rate, '-frames:v', str(count), '-c:v', 'libx264', '-threads', '1', str(path)], check=True, timeout=20)
                stream = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', str(path)]))['streams'][0]
                self.assertEqual(source_cfr(path, stream), (Fraction(rate), count))
                check_cfr(frame_times(path), Fraction(rate), count)

    def test_reject_irregular_and_missing_timestamps(self):
        for times in [[Fraction(0), Fraction(1, 24), Fraction(3, 24)], [Fraction(0), Fraction(1, 24)]]:
            with self.assertRaisesRegex(ValueError, 'CFR_TIMESTAMPS'):
                check_cfr(times, Fraction(24), 3)


if __name__ == '__main__':
    unittest.main()

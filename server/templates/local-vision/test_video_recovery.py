"""Qualification of process loss and durable frame recovery, with synthetic FFmpeg frames.
No neural inference, scheduler, remote worker or production admission is exercised.
"""
import fcntl
import hashlib
import json
import os
import signal
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path
from frame_checkpoint import FrameCheckpoint

COUNT = 8
IDENTITY = hashlib.sha256(b'synthetic-recovery-fixture-v1').hexdigest()


def worker(root, source, stop_after):
    with (root / 'video.lock').open('a+b') as lock:
        fcntl.flock(lock, fcntl.LOCK_EX | fcntl.LOCK_NB)
        cache = FrameCheckpoint(root, IDENTITY, COUNT)
        reused = processed = 0
        for i in range(COUNT):
            if cache.read(i) is not None:
                reused += 1
                continue
            cache.save(i, (source / f'frame-{i:06d}.png').read_bytes())
            processed += 1
            if processed == stop_after:
                os.kill(os.getpid(), signal.SIGKILL)
        print(json.dumps({'reused': reused, 'processed': processed}))


class RecoveryTests(unittest.TestCase):
    def test_kill_resume_repair_and_decode(self):
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            source, job = base / 'source', base / 'job'
            source.mkdir(mode=0o700)
            job.mkdir(mode=0o700)
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=64x48:r=4:d=2', '-frames:v', str(COUNT), '-threads', '1', '-start_number', '0', str(source / 'frame-%06d.png')], check=True, timeout=20)
            command = [sys.executable, str(Path(__file__).resolve()), '--worker', str(job), str(source)]
            crashed = subprocess.run(command + ['3'], capture_output=True, timeout=20)
            self.assertEqual(crashed.returncode, -signal.SIGKILL, crashed.stderr)
            cache = FrameCheckpoint(job, IDENTITY, COUNT)
            self.assertEqual(sum(cache.read(i) is not None for i in range(COUNT)), 3)
            self.assertFalse((job / 'preview.mp4').exists())
            previous = [cache.path(i).stat().st_mtime_ns for i in range(3)]
            resumed = subprocess.check_output(command + ['0'], timeout=20)
            self.assertEqual(json.loads(resumed), {'reused': 3, 'processed': 5})
            self.assertEqual([cache.path(i).stat().st_mtime_ns for i in range(3)], previous)
            cache = FrameCheckpoint(job, IDENTITY, COUNT)
            cache.path(4).write_bytes(b'corrupted')
            self.assertEqual(json.loads(subprocess.check_output(command + ['0'], timeout=20)), {'reused': 7, 'processed': 1})
            cache = FrameCheckpoint(job, IDENTITY, COUNT)
            for i in range(COUNT):
                self.assertEqual(cache.read(i), (source / f'frame-{i:06d}.png').read_bytes())
            output = job / 'preview.mp4'
            subprocess.run(['ffmpeg', '-v', 'error', '-framerate', '4', '-start_number', '0', '-i', str(job / 'frame-%06d.png'), '-frames:v', str(COUNT), '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-threads', '1', str(output)], check=True, timeout=20)
            subprocess.run(['ffmpeg', '-v', 'error', '-xerror', '-i', str(output), '-f', 'null', '-'], check=True, timeout=20)
            report = json.loads(subprocess.check_output(['ffprobe', '-v', 'error', '-select_streams', 'v:0', '-show_streams', '-of', 'json', str(output)], timeout=10))
            self.assertEqual(int(report['streams'][0]['nb_frames']), COUNT)
            self.assertAlmostEqual(float(report['streams'][0]['duration']), 2, delta=.05)


if __name__ == '__main__':
    if len(sys.argv) == 5 and sys.argv[1] == '--worker':
        worker(Path(sys.argv[2]), Path(sys.argv[3]), int(sys.argv[4]))
    else:
        unittest.main()

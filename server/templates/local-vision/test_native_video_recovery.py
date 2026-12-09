"""Exercise the actual qualification pipeline with a deterministic inference substitute.
No ONNX, GPU or remote execution is claimed by this test.
"""
import hashlib
import json
import os
import signal
import struct
import subprocess
import sys
import tempfile
import types
import unittest
from pathlib import Path


MODEL = b'synthetic-model-fixture'
MODEL_SHA = hashlib.sha256(MODEL).hexdigest()


def worker(source, root, model, stop_after):
    stub = types.ModuleType('semantic_vision')
    stub.SR_SHA = MODEL_SHA
    def verified(path, digest, limit):
        data = Path(path).read_bytes()
        if len(data) > limit or hashlib.sha256(data).hexdigest() != digest:
            raise ValueError('MODEL_INTEGRITY')
        return data
    def rgba(raw, limit):
        if raw[:8] != b'\x89PNG\r\n\x1a\n':
            raise ValueError('PNG')
        size = struct.unpack('>II', raw[16:24])
        if not all(0 < n <= limit for n in size):
            raise ValueError('PNG_SIZE')
        return types.SimpleNamespace(size=size, raw=raw)
    stub.verified = verified
    stub.rgba = rgba
    stub.session = lambda path, sha, limit: verified(path, sha, limit)
    stub.upscale_frame = lambda im, engine: im.raw
    sys.modules['semantic_vision'] = stub
    import video_qualification as pipeline
    from frame_checkpoint import FrameCheckpoint
    save = FrameCheckpoint.save
    writes = 0
    def save_then_interrupt(cache, index, data):
        nonlocal writes
        save(cache, index, data)
        writes += 1
        if writes == stop_after:
            os.kill(os.getpid(), signal.SIGKILL)
    FrameCheckpoint.save = save_then_interrupt
    result = pipeline.run(source, root, model, preserve_cfr=True)
    print(json.dumps({**result, 'fixture_writes': writes}))


class NativeRecoveryTests(unittest.TestCase):
    def test_pipeline_restart_handoff_and_model_gate(self):
        from frame_checkpoint import FrameCheckpoint
        from checkpoint_transfer import export_checkpoint, import_checkpoint
        with tempfile.TemporaryDirectory() as td:
            base = Path(td)
            roots = [base / n for n in ('old', 'new', 'stage', 'clean')]
            for root in roots:
                root.mkdir(mode=0o700)
            old, new, stage, clean = roots
            source, model = base / 'source.mp4', base / 'model.onnx'
            model.write_bytes(MODEL)
            subprocess.run(['ffmpeg', '-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=64x48:r=4:d=2', '-f', 'lavfi', '-i', 'sine=frequency=440:sample_rate=48000:duration=2', '-c:v', 'libx264', '-threads', '1', '-c:a', 'aac', str(source)], check=True, timeout=20)
            def cmd(root, stop=0):
                return [sys.executable, str(Path(__file__).resolve()), '--worker', str(source), str(root), str(model), str(stop)]
            crash = subprocess.run(cmd(old, 3), capture_output=True, timeout=60)
            self.assertEqual(crash.returncode, -signal.SIGKILL, crash.stderr)
            state = json.loads((old / 'frames.json').read_text())
            self.assertEqual(len(state['frames']), 3)
            a = FrameCheckpoint(old, state['identity'], 8)
            b = FrameCheckpoint(new, state['identity'], 8)
            sha = export_checkpoint(a, stage, 'owner1', 'mission1')
            self.assertEqual(import_checkpoint(b, stage, 'owner1', 'mission1', sha)['imported'], 3)
            resumed = json.loads(subprocess.check_output(cmd(new), timeout=60))
            self.assertEqual((resumed['reused'], resumed['fixture_writes']), (3, 5))
            self.assertTrue(resumed['decoded'] and resumed['audio_present'])
            baseline = json.loads(subprocess.check_output(cmd(clean), timeout=60))
            self.assertEqual(baseline['fixture_writes'], 8)
            b = FrameCheckpoint(new, state['identity'], 8)
            c = FrameCheckpoint(clean, state['identity'], 8)
            self.assertEqual([b.read(i) for i in range(8)], [c.read(i) for i in range(8)])
            output = new / 'preview.mp4'
            previous = hashlib.sha256(output.read_bytes()).hexdigest()
            model.write_bytes(b'wrong')
            refused = subprocess.run(cmd(new), capture_output=True, timeout=60)
            self.assertNotEqual(refused.returncode, 0)
            self.assertIn(b'MODEL_INTEGRITY', refused.stderr)
            self.assertEqual(hashlib.sha256(output.read_bytes()).hexdigest(), previous)


if __name__ == '__main__':
    if len(sys.argv) == 6 and sys.argv[1] == '--worker':
        worker(Path(sys.argv[2]), Path(sys.argv[3]), Path(sys.argv[4]), int(sys.argv[5]))
    else:
        unittest.main()

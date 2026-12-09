import json
from pathlib import Path
import tempfile
import unittest
from unittest.mock import patch
import worker

def request(**changes):
    p=dict(version=1,operation="blender-render",shape="sphere",color="#aaccee",size=128,frames=4,format="glb")
    p.update(changes)
    return json.dumps(p).encode()

class WorkerTests(unittest.TestCase):
    def test_valid(self):
        for op in worker.OPERATIONS:
            self.assertEqual(worker.parse(request(operation=op))["operation"],op)
    def test_reject_unknown_and_injection(self):
        for p in [dict(command="sh"),dict(operation="shell"),dict(color='";OS.execute("sh")'),dict(shape="../../etc/passwd"),dict(format="py"),dict(size=9999),dict(frames=0),dict(version=True)]:
            with self.subTest(p=p), self.assertRaises((ValueError,TypeError)):
                worker.parse(request(**p))
    def test_duplicate_and_large(self):
        for raw in [b'{"version":1,"version":1}',b"x"*8193]:
            with self.assertRaises(ValueError):worker.parse(raw)
    def test_output_must_be_empty(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d);(out/"x").write_text("x")
            with self.assertRaises(ValueError):worker.execute(request(),out)
    def test_symlink_refused(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d);(out/"escape").symlink_to("/etc/passwd")
            with self.assertRaises(ValueError):worker.manifest(out)
    def test_missing_expected_artifact_refused(self):
        with tempfile.TemporaryDirectory() as d,patch("worker.run_command"):
            with self.assertRaises(ValueError):worker.execute(request(),Path(d))
    def test_manifest_digest(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d);(out/"a.glb").write_bytes(b"abc")
            self.assertEqual(worker.manifest(out),[{"path":"a.glb","bytes":3,"sha256":worker.digest(b"abc")}])
    def test_ffmpeg_fixed_args_and_result(self):
        with tempfile.TemporaryDirectory() as d:
            out=Path(d)
            def fake(argv,timeout,cwd):
                self.assertEqual(argv[0],"/usr/bin/ffmpeg")
                self.assertIn("-nostdin",argv)
                self.assertEqual(timeout,30)
                (out/"preview.mp4").write_bytes(b"fixture")
            with patch("worker.run_command",side_effect=fake):
                result=worker.execute(request(operation="ffmpeg-video"),out)
            self.assertFalse(result["productionQualified"])
            self.assertTrue((out/"manifest.json").is_file())
    def test_timeout(self):
        import sys
        import subprocess
        with tempfile.TemporaryDirectory() as d:
            with self.assertRaises(subprocess.TimeoutExpired):
                worker.run_command([sys.executable,"-c","import time;time.sleep(10)"],0.1,Path(d))
if __name__=="__main__":
    unittest.main()

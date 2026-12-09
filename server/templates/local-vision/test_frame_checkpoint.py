import tempfile, unittest
from pathlib import Path
from frame_checkpoint import FrameCheckpoint

class CheckpointTests(unittest.TestCase):
    def test_resume_and_repair(self):
        with tempfile.TemporaryDirectory() as td:
            a=FrameCheckpoint(td,"a"*64,3)
            a.save(0,b"first")
            a.save(1,b"second")
            b=FrameCheckpoint(td,"a"*64,3)
            self.assertEqual(b.read(0),b"first")
            self.assertIsNone(b.read(2))
            b.path(1).write_bytes(b"corrupt")
            self.assertIsNone(b.read(1))
            b.save(1,b"repaired")
            self.assertEqual(FrameCheckpoint(td,"a"*64,3).read(1),b"repaired")
            with self.assertRaises(ValueError): FrameCheckpoint(td,"b"*64,3)
            with self.assertRaises(ValueError): FrameCheckpoint(td,"a"*64,2)
    def test_limits_and_symlink(self):
        with tempfile.TemporaryDirectory() as td:
            a=FrameCheckpoint(td,"a"*64,1)
            with self.assertRaises(ValueError): a.save(1,b"x")
            with self.assertRaises(ValueError): a.save(0,b"")
            a.save(0,b"x")
            a.path(0).unlink()
            target=Path(td)/"other";target.write_bytes(b"x")
            a.path(0).symlink_to(target)
            self.assertIsNone(a.read(0))
            a.save(0,b"y")
            self.assertEqual(target.read_bytes(),b"x")
            self.assertEqual(a.read(0),b"y")
if __name__=="__main__": unittest.main()

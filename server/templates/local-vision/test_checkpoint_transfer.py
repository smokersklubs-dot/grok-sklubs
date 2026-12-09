import tempfile
import unittest
from pathlib import Path
from frame_checkpoint import FrameCheckpoint
from checkpoint_transfer import export_checkpoint, import_checkpoint


class TransferTests(unittest.TestCase):
    def setUp(self):
        self.tmp = tempfile.TemporaryDirectory()
        self.addCleanup(self.tmp.cleanup)
        base = Path(self.tmp.name)
        self.src, self.dst, self.stage = [base / n for n in ('src', 'dst', 'stage')]
        for path in (self.src, self.dst, self.stage):
            path.mkdir(mode=0o700)
        self.source = FrameCheckpoint(self.src, 'a'*64, 8)
        self.target = FrameCheckpoint(self.dst, 'a'*64, 8)
        for i in range(3):
            self.source.save(i, bytes([i+1])*16)
        self.sha = export_checkpoint(self.source, self.stage, 'owner1', 'mission1')

    def accept(self, owner='owner1', mission='mission1', sha=None):
        return import_checkpoint(self.target, self.stage, owner, mission, self.sha if sha is None else sha)

    def test_partial_transfer_and_idempotent_retry(self):
        self.assertEqual(self.accept(), {'imported': 3, 'reused': 0, 'remaining': 5})
        self.assertEqual(self.accept(), {'imported': 0, 'reused': 3, 'remaining': 5})
        for i in range(3):
            self.assertEqual(self.target.read(i), self.source.read(i))

    def test_scope_and_digest_refusal(self):
        for kwargs in ({'owner': 'other'}, {'mission': 'other'}, {'sha': '0'*64}):
            with self.assertRaises(ValueError):
                self.accept(**kwargs)
        self.assertEqual(self.target.state['frames'], {})

    def test_corruption_and_conflict_do_not_import(self):
        frame = self.stage / 'frame-000002.png'
        frame.write_bytes(b'wrong')
        with self.assertRaises(ValueError):
            self.accept()
        self.assertEqual(self.target.state['frames'], {})
        frame.write_bytes(self.source.read(2))
        self.target.save(2, b'different')
        with self.assertRaisesRegex(ValueError, 'TRANSFER_CONFLICT'):
            self.accept()
        self.assertIsNone(self.target.read(0))
        self.assertEqual(self.target.read(2), b'different')

    def test_symlink_refused(self):
        frame = self.stage / 'frame-000001.png'
        frame.unlink()
        frame.symlink_to(self.source.path(1))
        with self.assertRaises(OSError):
            self.accept()
        self.assertEqual(self.target.state['frames'], {})


if __name__ == '__main__':
    unittest.main()

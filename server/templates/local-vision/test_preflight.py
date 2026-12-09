import hashlib
import tempfile
import unittest
from pathlib import Path
from preflight import verify, report


class PreflightTests(unittest.TestCase):
    def test_artifacts(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            data = b'fixture'
            digest = hashlib.sha256(data).hexdigest()
            self.assertEqual(verify(root, 'a', digest, 10)['status'], 'missing')
            (root / 'a').write_bytes(data)
            self.assertEqual(verify(root, 'a', digest, 10)['status'], 'verified')
            self.assertEqual(verify(root, 'a', '0'*64, 10)['status'], 'digest-mismatch')
            self.assertEqual(verify(root, 'a', digest, 2)['status'], 'invalid-size-or-type')
            self.assertEqual(verify(root, 'a', digest, 10, exact=True)['status'], 'invalid-size-or-type')
            self.assertEqual(verify(root, 'a', '', 10)['status'], 'unreviewed-digest')
            (root / 'link').symlink_to(root / 'a')
            self.assertEqual(verify(root, 'link', digest, 10)['status'], 'unreadable-or-unsafe')
            (root / 'dir').mkdir()
            self.assertEqual(verify(root, 'dir', digest, 10)['status'], 'unreadable-or-unsafe')

    def test_git_blob_and_fail_closed(self):
        with tempfile.TemporaryDirectory() as td:
            root = Path(td)
            data = b'labels\n'
            (root / 'labels').write_bytes(data)
            digest = hashlib.sha1(b'blob ' + str(len(data)).encode() + b'\0' + data).hexdigest()
            self.assertEqual(verify(root, 'labels', digest, 100, 'git-blob-sha1')['status'], 'verified')
            result = report(root, '')
            self.assertFalse(result['artifacts_verified'])
            self.assertFalse(result['inference_executed'])
            self.assertFalse(result['production_ready'])
            self.assertEqual(result['files'][-1]['status'], 'unreviewed-digest')


if __name__ == '__main__':
    unittest.main()

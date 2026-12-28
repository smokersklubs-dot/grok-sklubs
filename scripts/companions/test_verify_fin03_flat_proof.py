import hashlib, importlib.util, io, unittest
from pathlib import Path
spec=importlib.util.spec_from_file_location('verify',Path(__file__).with_name('verify-fin03-flat-proof.py')); m=importlib.util.module_from_spec(spec); spec.loader.exec_module(m)
class Verify(unittest.TestCase):
    def test_exact_stream_and_bounded_blocks(self):
        data=b'a'*m.BLOCK+b'b'*17; sha=hashlib.sha256(data).hexdigest()
        self.assertEqual(m.verify_stream(io.BytesIO(data),len(data),sha),[hashlib.sha256(data[:m.BLOCK]).hexdigest(),hashlib.sha256(data[m.BLOCK:]).hexdigest()])
    def test_wrong_hash_short_long(self):
        sha=hashlib.sha256(b'xx').hexdigest()
        for data in (b'x',b'xy',b'xxx'):
            with self.assertRaises(ValueError): m.verify_stream(io.BytesIO(data),2,sha)
    def test_exact_original_allowlist(self):
        rows=m.expected_archives();self.assertEqual(len(rows),40);self.assertEqual(sum(r['bytes'] for r in rows),4510587224)
if __name__=='__main__': unittest.main()

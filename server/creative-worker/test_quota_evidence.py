import unittest
from quota_evidence import MIB, require_denial


class QuotaEvidenceTests(unittest.TestCase):
    def facts(self, **patch):
        return {'hardBytes': 64*MIB, 'hardInodes': 1024, 'usedBytes': 63*MIB,
                'usedInodes': 1024, 'enforced': True, **patch}

    def test_project_errno_variants(self):
        for errno in ('EDQUOT', 'ENOSPC'):
            for mode in ('bytes', 'inodes'):
                self.assertEqual(require_denial(mode, errno, self.facts(), 200*MIB, 3000)['errno'], errno)

    def test_global_exhaustion_refused(self):
        for free_bytes, free_inodes in ((79*MIB, 3000), (200*MIB, 1099)):
            with self.assertRaisesRegex(ValueError, 'global filesystem'):
                require_denial('bytes', 'ENOSPC', self.facts(), free_bytes, free_inodes)

    def test_wrong_usage_or_envelope_refused(self):
        for mode, patch in (('bytes', {'usedBytes': 1}), ('bytes', {'usedBytes': 65*MIB}),
                            ('inodes', {'usedInodes': 1}), ('inodes', {'usedInodes': 1025}),
                            ('bytes', {'enforced': False}), ('bytes', {'hardBytes': 32*MIB})):
            with self.assertRaises(ValueError):
                require_denial(mode, 'ENOSPC', self.facts(**patch), 200*MIB, 3000)

    def test_success_or_unrelated_error_not_denial(self):
        for result in ('success', 'EIO', 'EACCES'):
            with self.assertRaises(ValueError):
                require_denial('bytes', result, self.facts(), 200*MIB, 3000)


if __name__ == '__main__':
    unittest.main()

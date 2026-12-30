import importlib.util
from datetime import datetime, timezone, timedelta
from pathlib import Path
import unittest

spec = importlib.util.spec_from_file_location("guard", Path(__file__).with_name("ollobu-kaggle-quota-guard.py"))
guard = importlib.util.module_from_spec(spec)
spec.loader.exec_module(guard)


class QuotaGuardTest(unittest.TestCase):
    def setUp(self):
        self.now = datetime(2026, 12, 30, 18, 30, tzinfo=timezone.utc)
        self.snapshot = {
            "observed_at": self.now.isoformat(), "remaining_seconds": 25*3600+22*60,
            "account_no_active_gpu_jobs_verified": True,
            "notebooks": {
                name: {"draft_session_off": True, "latest_status": "successful",
                       "latest_version": 3 if "gpu-benchmark" in name else 5}
                for name in guard.ALLOWED
            }
        }
        self.proposal = dict(notebook="stickersklubs/ollobu-media-benchmark-t4x2", version=6,
                             runtime_limit_seconds=900, failure_evidence="T2V V5 object cropped",
                             failure_reproduced=True, minimal_changed_case_only=True,
                             explicit_approval=True, runtime_stop_verified=True,
                             free_gpu_only=True, no_private_code_transfer=True)

    def errors(self):
        return guard.check(self.snapshot, self.proposal, now=self.now)

    def test_valid_review_only(self):
        self.assertEqual(self.errors(), [])

    def test_running_or_queued_or_unknown(self):
        for status in ("running", "queued", "unknown", None):
            self.snapshot["notebooks"][self.proposal["notebook"]]["latest_status"] = status
            self.assertTrue(self.errors())

    def test_duplicate_and_out_of_sequence(self):
        for version in (3, 5, 7, True, None):
            self.proposal["version"] = version
            self.assertTrue(self.errors())

    def test_unknown_account_activity(self):
        self.snapshot["account_no_active_gpu_jobs_verified"] = False
        self.assertTrue(self.errors())

    def test_draft_session_active(self):
        for name in guard.ALLOWED:
            self.snapshot["notebooks"][name]["draft_session_off"] = False
            self.assertTrue(self.errors())

    def test_expired_evidence(self):
        for at in (self.now-timedelta(minutes=6), self.now+timedelta(seconds=1)):
            self.snapshot["observed_at"] = at.isoformat()
            self.assertTrue(self.errors())

    def test_reserve_and_limit(self):
        self.snapshot["remaining_seconds"] = 4499
        self.assertTrue(self.errors())
        self.snapshot["remaining_seconds"] = 4500
        self.assertEqual(self.errors(), [])
        self.proposal["runtime_limit_seconds"] = 901
        self.assertTrue(self.errors())

    def test_missing_confirmations_each_refused(self):
        for key in ("failure_reproduced", "minimal_changed_case_only", "explicit_approval",
                    "runtime_stop_verified", "free_gpu_only", "no_private_code_transfer"):
            self.proposal[key] = False
            self.assertTrue(self.errors())
            self.proposal[key] = True
        self.proposal["failure_evidence"] = ""
        self.assertTrue(self.errors())

    def test_outside_notebook(self):
        self.proposal["notebook"] = "elsewhere/unknown"
        self.assertTrue(self.errors())

    def test_data_missing(self):
        self.snapshot.pop("notebooks")
        self.assertTrue(self.errors())
        self.assertTrue(guard.check(None, None, now=self.now))


if __name__ == "__main__":
    unittest.main()

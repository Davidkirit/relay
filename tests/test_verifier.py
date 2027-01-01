import shutil
import tempfile
import unittest
from pathlib import Path
from unittest import mock

from engine import scripts, verifier

LOCK = verifier.fingerprint()
GOOD = "\n\n".join(scripts.AGENT_A)


class Verify(unittest.TestCase):
    def test_both_agents_pass_everything(self):
        for pieces in (scripts.AGENT_A, scripts.AGENT_B):
            result = verifier.verify("\n\n".join(pieces), 2, LOCK)
            self.assertEqual((result["passed"], result["tests"]), (True, 9), result["output"])

    def test_wrong_work_fails(self):
        code = scripts.AGENT_A[0] + "\n\n" + scripts.WRONG_TOTAL
        self.assertTrue(verifier.verify(code, 0, LOCK)["passed"])
        self.assertFalse(verifier.verify(code, 1, LOCK)["passed"])

    def test_breaking_earlier_work_fails(self):
        code = GOOD + "\n\ndef subtotal(items):\n    return 1\n"
        self.assertFalse(verifier.verify(code, 0, LOCK)["passed"])

    def test_broken_or_empty_code_fails(self):
        for code in ("", "def subtotal(:", "import missing_module"):
            self.assertFalse(verifier.verify(code, 0, LOCK)["passed"])

    def test_exiting_early_is_not_a_pass(self):
        self.assertFalse(verifier.verify("import os\nos._exit(0)", 0, LOCK)["passed"])

    def test_endless_code_is_stopped(self):
        with mock.patch.object(verifier, "TIME_LIMIT", 1):
            result = verifier.verify("while True: pass", 0, LOCK)
        self.assertFalse(result["passed"])
        self.assertIn("Stopped", result["output"])

    def test_changed_tests_are_refused(self):
        with tempfile.TemporaryDirectory() as tmp:
            task = Path(tmp) / "task"
            shutil.copytree(verifier.TASK, task)
            self.assertEqual(verifier.fingerprint(task), LOCK)
            (task / "tests/test_1_subtotal.py").write_text("")
            with self.assertRaises(verifier.TestsChanged):
                verifier.verify(GOOD, 0, LOCK, task)

    def test_explains_a_failure_without_file_paths(self):
        code = scripts.AGENT_A[0] + "\n\n" + scripts.WRONG_TOTAL
        why = verifier.explain(verifier.verify(code, 1, LOCK)["output"])
        self.assertEqual(why, {"tests": ["test_rounds_tax_down"], "reason": "549 != 548"})
        self.assertIn(why["tests"][0], verifier.list_checks()[1])

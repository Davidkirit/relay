"""Runs the locked tests against submitted code.

This is not a secure sandbox. It limits time and strips the environment, but
submitted code still runs as the current user, so only run agents you trust.
"""
import hashlib
import json
import re
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

TASK = Path(__file__).resolve().parent.parent / "task"
TIME_LIMIT = 20

RUNNER = (
    "import sys, unittest; sys.path.insert(0, '.');"
    "s = unittest.defaultTestLoader.loadTestsFromNames(sys.argv[1:]);"
    "r = unittest.TextTestRunner(verbosity=0).run(s);"
    "sys.exit(0 if r.wasSuccessful() and r.testsRun else 1)"
)


def load_task(task=TASK):
    return json.loads((task / "requirements.json").read_text())


def list_checks(task=TASK):
    """The test names of each milestone, for showing what the work has to pass."""
    return [re.findall(r"def (test_\w+)", (task / "tests" / m["tests"]).read_text())
            for m in load_task(task)["milestones"]]


def explain(output):
    """Which tests failed, and the first reason. Leaves out tracebacks and file paths."""
    reason = re.search(r"^AssertionError: (.+)$", output, re.M)
    return {"tests": re.findall(r"^(?:FAIL|ERROR): (test_\w+)", output, re.M),
            "reason": reason.group(1)[:160] if reason else ""}


def fingerprint(task=TASK):
    """SHA-256 over the requirements and every test, by name and content."""
    digest = hashlib.sha256()
    files = [task / "requirements.json"] + sorted((task / "tests").glob("*.py"))
    for path in files:
        body = path.read_bytes()
        digest.update(f"{path.name}\0{len(body)}\0".encode())
        digest.update(body)
    return digest.hexdigest()


class TestsChanged(Exception):
    """The tests on disk are not the ones the client funded."""


def verify(code, milestone, locked_fingerprint, task=TASK):
    """Test `code` against milestones 0..=milestone, so earlier work can't break.

    Returns {"passed": bool, "tests": int, "output": str}.
    """
    if fingerprint(task) != locked_fingerprint:
        raise TestsChanged("The tests changed after the job was funded.")
    spec = load_task(task)
    names = [m["tests"] for m in spec["milestones"][: milestone + 1]]
    with tempfile.TemporaryDirectory(prefix="relay-verify-") as tmp:
        for name in names:
            shutil.copy(task / "tests" / name, tmp)
        (Path(tmp) / spec["file"]).write_text(code, encoding="utf-8")
        command = [sys.executable, "-I", "-c", RUNNER] + [n[:-3] for n in names]
        try:
            done = subprocess.run(
                command, cwd=tmp, env={"PATH": "/usr/bin:/bin"}, timeout=TIME_LIMIT,
                stdout=subprocess.PIPE, stderr=subprocess.STDOUT,
                stdin=subprocess.DEVNULL,
            )
        except subprocess.TimeoutExpired:
            return {"passed": False, "tests": 0,
                    "output": f"Stopped after {TIME_LIMIT} seconds."}
    output = done.stdout.decode("utf-8", "replace")
    ran = re.search(r"^Ran (\d+) tests? in", output, re.M)
    # Exiting early with status 0 is not a pass: the summary has to be there too.
    passed = done.returncode == 0 and bool(ran) and output.rstrip().endswith("OK")
    return {"passed": passed, "tests": int(ran.group(1)) if ran else 0,
            "output": output[-4000:]}

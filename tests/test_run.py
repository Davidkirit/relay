import hashlib
import json
import tempfile
import threading
import time
import unittest
from pathlib import Path
from unittest import mock

from engine import run as run_module
from engine.agents import read_handover
from engine.chain import PracticeChain
from engine.run import Run


class Scenario(unittest.TestCase):
    def setUp(self):
        folder = tempfile.TemporaryDirectory()
        self.addCleanup(folder.cleanup)
        self.folder = Path(folder.name)
        self.chain = PracticeChain()

    def play(self, kill=(), **options):
        """Run a sped-up job, killing each (agent, milestone) when it gets there."""
        settings = {"timeout": 4, "deadline": 40, "pace": 0.08, **options}
        run = Run(self.chain, folder=self.folder, **settings)
        thread = threading.Thread(target=run.execute, daemon=True)
        thread.start()
        kill = list(kill)
        while thread.is_alive():
            view = run.view.snapshot()
            name = view["current"]
            if kill and kill[0][0] == name and view["status"] == "working":
                agent = view["agents"][name]
                if agent["milestone"] == kill[0][1] and agent["last_heard"] and run.kill_agent():
                    kill.pop(0)
            time.sleep(0.02)
        view = run.view.snapshot()
        self.assertIsNone(view["error"])
        return run, view

    def money(self):
        return [self.chain.balances[k] for k in ("agent-a", "agent-b", "client", "escrow")]

    def test_no_failure(self):
        _, view = self.play()
        self.assertEqual((view["status"], self.money()), ("complete", [20, 0, 980, 0]))
        self.assertIsNone(view["handover"])

    def test_the_demo(self):
        run, view = self.play(kill=[("agent-a", 1)])
        self.assertEqual((view["status"], self.money()), ("complete", [4, 16, 980, 0]))
        raw = next(self.folder.glob("*.json")).read_bytes()
        digest = hashlib.sha256(raw).hexdigest()
        self.assertEqual(self.chain.get_job(1)["handover_hash"], digest)
        package = json.loads(raw)
        self.assertIn("def subtotal", package["latest_code"])
        self.assertNotIn("def total", package["latest_code"])
        self.assertEqual(package["remaining_budget_dollars"], 16)
        self.assertEqual(package["tests_fingerprint"], run.tests_hash)
        self.assertEqual([m["milestone"] for m in package["completed_milestones"]], [1])
        self.assertEqual([m["milestone"] for m in package["outstanding_milestones"]], [2, 3])
        self.assertIn("check", [e["kind"] for e in view["events"]])

    def test_killed_before_finishing_anything(self):
        _, view = self.play(kill=[("agent-a", 0)])
        self.assertEqual((view["status"], self.money()), ("complete", [0, 20, 980, 0]))

    def test_wrong_work_is_not_paid_and_can_be_fixed(self):
        _, view = self.play(wrong_first=True)
        self.assertEqual([e["kind"] for e in view["events"]].count("fail"), 1)
        self.assertEqual(self.money(), [20, 0, 980, 0])

    def test_nobody_left_means_a_refund(self):
        _, view = self.play(kill=[("agent-a", 1), ("agent-b", 1)], deadline=12)
        self.assertEqual((view["status"], view["refunded"]), ("refunded", 16))
        self.assertEqual(self.money(), [4, 0, 996, 0])

    def test_a_slow_but_chatty_agent_is_replaced(self):
        source = run_module.AgentProcess

        # Milestone 1 takes 2.8 s and milestone 2 takes 7.2 s, past the 4 s timeout.
        def slow_a(name, pace, *rest):
            return source(name, pace * (5 if name == "agent-a" else 1), *rest)

        with mock.patch.object(run_module, "AgentProcess", slow_a):
            _, view = self.play()
        self.assertEqual((view["status"], self.money()), ("complete", [4, 16, 980, 0]))

    def test_a_tampered_handover_is_refused(self):
        path = self.folder / "handover.json"
        path.write_text("{}")
        with self.assertRaises(SystemExit):
            read_handover(path, "0" * 64)

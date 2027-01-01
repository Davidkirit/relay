"""Runs a job from funding to completion, recovery or refund."""
import threading
import time
from pathlib import Path

from engine import handover, verifier
from engine.agents import AgentProcess
from engine.calls import read, settle
from engine.chain import ChainError
from engine.view import NAMES, View

RUNS = Path(__file__).resolve().parent.parent / "runs"
ROSTER = ["agent-a", "agent-b"]


class Run:
    def __init__(self, chain, wrong_first=False, timeout=30, deadline=240,
                 pace=1.0, listener=None, folder=RUNS):
        self.chain, self.wrong_first, self.pace = chain, wrong_first, pace
        self.timeout, self.deadline_after = timeout, deadline
        self.pause = min(2.0, timeout / 10)
        self.folder = Path(folder)
        self.spec = verifier.load_task()
        self.tests_hash = verifier.fingerprint()
        self.view = View(chain, self.spec, self.tests_hash, listener)
        self.code, self.results = "", []
        self.job = self.job_id = self.process = self.package = None
        self._process_lock = threading.Lock()

    def kill_agent(self):
        """What the Kill Agent button does: ends the agent's process, nothing else.

        RELAY is not told. It has to notice the silence like it would for real.
        """
        with self._process_lock:
            if self.process is None or self.process.process.poll() is not None:
                return False
            self.process.kill()
            name = self.process.name
        self.view.agent(name, state="silent")
        self.view.event("kill", f"{NAMES[name]}’s process was killed.")
        return True

    def execute(self):
        try:
            self._execute()
        except Exception as error:
            self.view.set(status="failed", error=str(error))
            self.view.event("error", f"The run stopped: {error}")
        finally:
            self._stop_process()
            self.view.set(replace_at=None)

    def _execute(self):
        dollars = [m["dollars"] for m in self.spec["milestones"]]
        self.job_id, tx = self.chain.create_job(
            dollars, int(self.chain.now() + self.deadline_after), self.timeout, self.tests_hash)
        self._refresh()
        self.view.set(status="funded", job_id=self.job_id, deadline=self.job["deadline"])
        self.view.event("money", f"${sum(dollars)} is locked in escrow for job {self.job_id}.", tx)

        name = ROSTER[0]
        tx = settle(self.chain, self.job_id, lambda: self.chain.assign(self.job_id, name),
                    lambda job: job["agent"] == name, pause=self.pause)
        self.view.event("agent", f"{NAMES[name]} got the job.", tx)
        for position, name in enumerate(ROSTER):
            outcome = self._turn(name)
            if outcome == "complete":
                self.view.set(status="complete")
                self.view.event("done", "Every milestone passed. The job is complete.")
                return
            spare = ROSTER[position + 1:]
            if outcome == "deadline" or not spare or not self._hand_over(name, spare[0]):
                break
        self._refund()

    def _turn(self, name):
        """Let `name` work until the job is complete, its time is up, or the deadline."""
        self._refresh()
        path, digest = self.package or (None, None)
        with self._process_lock:
            self.process = AgentProcess(name, self.pace, path, digest,
                                        self.wrong_first and name == ROSTER[0])
        process = self.process
        self.view.set(status="working", current=name)
        self.view.agent(name, state="working", milestone=len(self.results), progress=0)
        while True:
            message = process.next_message(0.1)
            now = self.chain.now()
            if now >= self.job["deadline"]:
                return "deadline"
            if message and message.get("type") == "submit":
                outcome = self._judge(process, str(message.get("code", "")))
                if outcome:
                    return outcome
                continue
            if message:
                self._heard(name, message)
            # Checked even when messages arrive: being chatty is not progress.
            if now >= self.job["last_progress"] + self.timeout:
                return "timeout"

    def _heard(self, name, message):
        if message.get("type") == "accepted":
            self.view.event("agent", f"{NAMES[name]} checked the handover against its hash "
                                     "and started from the saved code.")
        self.view.agent(name, last_heard=time.time(), milestone=len(self.results),
                        progress=message.get("progress", 0))

    def _judge(self, process, code):
        """Test a submission and pay for it only if everything passes."""
        index, name = len(self.results), process.name
        self.view.milestone(index, state="testing", by=name, failure=None,
                            code=code[len(self.code):].strip() if code.startswith(self.code) else code)
        result = verifier.verify(code, index, self.tests_hash)
        if not result["passed"]:
            self.view.milestone(index, state="rejected", failure=verifier.explain(result["output"]))
            self.view.event("fail", f"{NAMES[name]} failed the milestone {index + 1} tests and got nothing.")
            process.answer(False, result["output"])
            return None
        try:
            tx = settle(self.chain, self.job_id,
                        lambda: self.chain.approve(self.job_id, index, name),
                        lambda job: job["next_milestone"] > index, pause=self.pause)
        except ChainError as error:
            if error.name == "DeadlinePassed":
                return "deadline"
            raise
        self.code = code
        self.results.append({"passed": True, "tests": result["tests"], "completed_by": name})
        self.view.pay(index, name, tx, result["tests"])
        self.view.event("money", f"Milestone {index + 1} passed {result['tests']} tests. "
                                 f"{NAMES[name]} got ${self.job['milestones'][index]}.", tx)
        self._refresh()
        if self.job["status"] == "Complete":
            self.view.agent(name, state="finished")
            return "complete"
        process.answer(True)
        return None

    def _hand_over(self, old, new):
        """Swap `old` for `new` on-chain. False if the deadline got there first."""
        self._stop_process()
        self.view.agent(old, state="replaced")
        self.view.set(status="handover", replace_at=None)
        self.view.event("agent", f"{NAMES[old]} ran out of time. Building the handover package.")
        package, raw, digest = handover.build(
            self.spec, self.job_id, NAMES[old], self.code, self.results,
            self.job["total"] - self.job["paid"], self.job["deadline"], self.tests_hash)
        self.folder.mkdir(parents=True, exist_ok=True)
        path = self.folder / f"handover-{self.chain.label}-{self.job_id}-{new}.json"
        path.write_bytes(raw)
        try:
            tx = settle(self.chain, self.job_id,
                        lambda: self.chain.reassign(self.job_id, new, digest),
                        lambda job: job["agent"] == new,
                        retry_on=("Network", "NotTimedOut"), pause=self.pause, tries=12)
        except ChainError as error:
            if error.name == "DeadlinePassed":
                return False
            raise
        self.package = (path, digest)
        self.view.set(handover={"package": package, "sha256": digest, "tx": tx})
        self.view.event("agent", f"{NAMES[new]} has the job. The handover hash is recorded.", tx)
        self._prove_locked_out(old)
        return True

    def _prove_locked_out(self, old):
        """Try to pay the replaced agent, to show that the contract refuses."""
        try:
            self.chain.approve(self.job_id, len(self.results), old)
        except ChainError as error:
            if error.name == "WrongAgent":
                self.view.event("check", f"Tried to pay {NAMES[old]} anyway. The contract refused.")
            return
        raise RuntimeError(f"The contract paid {old} after it was replaced.")

    def _refund(self):
        self._stop_process()
        self.view.set(status="waiting", replace_at=None)
        self.view.event("agent", "Nobody is left to finish. The unpaid money goes back at the deadline.")
        while self.chain.now() < self.job["deadline"]:
            time.sleep(min(0.2, self.pause))
        tx = settle(self.chain, self.job_id, lambda: self.chain.refund(self.job_id),
                    lambda job: job["status"] == "Refunded",
                    retry_on=("Network", "DeadlineNotReached"), pause=self.pause, tries=12)
        amount = self.job["total"] - self.job["paid"]
        self.view.set(status="refunded", refunded=amount)
        self.view.event("money", f"${amount} went back to the client.", tx)

    def _refresh(self):
        self.job = read(self.chain, self.job_id, self.pause)
        if self.job["status"] == "Active":
            self.view.set(replace_at=self.job["last_progress"] + self.timeout)

    def _stop_process(self):
        with self._process_lock:
            if self.process:
                self.process.kill()

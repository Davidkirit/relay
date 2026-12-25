"""The practice chain: the escrow contract's rules, in memory.

Both back ends offer the same methods. Milestones are counted from 0, amounts
are whole dollars, and every write returns a transaction hash or None.
"""
import time


class ChainError(Exception):
    """A refused or failed call. `name` matches the contract's error names."""

    def __init__(self, name, detail=""):
        super().__init__(f"{name}: {detail}" if detail else name)
        self.name = name
        self.detail = detail


class PracticeChain:
    label = "practice"
    contract_id = None

    def __init__(self, clock=time.time):
        self.clock = clock
        self.jobs = {}
        self.balances = {"client": 1000, "agent-a": 0, "agent-b": 0, "escrow": 0}

    def now(self):
        return self.clock()

    def _move(self, source, target, dollars):
        if self.balances[source] < dollars:
            raise ChainError("InsufficientBalance")
        self.balances[source] -= dollars
        self.balances[target] += dollars

    def _job(self, job_id):
        if job_id not in self.jobs:
            raise ChainError("JobNotFound")
        return self.jobs[job_id]

    def _working(self, job_id):
        job = self._job(job_id)
        if job["status"] != "Active":
            raise ChainError("NotActive")
        if self.now() >= job["deadline"]:
            raise ChainError("DeadlinePassed")
        return job

    def create_job(self, dollars, deadline, timeout, tests_hash):
        if not 1 <= len(dollars) <= 10:
            raise ChainError("BadMilestones")
        if min(dollars) <= 0:
            raise ChainError("BadAmount")
        if deadline <= self.now():
            raise ChainError("BadDeadline")
        if timeout <= 0:
            raise ChainError("BadTimeout")
        self._move("client", "escrow", sum(dollars))
        job_id = len(self.jobs) + 1
        self.jobs[job_id] = {
            "milestones": list(dollars), "next_milestone": 0, "paid": 0,
            "total": sum(dollars), "agent": None, "deadline": deadline,
            "timeout": timeout, "last_progress": self.now(),
            "tests_hash": tests_hash, "handover_hash": None, "status": "Funded",
        }
        return job_id, None

    def assign(self, job_id, agent):
        job = self._job(job_id)
        if job["status"] != "Funded":
            raise ChainError("AlreadyAssigned")
        if self.now() >= job["deadline"]:
            raise ChainError("DeadlinePassed")
        job.update(agent=agent, status="Active", last_progress=self.now())

    def approve(self, job_id, milestone, agent):
        job = self._working(job_id)
        if job["agent"] != agent:
            raise ChainError("WrongAgent")
        if milestone != job["next_milestone"]:
            raise ChainError("WrongMilestone")
        amount = job["milestones"][milestone]
        self._move("escrow", agent, amount)
        job["next_milestone"] += 1
        job["paid"] += amount
        job["last_progress"] = self.now()
        if job["next_milestone"] == len(job["milestones"]):
            job["status"] = "Complete"

    def reassign(self, job_id, agent, handover_hash):
        job = self._working(job_id)
        if job["agent"] == agent:
            raise ChainError("SameAgent")
        if self.now() < job["last_progress"] + job["timeout"]:
            raise ChainError("NotTimedOut")
        job.update(agent=agent, handover_hash=handover_hash, last_progress=self.now())

    def refund(self, job_id):
        job = self._job(job_id)
        if job["status"] not in ("Funded", "Active"):
            raise ChainError("NotActive")
        if self.now() < job["deadline"]:
            raise ChainError("DeadlineNotReached")
        self._move("escrow", "client", job["total"] - job["paid"])
        job["status"] = "Refunded"

    def get_job(self, job_id):
        return dict(self._job(job_id))

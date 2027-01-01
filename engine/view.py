"""What the dashboard and the terminal see of a run. Safe to read from any thread."""
import copy
import threading
import time

NAMES = {"agent-a": "Agent A", "agent-b": "Agent B"}


class View:
    def __init__(self, chain, spec, tests_hash, listener=None):
        self._lock = threading.Lock()
        self._listener = listener
        self._data = {
            "chain": chain.label, "contract": chain.contract_id, "status": "starting",
            "job_id": None, "title": spec["title"], "tests_hash": tests_hash,
            "milestones": [
                {"title": m["title"], "requirement": m["requirement"],
                 "dollars": m["dollars"], "state": "waiting", "paid_to": None,
                 "tx": None, "tests": 0, "code": "", "by": None, "failure": None}
                for m in spec["milestones"]
            ],
            "agents": {
                name: {"label": label, "state": "waiting", "earned": 0,
                       "milestone": None, "progress": 0, "last_heard": None}
                for name, label in NAMES.items()
            },
            "current": None, "total": sum(m["dollars"] for m in spec["milestones"]),
            "paid": 0, "refunded": 0, "deadline": None, "replace_at": None,
            "handover": None, "events": [], "error": None,
        }

    def set(self, **values):
        with self._lock:
            self._data.update(values)

    def agent(self, name, **values):
        with self._lock:
            self._data["agents"][name].update(values)

    def milestone(self, index, **values):
        with self._lock:
            self._data["milestones"][index].update(values)

    def pay(self, index, name, tx, tests):
        with self._lock:
            row = self._data["milestones"][index]
            row.update(state="paid", paid_to=name, tx=tx, tests=tests)
            self._data["agents"][name]["earned"] += row["dollars"]
            self._data["paid"] += row["dollars"]

    def event(self, kind, text, tx=None):
        entry = {"at": time.time(), "kind": kind, "text": text, "tx": tx}
        with self._lock:
            self._data["events"].append(entry)
        if self._listener:
            self._listener(entry)

    def snapshot(self):
        with self._lock:
            data = copy.deepcopy(self._data)
        data["now"] = time.time()
        return data

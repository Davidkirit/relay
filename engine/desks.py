"""Who sees which run.

On your own machine there is one shared run. On a public host every visitor gets
their own, known by a random cookie, so nobody can stop somebody else's agent.
"""
import secrets
import tempfile
import threading
import time

from engine import verifier
from engine.chain import ChainError, PracticeChain
from engine.run import RUNS, Run
from engine.testnet import CONFIG, TestnetChain

FORGET_AFTER = 15 * 60


class Desk:
    """Holds one visitor's run."""

    def __init__(self, public=False):
        self.public = public
        self.lock = threading.Lock()
        self.run = self.thread = self.folder = None
        self.used = time.time()

    @property
    def running(self):
        return bool(self.thread and self.thread.is_alive())

    def start(self, testnet, wrong_first):
        with self.lock:
            if self.running:
                raise ChainError("Busy", "A job is already running.")
            if testnet and self.public:
                raise ChainError("PracticeOnly", "This site only offers practice runs.")
            chain = TestnetChain() if testnet else PracticeChain()
            if self.public:  # Every practice chain starts at job 1, so files need their own place.
                self.folder = tempfile.TemporaryDirectory(prefix="relay-run-")
            self.run = Run(chain, wrong_first=wrong_first,
                           folder=self.folder.name if self.folder else RUNS)
            self.thread = threading.Thread(target=self.run.execute, daemon=True)
            self.thread.start()

    def state(self):
        return {
            "public": self.public,
            "testnet_ready": CONFIG.exists() and not self.public,
            "running": self.running,
            "task": verifier.load_task(),
            "checks": verifier.list_checks(),
            "run": self.run.view.snapshot() if self.run else None,
        }


class Desks:
    def __init__(self, public=False, limit=4):
        self.public = public
        self.limit = limit
        self.lock = threading.Lock()
        self.shared = Desk()
        self.empty = Desk(public=True)
        self.visitors = {}

    @staticmethod
    def new_visitor():
        return secrets.token_urlsafe(24)

    def find(self, visitor):
        """The visitor's desk, or an empty one. Looking never uses up memory."""
        if not self.public:
            return self.shared
        desk = self.visitors.get(visitor, self.empty)
        desk.used = time.time()
        return desk

    def start(self, visitor, testnet, wrong_first):
        if not self.public:
            return self.shared.start(testnet, wrong_first)
        with self.lock:
            now = time.time()
            self.visitors = {name: desk for name, desk in self.visitors.items()
                             if desk.running or now - desk.used < FORGET_AFTER}
            desk = self.visitors.get(visitor) or Desk(public=True)
            busy = sum(other.running for other in self.visitors.values())
            if not desk.running and busy >= self.limit:
                raise ChainError("Busy", "Too many jobs are running. Try again in a minute.")
            desk.start(testnet, wrong_first)
            self.visitors[visitor] = desk

"""The testnet back end: calls the escrow contract through the Stellar CLI."""
import json
import re
import shutil
import subprocess
import time
from pathlib import Path

from engine.chain import ChainError

ROOT = Path(__file__).resolve().parent.parent
HOME = ROOT / ".relay"  # Keys and addresses. Never committed.
CONFIG = HOME / "testnet.json"
UNITS = 10_000_000  # Stellar assets have 7 decimals.

ERRORS = {
    1: "JobNotFound", 2: "BadMilestones", 3: "BadAmount", 4: "BadDeadline",
    5: "BadTimeout", 6: "AlreadyAssigned", 7: "NotActive", 8: "WrongMilestone",
    9: "WrongAgent", 10: "NotTimedOut", 11: "DeadlinePassed",
    12: "DeadlineNotReached", 13: "SameAgent",
}


def stellar(*args, timeout=120):
    """Run the Stellar CLI and return (stdout, stderr)."""
    program = shutil.which("stellar") or str(Path.home() / ".local/bin/stellar")
    try:
        done = subprocess.run(
            [program, "--config-dir", str(HOME), *args], cwd=ROOT,
            stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True, timeout=timeout,
        )
    except FileNotFoundError:
        raise ChainError("NoStellarCli", "Install the Stellar CLI first.")
    except subprocess.TimeoutExpired:
        raise ChainError("Network", "The Stellar CLI took too long.")
    if done.returncode:
        code = re.search(r"Error\(Contract, #(\d+)\)", done.stderr)
        if code and int(code.group(1)) in ERRORS:
            raise ChainError(ERRORS[int(code.group(1))])
        raise ChainError("Network", done.stderr.strip()[-600:])
    return done.stdout.strip(), done.stderr


class TestnetChain:
    label = "testnet"

    def __init__(self):
        if not CONFIG.exists():
            raise ChainError("NotSetUp", "Run: python3 -m engine.setup_testnet")
        self.config = json.loads(CONFIG.read_text())
        self.contract_id = self.config["contract"]
        self.addresses = self.config["addresses"]
        self.names = {address: name for name, address in self.addresses.items()}

    def now(self):
        return time.time()

    def _call(self, contract, signer, function, write=True, **args):
        command = ["contract", "invoke", "--id", contract, "--network", "testnet",
                   "--source-account", signer, f"--send={'yes' if write else 'no'}",
                   "--", function]
        for name, value in args.items():
            command += [f"--{name}", value if isinstance(value, str) else json.dumps(value)]
        out, err = stellar(*command)
        tx = re.search(r"\b[0-9a-f]{64}\b", err) if write else None
        return (json.loads(out) if out else None), (tx.group(0) if tx else None)

    def _escrow(self, signer, function, **args):
        return self._call(self.contract_id, signer, function, **args)

    def create_job(self, dollars, deadline, timeout, tests_hash):
        return self._escrow(
            "client", "create_job", client=self.addresses["client"],
            verifier=self.addresses["verifier"], token=self.config["token"],
            milestones=[str(d * UNITS) for d in dollars],
            deadline=int(deadline), timeout=int(timeout), tests_hash=tests_hash,
        )

    def assign(self, job_id, agent):
        return self._escrow("verifier", "assign", job_id=job_id,
                            agent=self.addresses[agent])[1]

    def approve(self, job_id, milestone, agent):
        return self._escrow("verifier", "approve_milestone", job_id=job_id,
                            milestone=milestone, agent=self.addresses[agent])[1]

    def reassign(self, job_id, agent, handover_hash):
        return self._escrow("verifier", "reassign", job_id=job_id,
                            new_agent=self.addresses[agent], handover_hash=handover_hash)[1]

    def refund(self, job_id):
        return self._escrow("client", "refund", job_id=job_id)[1]

    def get_job(self, job_id):
        job = self._escrow("client", "get_job", write=False, job_id=job_id)[0]
        status = job["status"]
        return {
            "milestones": [int(m) // UNITS for m in job["milestones"]],
            "next_milestone": job["next_milestone"],
            "paid": int(job["paid"]) // UNITS, "total": int(job["total"]) // UNITS,
            "agent": self.names.get(job["agent"]),
            "deadline": int(job["deadline"]), "timeout": int(job["timeout"]),
            "last_progress": int(job["last_progress"]),
            "tests_hash": job["tests_hash"], "handover_hash": job["handover_hash"],
            "status": status if isinstance(status, str) else status[0],
        }

    def balance(self, address):
        out, _ = self._call(self.config["token"], "client", "balance", write=False, id=address)
        return int(out) / UNITS

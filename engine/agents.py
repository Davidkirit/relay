"""Two scripted agents, each running as its own process.

RELAY and an agent talk in JSON lines: the agent writes `alive` and `submit`
messages, and RELAY answers each submission with a `verdict`. Any program that
speaks this protocol could take an agent's place.
"""
import argparse
import hashlib
import json
import queue
import subprocess
import sys
import threading
import time
from pathlib import Path

from engine import scripts

ROOT = Path(__file__).resolve().parent.parent


class AgentProcess:
    """RELAY's side: starts an agent, reads its messages, can kill it."""

    def __init__(self, name, pace=1.0, handover=None, handover_hash=None, wrong_first=False):
        command = [sys.executable, "-m", "engine.agents", "--name", name, "--pace", str(pace)]
        if handover:
            command += ["--handover", str(handover), "--hash", handover_hash]
        if wrong_first:
            command.append("--wrong-first")
        self.name = name
        self.messages = queue.Queue()
        self.process = subprocess.Popen(
            command, cwd=ROOT, text=True, encoding="utf-8",
            env={"PATH": "/usr/bin:/bin", "PYTHONIOENCODING": "utf-8"},
            stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.DEVNULL,
        )
        self.reader = threading.Thread(target=self._read, daemon=True)
        self.reader.start()

    def _read(self):
        for line in self.process.stdout:
            try:
                message = json.loads(line)
            except ValueError:
                continue
            if isinstance(message, dict):
                self.messages.put(message)

    def next_message(self, wait):
        try:
            return self.messages.get(timeout=wait)
        except queue.Empty:
            return None

    def answer(self, passed, output=""):
        try:
            self.process.stdin.write(json.dumps({"passed": passed, "output": output}) + "\n")
            self.process.stdin.flush()
        except (OSError, ValueError):
            pass  # The agent is gone. The timeout deals with that.

    def kill(self):
        self.process.kill()
        self.process.wait()
        self.reader.join(timeout=2)
        for pipe in (self.process.stdin, self.process.stdout):
            try:
                pipe.close()
            except OSError:
                pass  # An unsent answer to a dead agent.


def say(**message):
    print(json.dumps(message), flush=True)


def work(milestone, seconds):
    """Pretend to work, reporting progress as it goes."""
    started = time.monotonic()
    while True:
        done = min((time.monotonic() - started) / seconds, 1) if seconds else 1
        say(type="alive", milestone=milestone, progress=round(done, 3))
        if done >= 1:
            return
        time.sleep(min(0.5, seconds / 4))


def read_handover(path, expected_hash):
    """Load the package, refusing it if it isn't the one recorded on-chain."""
    raw = Path(path).read_bytes()
    if hashlib.sha256(raw).hexdigest() != expected_hash:
        raise SystemExit("The handover package does not match its hash.")
    return json.loads(raw)


def main():
    parser = argparse.ArgumentParser()
    parser.add_argument("--name", required=True, choices=sorted(scripts.CODE))
    parser.add_argument("--pace", type=float, default=1.0)
    parser.add_argument("--handover")
    parser.add_argument("--hash")
    parser.add_argument("--wrong-first", action="store_true")
    args = parser.parse_args()

    code, start = "", 0
    if args.handover:
        package = read_handover(args.handover, args.hash)
        code, start = package["latest_code"], len(package["completed_milestones"])
        say(type="accepted", milestone=start)

    pieces = scripts.CODE[args.name]
    for milestone in range(start, len(pieces)):
        seconds = scripts.PACE[args.name][milestone] * args.pace
        attempts = [pieces[milestone]]
        if args.wrong_first and milestone == 1:
            attempts.insert(0, scripts.WRONG_TOTAL)
        for piece in attempts:
            work(milestone, seconds / len(attempts))
            candidate = f"{code}\n\n{piece}" if code else piece
            say(type="submit", milestone=milestone, code=candidate)
            if json.loads(sys.stdin.readline() or '{"passed": false}')["passed"]:
                code = candidate
                break
        else:
            return  # Out of ideas. RELAY will replace this agent.


if __name__ == "__main__":
    main()

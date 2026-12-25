"""The whole scenario in a terminal:  python3 -m engine --kill agent-a"""
import argparse
import sys
import threading
import time

from engine.chain import ChainError, PracticeChain
from engine.run import ROSTER, Run
from engine.testnet import TestnetChain


def main():
    parser = argparse.ArgumentParser(prog="python3 -m engine", description=__doc__)
    parser.add_argument("--testnet", action="store_true", help="use the real contract")
    parser.add_argument("--kill", action="append", default=[], choices=ROSTER,
                        help="kill this agent 3 seconds into its second milestone, or its "
                             "first if it is a replacement (can be given twice)")
    parser.add_argument("--wrong-first", action="store_true",
                        help="Agent A's first try at milestone 2 fails its tests")
    parser.add_argument("--deadline", type=int, default=240, help="seconds until refund")
    parser.add_argument("--refund", type=int, metavar="JOB_ID",
                        help="only refund this testnet job, if its deadline has passed")
    args = parser.parse_args()
    if args.refund is not None:
        try:
            tx = TestnetChain().refund(args.refund)
        except ChainError as error:
            sys.exit(f"Job {args.refund} was not refunded. {error}")
        sys.exit(print(f"Job {args.refund} was refunded: {tx}"))

    started = time.time()

    def show(event):
        link = f"\n         https://stellar.expert/explorer/testnet/tx/{event['tx']}" if event["tx"] else ""
        print(f"[{event['at'] - started:5.1f}s] {event['text']}{link}", flush=True)

    try:
        chain = TestnetChain() if args.testnet else PracticeChain()
    except ChainError as error:
        sys.exit(str(error))
    run = Run(chain, wrong_first=args.wrong_first, deadline=args.deadline, listener=show)
    worker = threading.Thread(target=run.execute, daemon=True)
    worker.start()
    pending = list(args.kill)
    while worker.is_alive():
        view = run.view.snapshot()
        name = view["current"]
        if name in pending and view["status"] == "working":
            agent = view["agents"][name]
            ready = agent["milestone"] >= 1 and agent["progress"] > 0.15
            if ready and run.kill_agent():
                pending.remove(name)
        time.sleep(0.2)

    view = run.view.snapshot()
    earned = ", ".join(f"{a['label']} ${a['earned']}" for a in view["agents"].values())
    print(f"\n{view['status'].upper()}: {earned}, back to client ${view['refunded']}")
    sys.exit(0 if view["status"] in ("complete", "refunded") else 1)


if __name__ == "__main__":
    main()

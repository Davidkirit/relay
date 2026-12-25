"""Chain writes that survive a flaky network without paying or acting twice.

If a call fails without a clear answer from the contract, it may still have
gone through. So the job is read back before anything is tried again.
"""
import time

from engine.chain import ChainError

TRIES = 4


def settle(chain, job_id, write, already_done, retry_on=("Network",), pause=2.0, tries=TRIES):
    """Call `write` until it succeeds or the job shows it already did."""
    for attempt in range(tries):
        try:
            return write()
        except ChainError as error:
            if error.name not in retry_on:
                raise
            if error.name == "Network" and already_done(read(chain, job_id, pause)):
                return None
            if attempt == tries - 1:
                raise
            time.sleep(pause)


def read(chain, job_id, pause=2.0):
    for attempt in range(TRIES):
        try:
            return chain.get_job(job_id)
        except ChainError as error:
            if error.name != "Network" or attempt == TRIES - 1:
                raise
            time.sleep(pause)

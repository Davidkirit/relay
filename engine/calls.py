"""Chain writes that survive a flaky network without paying or acting twice.

A call that got no answer may still go through, even after it is retried. The
retry is then refused, because the work is already done. So after any failure the
job is read back before deciding what the failure means.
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
            if already_done(read(chain, job_id, pause)):
                return None
            if error.name not in retry_on or attempt == tries - 1:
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

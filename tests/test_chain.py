import unittest

from engine.calls import settle
from engine.chain import ChainError, PracticeChain


class PracticeRules(unittest.TestCase):
    """The practice chain must refuse what the contract refuses."""

    def setUp(self):
        self.time = 1000
        self.chain = PracticeChain(clock=lambda: self.time)
        self.job, _ = self.chain.create_job([4, 8, 8], 2000, 30, "f" * 64)
        self.chain.assign(self.job, "agent-a")

    def refuses(self, name, call, *args):
        with self.assertRaises(ChainError) as caught:
            call(*args)
        self.assertEqual(caught.exception.name, name)

    def test_paid_in_order_and_once(self):
        self.refuses("WrongMilestone", self.chain.approve, self.job, 1, "agent-a")
        self.chain.approve(self.job, 0, "agent-a")
        self.refuses("WrongMilestone", self.chain.approve, self.job, 0, "agent-a")
        self.assertEqual(self.chain.balances["agent-a"], 4)

    def test_replacement_locks_the_old_agent_out(self):
        self.refuses("NotTimedOut", self.chain.reassign, self.job, "agent-b", "h")
        self.time += 30
        self.refuses("SameAgent", self.chain.reassign, self.job, "agent-a", "h")
        self.chain.reassign(self.job, "agent-b", "h")
        self.refuses("WrongAgent", self.chain.approve, self.job, 0, "agent-a")

    def test_refund_only_from_the_deadline(self):
        self.time = 1999
        self.refuses("DeadlineNotReached", self.chain.refund, self.job)
        self.time = 2000
        self.refuses("DeadlinePassed", self.chain.approve, self.job, 0, "agent-a")
        self.refuses("DeadlinePassed", self.chain.reassign, self.job, "agent-b", "h")
        self.chain.refund(self.job)
        self.refuses("NotActive", self.chain.refund, self.job)
        self.assertEqual(self.chain.balances["client"], 1000)


class Settle(unittest.TestCase):
    """A lost reply must not lead to a second action."""

    def test_does_not_repeat_a_call_that_went_through(self):
        chain = PracticeChain()
        job, _ = chain.create_job([4, 8], chain.now() + 100, 30, "f")
        chain.assign(job, "agent-a")
        calls = []

        def pay_then_lose_the_reply():
            calls.append(1)
            chain.approve(job, 0, "agent-a")
            raise ChainError("Network", "reply lost")

        settle(chain, job, pay_then_lose_the_reply,
               lambda j: j["next_milestone"] > 0, pause=0)
        self.assertEqual((len(calls), chain.balances["agent-a"]), (1, 4))

    def test_a_call_that_lands_late_is_not_an_error(self):
        chain = PracticeChain()
        job, _ = chain.create_job([4, 8], chain.now() + 100, 30, "f")
        chain.assign(job, "agent-a")
        calls = []

        def lands_after_the_read_back():
            calls.append(1)
            if len(calls) == 1:
                raise ChainError("Network", "no answer yet")
            chain.approve(job, 0, "agent-a")  # The first call arrives now...
            chain.approve(job, 0, "agent-a")  # ...so the retry is refused.

        settle(chain, job, lands_after_the_read_back,
               lambda j: j["next_milestone"] > 0, pause=0)
        self.assertEqual((len(calls), chain.balances["agent-a"]), (2, 4))

    def test_a_real_refusal_is_raised(self):
        chain = PracticeChain()
        job, _ = chain.create_job([4], chain.now() + 100, 30, "f")
        with self.assertRaises(ChainError):
            settle(chain, job, lambda: chain.refund(job),
                   lambda j: j["status"] == "Refunded", pause=0)

    def test_repeats_a_call_that_did_not_go_through(self):
        chain = PracticeChain()
        job, _ = chain.create_job([4], chain.now() + 100, 30, "f")
        calls = []

        def fail_once():
            calls.append(1)
            if len(calls) == 1:
                raise ChainError("Network")
            chain.assign(job, "agent-a")

        settle(chain, job, fail_once, lambda j: j["agent"] == "agent-a", pause=0)
        self.assertEqual((len(calls), chain.get_job(job)["agent"]), (2, "agent-a"))

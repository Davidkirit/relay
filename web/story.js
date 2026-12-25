/** Turns a snapshot of the run into what the page should show. No DOM here. */

const NAME = { "agent-a": "Agent A", "agent-b": "Agent B" };
const FIELD = {
  ink: ["#12151f", "#ffffff"], blue: ["#1d4ed0", "#ffffff"], red: ["#c4122b", "#ffffff"],
  green: ["#08704d", "#ffffff"], white: ["#eef0f4", "#12151f"],
};
const until = (time, now) => Math.max(0, Math.ceil((time ?? now) - now));

/** `takeover` holds the handover moment on screen: on the practice chain it is instant. */
export function tell(run, takeover = false) {
  const base = {
    mode: "idle", lane: 0, paid: 0, progress: 0, rejected: false, count: false,
    paidBy: run ? run.milestones.map((m) => (m.state === "paid" ? m.paid_to : null)) : [],
  };
  const show = (mode, field, word, headline, detail, more = {}) => ({
    ...base, mode, field: FIELD[field][0], ink: FIELD[field][1], word, headline, detail, ...more,
  });
  if (!run) {
    return show("idle", "ink", "RELAY", "Others refund you when an agent fails. RELAY gets the job finished.",
      "Fund a $20 job, then stop the agent halfway and see who finishes it.");
  }

  const agent = run.agents[run.current];
  const name = NAME[run.current];
  const next = Math.min((agent?.milestone ?? 0) + 1, run.milestones.length);
  base.lane = run.current === "agent-b" ? 1 : 0;
  base.paid = run.paid;
  const a = run.agents["agent-a"].earned;
  const b = run.agents["agent-b"].earned;

  if (takeover || run.status === "handover") {
    return show("handover", "ink", "HANDOVER", "Agent B takes the baton.",
      "It gets the saved code, the test results, the budget left and the deadline.");
  }
  switch (run.status) {
    case "starting":
      return show("funding", "ink", "$20", "Locking $20 in escrow.",
        run.chain === "testnet" ? "Waiting for Stellar to confirm. This takes a few seconds." : "The tests are fingerprinted, so nobody can change them later.");
    case "funded":
      return show("funding", "ink", "$20", "The money is locked.", "Agent A is getting the job.");
    case "working": {
      const left = until(run.replace_at, run.now);
      if (agent.state === "silent") {
        return show("silent", "red", String(left), `${name} stopped responding.`,
          run.current === "agent-a" ? "When its time runs out, Agent B takes over." : "No spare agent is left. The client will get the unpaid money back.",
          { count: true });
      }
      const rejected = run.milestones[next - 1].state === "rejected";
      const testing = run.milestones[next - 1].state === "testing";
      return show("working", base.lane ? "green" : "blue", name.toUpperCase(),
        rejected ? `Milestone ${next} failed its tests.` : testing ? `Testing milestone ${next}.` : `${name} is building milestone ${next}.`,
        rejected ? `Nothing was paid. ${name} has ${left} s left to fix it.` : `It has ${left} s left to pass the tests and earn $${run.milestones[next - 1].dollars}.`,
        { progress: agent.progress * run.milestones[next - 1].dollars, rejected });
    }
    case "waiting":
      return show("waiting", "red", String(until(run.deadline, run.now)), "Nobody is left to finish.",
        `The unpaid $${run.total - run.paid} goes back to the client at the deadline.`, { count: true });
    case "complete":
      return show("complete", "white", "DONE", b ? "Agent A failed. The job still got done." : "Agent A finished the job.",
        b ? `Agent A keeps $${a} for the work that passed. Agent B earned $${b}.` : "Nothing went wrong this time. Run it again and stop the agent.");
    case "refunded":
      return show("refunded", "ink", "REFUND", `$${run.refunded} went back to the client.`,
        a + b ? `$${a + b} was paid for work that passed. The rest was never finished.` : "No work passed its tests, so nobody was paid.");
    default:
      return show("failed", "ink", "STOPPED", "The run stopped.", run.error ?? "");
  }
}

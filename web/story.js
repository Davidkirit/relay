/** Turns a snapshot of the run into what the page should show. No DOM here. */

export const NAME = { "agent-a": "Agent A", "agent-b": "Agent B" };
const until = (time, now) => Math.max(0, Math.ceil((time ?? now) - now));

/** How far an agent got, in dollars of work: what it was paid up to, and where it stopped. */
function reach(run, key) {
  const { milestone, progress, state } = run.agents[key];
  if (milestone === null) return null;
  const from = run.milestones.slice(0, milestone).reduce((sum, m) => sum + m.dollars, 0);
  const leg = run.milestones[milestone];
  const to = from + (leg.state === "paid" && leg.paid_to === key ? 1 : progress) * leg.dollars;
  return { from, to, dead: state === "silent" || state === "replaced" };
}

/** `takeover` holds the handover moment on screen: on the practice chain it is instant. */
export function tell(run, takeover = false) {
  const base = { mode: "idle", lane: 0, at: 0, pose: "rest", clock: null, reach: {}, rejected: false };
  if (!run) {
    return { ...base, headline: "Others refund you when an agent fails. RELAY gets the job finished.",
      detail: "Fund this $20 coding job, then kill the agent halfway through and see who finishes it." };
  }
  base.reach = { "agent-a": reach(run, "agent-a"), "agent-b": reach(run, "agent-b") };
  base.lane = run.current === "agent-b" ? 1 : 0;
  base.at = base.reach[run.current]?.to ?? 0;
  const show = (mode, headline, detail, more = {}) => ({ ...base, mode, headline, detail, ...more });

  const agent = run.agents[run.current];
  const name = NAME[run.current];
  const a = run.agents["agent-a"].earned;
  const b = run.agents["agent-b"].earned;

  if (takeover || run.status === "handover") {
    const seal = run.handover?.sha256.slice(0, 8);
    return show("handover", "Agent B takes over.",
      seal ? `It gets ${a ? "the code that passed" : "the requirements"} and can earn $${run.total - a}. Package hash ${seal}.`
        : "RELAY is packing up the code that passed, the test results and what’s left to do.",
      { lane: 1, at: a, pose: "carried" });
  }
  switch (run.status) {
    case "starting":
      return show("funding", "Locking $20 in escrow.", run.chain === "testnet"
        ? "Waiting for Stellar to confirm. This takes a few seconds." : "The tests are fingerprinted, so nobody can change them later.");
    case "funded":
      return show("funding", "The $20 is locked.", "Agent A is getting the job.");
    case "working":
      return working(run, show, agent, name);
    case "waiting":
      return show("waiting", "Nobody is left to finish the job.", `The unpaid $${run.total - run.paid} goes back to you at the deadline.`,
        { pose: "down", clock: { left: until(run.deadline, run.now), label: "until the refund", alarm: true } });
    case "complete":
      return show("complete", b ? "Agent A failed. The job still got done." : "Agent A finished the job.",
        b ? `${a ? `Agent A keeps $${a} for the work that passed.` : "Agent A got nothing."} Agent B earned $${b}.` : "Nothing went wrong this time. Run it again and kill the agent.",
        { at: run.total, pose: "finish" });
    case "refunded":
      return show("refunded", `$${run.refunded} went back to you.`,
        a + b ? `$${a + b} was paid for work that passed. The rest was never finished.` : "No work passed its tests, so nobody was paid.",
        { pose: "down" });
    default:
      return show("failed", "The run stopped.", run.error ?? "", { pose: "down" });
  }
}

function working(run, show, agent, name) {
  const left = until(run.replace_at, run.now);
  if (agent.state === "silent") {
    const spare = run.current === "agent-a";
    return show("silent", `${name} stopped responding.`,
      spare ? "RELAY waits until its time is up, then gives the job to Agent B." : "There is no other agent to take over. You’ll get the unpaid money back.",
      { pose: "down", clock: { left, label: spare ? "until Agent B takes over" : "until RELAY gives up on it", alarm: true } });
  }
  const at = Math.min(agent.milestone ?? 0, run.milestones.length - 1);
  const { state, dollars } = run.milestones[at];
  const pay = `$${dollars}`;
  const clock = { left, label: `left for milestone ${at + 1}`, alarm: false };
  if (state === "rejected") {
    return show("working", `${name} failed the milestone ${at + 1} tests.`, `The ${pay} stays locked while it tries again.`, { pose: "carried", clock, rejected: true });
  }
  return show("working", state === "testing" ? `Testing milestone ${at + 1}.` : `${name} is on milestone ${at + 1}.`,
    `It gets ${pay} if every test passes, and nothing if one fails.`, { pose: "carried", clock });
}

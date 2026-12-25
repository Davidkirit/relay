import { $, el, replay, setText } from "./dom.js";

const AGENTS = ["agent-a", "agent-b"];
const lanes = {};
let last = { lane: 0, dropped: false };

export function buildTrack(task) {
  // Each leg is as long as its pay.
  $("track").style.setProperty("--cols", task.milestones.map((m) => `minmax(0, ${m.dollars}fr)`).join(" "));
  $("legs").replaceChildren(...task.milestones.map((m, i) => {
    return el("div", { className: "leg", title: m.requirement },
      el("b", { textContent: `$${m.dollars}` }),
      el("span", { textContent: `${i + 1}. ${m.title}` }));
  }));
  AGENTS.forEach((name, i) => {
    const note = el("span");
    const cells = task.milestones.map((m) => {
      return el("div", { className: "cell" },
        el("div", { className: "fill", textContent: `$${m.dollars} paid` }));
    });
    $(`lane-${name}`).replaceChildren(
      el("div", { className: "who" }, el("b", { textContent: i ? "Agent B" : "Agent A" }), note), ...cells);
    lanes[name] = { note, cells, root: $(`lane-${name}`) };
  });
}

function describe(name, agent, run) {
  if (!run) return name === "agent-a" ? "Goes first" : "Standing by";
  const quiet = agent.last_heard ? Math.max(0, Math.round(run.now - agent.last_heard)) : 0;
  switch (agent.state) {
    case "waiting": return name === "agent-a" ? "Getting ready" : "Standing by";
    case "working":
      if (run.milestones[agent.milestone]?.state === "rejected") return `Tests failed, fixing milestone ${agent.milestone + 1}`;
      return quiet > 2 ? `Quiet for ${quiet} s` : `Working on milestone ${agent.milestone + 1}`;
    case "silent": return `Quiet for ${quiet} s`;
    case "replaced": return agent.earned ? `Replaced, kept $${agent.earned}` : "Replaced";
    case "finished": return `Finished, earned $${agent.earned}`;
    default: return "";
  }
}

export function drawTrack(task, run) {
  for (const name of AGENTS) {
    const { note, cells, root } = lanes[name];
    const agent = run?.agents[name];
    const text = describe(name, agent, run);
    setText(note, text, /^Quiet/.test(text) ? null : "swap");
    root.classList.toggle("out", agent?.state === "replaced");
    cells.forEach((cell, i) => {
      const m = run?.milestones[i];
      cell.classList.toggle("paid", m?.state === "paid" && m.paid_to === name);
      const rejected = m?.state === "rejected" && run.current === name;
      if (rejected !== cell.classList.contains("rejected")) cell.classList.toggle("rejected", rejected);
    });
  }
  drawBaton(task, run);
}

function drawBaton(task, run) {
  const baton = $("baton");
  const total = task.milestones.reduce((sum, m) => sum + m.dollars, 0);
  const agent = run?.current ? run.agents[run.current] : null;
  const lane = run?.current === "agent-b" ? 1 : 0;
  const silent = Boolean(agent) && ["silent", "replaced"].includes(agent.state);
  const next = agent?.milestone ?? 0;
  const over = run?.status === "complete";
  const part = agent && !over ? agent.progress * (task.milestones[next]?.dollars ?? 0) : 0;
  const reached = over ? total : (run?.paid ?? 0) + part;
  const width = $("field").clientWidth;
  const inset = 44; // Keeps the baton whole at both ends.
  const x = inset + (reached / total) * (width - 2 * inset);
  const y = lane * ($("lane-agent-b").offsetTop - $("lane-agent-a").offsetTop);

  if (lane !== last.lane) replay(baton, "pass");
  baton.style.transform = `translate(${x}px, ${y}px)`;
  baton.classList.toggle("dropped", silent);
  baton.classList.toggle("running", agent?.state === "working" && run.status === "working");
  baton.classList.toggle("idle", !run || over);
  if (lane === last.lane && !silent && last.steps++ > 5) baton.classList.remove("pass");
  if (lane !== last.lane) last.steps = 0;
  last = { ...last, lane, steps: last.steps ?? 0 };
}

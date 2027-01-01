import { $, el, replay, setText } from "./dom.js";

const ROWS = [["money", ""], ["a", "Agent A"], ["b", "Agent B"]];
const LANES = { "agent-a": "a", "agent-b": "b" };
const parts = {};
let last = null;

const set = (node, name, value) => node.style.setProperty(`--${name}`, value);

export function buildTrack(task, checks) {
  const total = task.milestones.reduce((sum, m) => sum + m.dollars, 0);
  for (const [key, label] of ROWS) {
    const name = el("span", { textContent: label });
    const amount = el("b");
    const ground = el("div", { className: "ground" });
    const words = el("span");
    const say = el("div", { className: "say" }, words);
    const strip = el("div", { className: `strip${key === "money" ? "" : " lane"}` }, ...(key === "money" ? [] : [ground, say]));
    $("track").append(el("div", { className: `row row-${key}` }, el("div", { className: "who" }, name, amount), strip));
    parts[key] = { name, amount, strip, ground, say, words };
  }
  let from = 0;
  parts.pays = task.milestones.map((m) => {
    const note = el("span");
    const pay = el("div", { className: "pay" }, el("b", { textContent: `$${m.dollars}` }), note);
    set(pay, "from", (from / total) * 100);
    set(pay, "size", (m.dollars / total) * 100);
    from += m.dollars;
    return { pay, note };
  });
  parts.runner = el("div", { className: "runner", ariaHidden: "true" }, el("div", { className: "baton" }));
  $("track").append(el("div", { className: "over" }, ...parts.pays.map((p) => p.pay), parts.runner));
  Object.assign(parts, { total, checks });
}

function drawMoney(run) {
  const { name, amount } = parts.money;
  const locked = Boolean(run?.job_id);
  const over = run?.status === "refunded";
  setText(name, over ? "Back with you" : locked ? "In escrow" : "Your money");
  setText(amount, `$${over ? run.refunded : locked ? run.total - run.paid : parts.total}`, "roll");
  parts.pays.forEach(({ pay, note }, i) => {
    const m = run?.milestones[i];
    const paid = m?.state === "paid";
    pay.dataset.at = paid ? m.paid_to : locked && !over ? "escrow" : "client";
    setText(note, paid ? `${m.tests} tests passed${rerun(m, i)}` : over ? "Refunded" : locked ? "Locked" : "");
  });
}

/** Every submission also reruns the tests of the milestones before it. */
const rerun = (m, i) => (i ? `, ${m.tests - parts.checks[i].length} of them rerun` : "");

/** What a lane says while its agent isn't running in it. */
function words(run, view, key) {
  if (!run) return key === "agent-a" ? "" : "Steps in if Agent A stops";
  const agent = run.agents[key];
  if (agent.state === "replaced") {
    return run.events.some((e) => e.kind === "check") ? "Replaced. The contract refused a late payment." : "Replaced";
  }
  if (key === "agent-b" && agent.milestone === null && view.mode !== "handover") {
    return run.status === "complete" ? "Wasn’t needed" : view.mode === "silent" ? "Next in line" : "Steps in if Agent A stops";
  }
  return "";
}

export function drawTrack(run, view) {
  const { runner, total } = parts;
  const share = (dollars) => (dollars / total) * 100;
  drawMoney(run);
  for (const [key, id] of Object.entries(LANES)) {
    const { amount, strip, ground, say, words: text } = parts[id];
    const reach = view.reach[key];
    setText(amount, `$${run?.agents[key].earned ?? 0} earned`, "roll");
    strip.dataset.dead = ground.dataset.dead = Boolean(reach?.dead);
    set(ground, "from", share(reach?.from ?? 0));
    set(ground, "to", share(reach?.to ?? 0));
    set(say, "at", share(reach?.from ?? 0));
    setText(text, words(run, view, key));
  }
  const passed = last && last.lane !== view.lane;
  if (passed) {
    replay(runner, "passing");
    setTimeout(() => runner.classList.remove("passing"), 920);
  }
  $("track").dataset.pose = view.pose;
  runner.dataset.lane = view.lane;
  runner.dataset.pose = view.pose;
  runner.dataset.rest = view.at === 0 && view.pose !== "carried" ? "start" : "";
  set(runner, "lane-no", view.lane);
  set(runner, "at", share(view.at));
  if (last && view.rejected && !last.rejected) replay($("track"), "jolt");
  last = view;
}


import { $, contractUrl, link, replay, setText } from "./dom.js";

const RUNNING = ["funding", "working", "silent", "handover", "waiting"];

function swapIn(node, show, first) {
  if (node.hidden === !show) return;
  node.hidden = !show;
  if (show && !first) replay(node, "swap");
}

function drawWhere(run) {
  const text = !run ? "" : run.chain === "practice" ? "Practice run, no real transactions"
    : run.job_id ? `Job ${run.job_id} on Stellar testnet` : "Stellar testnet";
  const node = $("where");
  if (node.dataset.text === text) return;
  setText(node, text);
  if (run?.chain !== "practice" && run?.job_id && run.contract) node.replaceChildren(link(contractUrl(run.contract), text));
}

function drawClock(clock, first) {
  swapIn($("clock"), Boolean(clock), first);
  if (!clock) return;
  const { left, label, alarm } = clock;
  $("clock").dataset.alarm = alarm;
  setText($("clock-time"), left < 60 ? `${left} s` : `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`, null);
  setText($("clock-label"), label);
}

export function drawControls(state, view, first) {
  const { run } = state;
  $("status").dataset.mode = view.mode;
  setText($("headline"), view.headline);
  setText($("detail"), view.detail);
  drawClock(view.clock, first);
  drawWhere(run);

  const canKill = view.mode === "working";
  swapIn($("setup"), !(state.running || RUNNING.includes(view.mode)), first);
  swapIn($("kill"), canKill || view.mode === "silent", first); // Stays, spent, while the agent is silent.
  $("kill").disabled = !canKill;
  if (!$("kill").hidden) setText($("kill-label"), `${canKill ? "Kill" : "Killed"} ${view.lane ? "Agent B" : "Agent A"}`);
  setText($("start").firstElementChild, run ? "Run it again with $20" : "Fund the job with $20");
  $("where-switch").hidden = Boolean(state.public); // A public site only offers practice runs.
  $("testnet").disabled = !state.testnet_ready;
  $("testnet").parentElement.title = state.testnet_ready ? "" : "Run python3 -m engine.setup_testnet first";
}

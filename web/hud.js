import { $, contractUrl, el, link, replay, setText } from "./dom.js";
import { refit, setWord } from "./word.js";

const POTS = [["agent-a", "Agent A"], ["agent-b", "Agent B"], ["escrow", "In escrow"], ["client", "Client"]];
const RUNNING = ["funding", "working", "silent", "handover", "waiting"];
const pots = {};
let last = {};

export function buildHud() {
  for (const [key, label] of POTS) {
    const amount = el("b");
    const box = el("div", { className: `pot pot-${key}` }, el("span", { textContent: label }), amount);
    $("money").append(box);
    pots[key] = { box, amount };
  }
}

function drawMoney(run) {
  const held = run?.job_id ? run.total - run.paid - run.refunded : 0;
  const amounts = {
    "agent-a": run?.agents["agent-a"].earned ?? 0, "agent-b": run?.agents["agent-b"].earned ?? 0,
    escrow: held, client: run?.job_id ? run.refunded : run?.total ?? 20,
  };
  for (const [key, { box, amount }] of Object.entries(pots)) {
    box.style.flexGrow = amounts[key];
    box.dataset.empty = amounts[key] === 0;
    box.setAttribute("aria-hidden", amounts[key] === 0);
    if (amounts[key]) setText(amount, `$${amounts[key]}`, "roll");
  }
}

function drawWhere(run) {
  const text = !run ? "" : run.chain === "practice" ? "Practice run, no real transactions"
    : run.job_id ? `Job ${run.job_id} on Stellar testnet` : "Stellar testnet";
  const node = $("where");
  if (node.dataset.text === text) return;
  setText(node, text);
  if (run?.job_id && run.contract) node.replaceChildren(link(contractUrl(run.contract), text));
}

function drawSheet(run, view, first) {
  const sheet = $("sheet");
  const pack = run?.handover?.package;
  const show = Boolean(pack) && !["complete", "refunded", "failed"].includes(view.mode);
  if (show === !sheet.hidden) return;
  sheet.hidden = !show;
  $("stage").classList.toggle("has-sheet", show);
  refit();
  if (!show) return;
  const row = (name, value) => el("li", {}, name, el("b", { textContent: value }));
  sheet.replaceChildren(
    el("strong", { textContent: "Handover package" }),
    el("ul", {},
      row("Passed", `${pack.completed_milestones.length} of ${run.milestones.length} milestones`),
      row("Saved code", pack.latest_code ? pack.task.file : "none yet"),
      row("Budget left", `$${pack.remaining_budget_dollars}`),
      row("Deadline", new Date(pack.deadline * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))),
    el("span", { className: "stamp", textContent: `Sealed ${run.handover.sha256.slice(0, 8)}` }));
  if (!first) replay(sheet, "land");
}

export function drawHud(state, view, first) {
  const { run } = state;
  const stage = $("stage");
  stage.dataset.mode = view.mode;
  stage.style.setProperty("--field", view.field);
  stage.style.setProperty("--ink", view.ink);
  setWord(view.word, view.count);
  setText($("headline"), view.headline);
  setText($("detail"), view.detail, null);
  if (!first && view.rejected && !last.rejected) replay(stage, "jolt");

  const running = state.running || RUNNING.includes(view.mode);
  const canStop = view.mode === "working";
  const stopShown = canStop || view.mode === "silent"; // Stays pressed while the agent is silent.
  swapIn($("setup"), !running, first);
  swapIn($("kill"), stopShown, first);
  $("kill").disabled = !canStop;
  setText($("kill-label"), `${canStop || !stopShown ? "Kill" : "Killed"} ${view.lane ? "Agent B" : "Agent A"}`, "swap");
  setText($("start").firstElementChild, run ? "Run it again with $20" : "Fund the job with $20");
  $("where-switch").hidden = Boolean(state.public); // A public site only offers practice runs.
  $("testnet").disabled = !state.testnet_ready;
  $("testnet").parentElement.title = state.testnet_ready ? "" : "Run python3 -m engine.setup_testnet first";

  drawMoney(run);
  drawWhere(run);
  drawSheet(run, view, first);
  last = view;
}

function swapIn(node, show, first) {
  if (node.hidden === !show) return;
  node.hidden = !show;
  if (show && !first) replay(node, "arrive");
}

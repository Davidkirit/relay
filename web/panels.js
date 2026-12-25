import { $, contractUrl, el, link, setText, txUrl } from "./dom.js";

const POTS = [
  ["escrow", "Locked in escrow", "#0f1b33"], ["agent-a", "Paid to Agent A", "#1f55c4"],
  ["agent-b", "Paid to Agent B", "#ffb81c"], ["client", "Back to the client", "#7b8aa6"],
];
const sums = {};
let shown = { events: 0, start: null, package: null };

export function buildPanels() {
  for (const [key, label, colour] of POTS) {
    const bar = el("i");
    bar.style.background = colour;
    const value = el("dd");
    const row = el("div", {}, el("dt", { textContent: label }), value);
    row.style.setProperty("--swatch", colour);
    $("pot").append(bar);
    $("sums").append(row);
    sums[key] = { bar, value };
  }
}

export function drawMoney(run) {
  const funded = Boolean(run?.job_id);
  const amounts = {
    escrow: funded ? run.total - run.paid - run.refunded : 0,
    "agent-a": run?.agents["agent-a"].earned ?? 0,
    "agent-b": run?.agents["agent-b"].earned ?? 0,
    client: run?.refunded ?? 0,
  };
  for (const [key, { bar, value }] of Object.entries(sums)) {
    bar.style.flexBasis = `${(amounts[key] / (run?.total ?? 20)) * 100}%`;
    setText(value, `$${amounts[key]}`, "roll");
  }
  const note = $("contract");
  const text = !run ? "Nothing is locked yet." : run.chain === "practice"
    ? "Practice run. The contract’s rules are copied in memory and no real transactions are made."
    : run.job_id ? `Job ${run.job_id} on Stellar testnet. ` : "Locking the money on Stellar testnet.";
  if (note.dataset.text !== text) {
    setText(note, text);
    if (run?.contract && run.job_id) note.append(link(contractUrl(run.contract), "See the contract"));
  }
}

export function drawPackage(run) {
  const key = run?.handover?.sha256 ?? "none";
  if (shown.package === key) return;
  shown.package = key;
  if (!run?.handover) {
    $("package").replaceChildren(el("p", { className: "empty",
      textContent: "Empty so far. If an agent stops, RELAY packs up everything its replacement needs: the requirements, the saved code, test results, what’s left, the budget and the deadline." }));
    return;
  }
  const { package: pack, sha256, tx } = run.handover;
  const list = (items) => el("ul", {}, ...items.map((text) => el("li", { textContent: text })));
  const done = pack.completed_milestones.map((m) => `${m.milestone}. ${m.title}, ${m.tests} tests passed`);
  const left = pack.outstanding_milestones.map((m) => `${m.milestone}. ${m.title}, $${m.dollars}`);
  const block = (title, body) => el("div", {}, el("h3", { textContent: title }), body);
  const para = (text) => el("p", { textContent: text });
  const hash = el("p", { className: "hash", textContent: `${sha256} ` });
  if (tx) hash.append(link(txUrl(tx), "See it on-chain"));
  $("package").replaceChildren(el("div", { className: "sheet" },
    el("h3", { textContent: "Done" }), list(done.length ? done : ["Nothing passed yet"]),
    el("h3", { textContent: "Left to do" }), list(left),
    el("div", { className: "pair" },
      block("Budget left", para(`$${pack.remaining_budget_dollars}`)),
      block("Deadline", para(new Date(pack.deadline * 1000).toLocaleTimeString()))),
    el("h3", { textContent: `Saved code, ${pack.task.file}` }),
    el("pre", { textContent: pack.latest_code.trim() || "No code passed its tests yet." }),
    el("h3", { textContent: "Fingerprint of this package (SHA-256)" }), hash));
}

export function drawLog(run) {
  const log = $("log");
  const events = run?.events ?? [];
  const start = events[0]?.at ?? null;
  if (start !== shown.start) {
    shown = { ...shown, start, events: 0 };
    log.replaceChildren();
  }
  if (!events.length) {
    if (!log.children.length) log.append(el("li", { className: "empty", style: "display:block", textContent: "Every payment, failure and handover is listed here." }));
    return;
  }
  for (const event of events.slice(shown.events)) {
    const text = el("span", { className: `is-${event.kind}`, textContent: event.text });
    if (event.tx) text.append(" ", link(txUrl(event.tx), "Transaction"));
    log.prepend(el("li", {}, el("time", { textContent: `${Math.round(event.at - start)} s` }), text));
  }
  shown.events = events.length;
}

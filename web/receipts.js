import { $, el, link, setText, txUrl } from "./dom.js";

let shown = { events: 0, start: undefined, package: null };

export function drawReceipts(run) {
  drawPackage(run);
  drawLog(run);
  setText($("contract"), run?.chain === "practice"
    ? "In a practice run the contract’s rules are copied in memory, so there are no transactions to link to." : "", null);
}

function drawPackage(run) {
  const key = run?.handover?.sha256 ?? "none";
  if (shown.package === key) return;
  shown.package = key;
  if (!run?.handover) {
    $("package").replaceChildren(el("p", { className: "empty",
      textContent: "Nothing yet. If an agent stops, its replacement gets the saved code, the test results, what’s left to do, the budget and the deadline." }));
    return;
  }
  const { package: pack, sha256, tx } = run.handover;
  const row = (name, ...values) => el("div", {}, el("dt", { textContent: name }),
    el("dd", {}, ...values.map((v) => (typeof v === "string" ? el("p", { textContent: v }) : v))));
  const code = (text, tag = "code") => el(tag, { textContent: text });
  const done = pack.completed_milestones.map((m) => `${m.milestone}. ${m.title}, ${m.tests} tests passed`);
  const left = pack.outstanding_milestones.map((m) => `${m.milestone}. ${m.title}, $${m.dollars}`);
  $("package").replaceChildren(el("dl", {},
    row("Budget left", `$${pack.remaining_budget_dollars}`),
    row("Deadline", new Date(pack.deadline * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })),
    row("Passed", ...(done.length ? done : ["Nothing yet"])),
    row("Left to do", ...left),
    row(pack.task.file, pack.latest_code.trim() ? code(pack.latest_code.trim(), "pre") : "No code passed its tests"),
    row("SHA-256", code(sha256), ...(tx ? [el("p", {}, link(txUrl(tx), "See the hash on-chain"))] : []))));
}

/** Newest first, so the latest line is the one in view. */
function drawLog(run) {
  const log = $("log");
  const events = run?.events ?? [];
  const start = events[0]?.at ?? null;
  if (start !== shown.start) {
    shown = { ...shown, start, events: 0 };
    log.replaceChildren();
    if (!events.length) log.append(el("p", { className: "empty", textContent: "Every payment, failure and handover gets listed here." }));
  }
  for (const event of events.slice(shown.events)) {
    const text = el("span", { className: `is-${event.kind}`, textContent: event.text });
    if (event.tx) text.append(" ", link(txUrl(event.tx), "Transaction"));
    log.prepend(el("li", { className: "new" }, el("time", { textContent: `${Math.round(event.at - start)} s` }), text));
  }
  shown.events = events.length;
}

import { $, el, link, setText, txUrl } from "./dom.js";

let shown = { events: 0, start: undefined, package: null };

export function drawReceipts(run) {
  drawPackage(run);
  drawLog(run);
  setText($("contract"), run?.chain === "practice"
    ? "This was a practice run. The contract’s rules are copied in memory, so there are no transactions to link to." : "", null);
}

function drawPackage(run) {
  const key = run?.handover?.sha256 ?? "none";
  if (shown.package === key) return;
  shown.package = key;
  if (!run?.handover) {
    $("package").replaceChildren(el("p", { className: "empty",
      textContent: "Nothing here yet. If an agent stops, RELAY packs up everything its replacement needs: the requirements, the saved code, the test results, what’s left, the budget and the deadline." }));
    return;
  }
  const { package: pack, sha256, tx } = run.handover;
  const title = (text) => el("h3", { textContent: text });
  const list = (items) => el("ul", {}, ...items.map((text) => el("li", { textContent: text })));
  const big = (name, value) => el("div", {}, title(name), el("b", { textContent: value }));
  const done = pack.completed_milestones.map((m) => `${m.milestone}. ${m.title}, ${m.tests} tests passed`);
  const left = pack.outstanding_milestones.map((m) => `${m.milestone}. ${m.title}, $${m.dollars}. ${m.requirement}`);
  const hash = el("p", { className: "hash", textContent: `${sha256} ` });
  if (tx) hash.append(link(txUrl(tx), "See it on-chain"));
  $("package").replaceChildren(el("div", { className: "paper" },
    el("div", { className: "pair" }, big("Budget left", `$${pack.remaining_budget_dollars}`),
      big("Deadline", new Date(pack.deadline * 1000).toLocaleTimeString([], { hour: "numeric", minute: "2-digit" }))),
    title("Done"), list(done.length ? done : ["Nothing passed yet"]),
    title("Left to do"), list(left),
    title(`Saved code, ${pack.task.file}`),
    el("pre", { textContent: pack.latest_code.trim() || "No code passed its tests yet." }),
    title("Fingerprint of this package (SHA-256)"), hash));
}

function drawLog(run) {
  const log = $("log");
  const events = run?.events ?? [];
  const start = events[0]?.at ?? null;
  if (start !== shown.start) {
    shown = { ...shown, start, events: 0 };
    log.replaceChildren();
    if (!events.length) log.append(el("li", { style: "display:block", textContent: "Every payment, failure and handover is listed here." }));
  }
  for (const event of events.slice(shown.events)) {
    const text = el("span", { className: `is-${event.kind}`, textContent: event.text });
    if (event.tx) text.append(" ", link(txUrl(event.tx), "Transaction"));
    log.append(el("li", {}, el("time", { textContent: `${Math.round(event.at - start)} s` }), text));
  }
  shown.events = events.length;
}

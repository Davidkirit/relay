import { $, el, link, setText, txUrl } from "./dom.js";
import { NAME } from "./story.js";

let legs = [];

const plain = (test) => {
  const text = test.replace(/^test_/, "").replaceAll("_", " ");
  return text[0].toUpperCase() + text.slice(1);
};

function mark() {
  const icon = el("span");
  icon.innerHTML = '<svg viewBox="0 0 18 18" aria-hidden="true"><circle cx="9" cy="9" r="8"/>'
    + '<path class="tick" d="M5.2 9.4l2.6 2.6 5-5.6"/><path class="cross" d="M6 6l6 6M12 6l-6 6"/></svg>';
  return icon.firstChild;
}

export function buildMilestones(task, checks) {
  $("milestones").append(el("div", { className: "file" }, el("h2", { textContent: task.file }),
    el("p", { textContent: "The tests are locked once the job is funded." })));
  legs = task.milestones.map((m, i) => {
    const tests = checks[i].map((name) => {
      const text = el("span", { textContent: plain(name) });
      return { name, text, row: el("li", {}, mark(), text) };
    });
    const by = el("span");
    const receipt = el("span");
    const code = el("pre", { tabIndex: -1 });
    const work = el("div", { className: "work" }, el("div", {}, el("h3", {}, by, receipt), code));
    const leg = el("article", { className: "leg" },
      el("h2", { textContent: `${i + 1}. ${m.title}` }), el("p", { textContent: m.requirement }),
      el("ul", { className: "tests" }, ...tests.map((t) => t.row)), work);
    $("milestones").append(leg);
    return { leg, tests, by, receipt, code, work };
  });
}

/** Says who wrote the code, and what became of it. */
function credit(run, m) {
  const who = NAME[m.by];
  if (m.state === "testing") return `${who} handed this in`;
  if (m.state === "rejected") return `${who}’s attempt, not paid`;
  if (run.handover && m.paid_to === "agent-a") return "Written by Agent A, passed on to Agent B";
  return `Written by ${who}`;
}

export function drawMilestones(run) {
  legs.forEach(({ leg, tests, by, receipt, code, work }, i) => {
    const m = run?.milestones[i];
    const state = m?.state ?? "waiting";
    const failed = (state === "rejected" && m.failure) || null;
    leg.dataset.state = state;
    leg.dataset.by = m?.by ?? "";
    for (const { name, row, text } of tests) {
      const fell = failed?.tests.includes(name);
      row.dataset.result = state === "paid" ? "pass" : fell ? "fail" : failed?.tests.length ? "pass" : "";
      const why = fell && failed.tests[0] === name && failed.reason ? ` (${failed.reason})` : "";
      setText(text, plain(name) + why, null);
    }
    work.dataset.open = Boolean(m?.code);
    if (!m?.code) return; // Keep the old text while the panel closes.
    setText(code, m.code);
    setText(by, credit(run, m));
    const tx = m.tx ?? "";
    if (receipt.dataset.tx !== tx) {
      receipt.dataset.tx = tx;
      receipt.replaceChildren(...(tx ? [". ", link(txUrl(tx), "See the payment")] : []));
    }
  });
}

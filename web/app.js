import { $, setText } from "./dom.js";
import { drawControls } from "./controls.js";
import { buildMilestones, drawMilestones } from "./milestones.js";
import { drawReceipts } from "./receipts.js";
import { tell } from "./story.js";
import { buildTrack, drawTrack } from "./track.js";

const TAKEOVER_MS = 2800;
let built = false;
let busy = false;
let before = null; // The previous view, to notice the moment of handover.
let takeoverUntil = 0;
let timer = 0;

async function ask(path, body) {
  const options = body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  const reply = await fetch(path, options);
  const data = await reply.json();
  if (!reply.ok) throw new Error(data.error);
  return data;
}

function draw(state) {
  const first = !built;
  if (first) {
    built = true;
    buildTrack(state.task, state.checks);
    buildMilestones(state.task, state.checks);
  }
  let view = tell(state.run);
  if (before && before.lane === 0 && view.lane === 1 && view.mode === "working") {
    takeoverUntil = performance.now() + TAKEOVER_MS;
  }
  if (view.mode !== "working") takeoverUntil = 0;
  before = view;
  if (performance.now() < takeoverUntil) view = tell(state.run, true);
  drawControls(state, view, first);
  drawTrack(state.run, view);
  drawMilestones(state.run);
  drawReceipts(state.run);
  if (first) requestAnimationFrame(() => requestAnimationFrame(() => { document.body.className = "ready"; }));
}

async function act(path, body) {
  if (busy) return;
  busy = true;
  try {
    draw(await ask(path, body));
    setText($("problem"), "");
  } catch (error) {
    setText($("problem"), error.message);
  }
  busy = false;
  clearTimeout(timer);
  timer = setTimeout(poll, 300);
}

$("setup").addEventListener("submit", (event) => {
  event.preventDefault();
  act("/api/start", { testnet: $("testnet").checked, wrong_first: $("wrong").checked });
});
$("kill").addEventListener("click", () => act("/api/kill", {}));

async function poll() {
  const problem = $("problem");
  let wait = 300;
  try {
    const state = await ask("/api/state");
    draw(state);
    if (state.public) wait = state.running ? 500 : 3000; // Go easy on a small shared host.
    if (problem.dataset.lost) { delete problem.dataset.lost; setText(problem, ""); }
  } catch (error) {
    console.warn(error);
    problem.dataset.lost = "1";
    const local = ["127.0.0.1", "localhost"].includes(location.hostname);
    setText(problem, local ? "The dashboard lost RELAY. Start it again with: python3 -m engine.server"
      : "RELAY isn’t answering. Trying again.");
    wait = 1500;
  }
  clearTimeout(timer);
  timer = setTimeout(poll, wait);
}
poll();

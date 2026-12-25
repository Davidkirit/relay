import { $, replay, setText } from "./dom.js";
import { buildPanels, drawLog, drawMoney, drawPackage } from "./panels.js";
import { buildTrack, drawTrack } from "./track.js";

const LABEL = { "agent-a": "Agent A", "agent-b": "Agent B" };
let task = null;
let busy = false;

async function ask(path, body) {
  const options = body && {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body),
  };
  const reply = await fetch(path, options);
  const data = await reply.json();
  if (!reply.ok) throw new Error(data.error);
  return data;
}

/** The one sentence that says what is going on, and the line under it. */
function story(run) {
  if (!run) return ["Three milestones, two agents, $20 in test money.", "Fund the job, then kill the agent and see who finishes it."];
  const agent = run.agents[run.current];
  const name = LABEL[run.current];
  const left = Math.max(0, Math.ceil((run.replace_at ?? run.now) - run.now));
  const refundIn = Math.max(0, Math.ceil((run.deadline ?? run.now) - run.now));
  switch (run.status) {
    case "starting": return ["Locking $20 in escrow.", "The tests are fingerprinted, so nobody can change them later."];
    case "funded": return ["The money is locked.", "Agent A is being assigned."];
    case "working":
      if (agent.state === "silent") return [`${name} stopped responding.`, run.current === "agent-a"
        ? `Agent B can take over in ${left} s.` : `No spare agent is left. It has ${left} s to come back.`];
      return [`${name} is on milestone ${Math.min(agent.milestone + 1, 3)}.`, `It has ${left} s to pass the tests before it can be replaced.`];
    case "handover": return ["Handing the job to Agent B.", "The package is built, and its hash is being recorded."];
    case "waiting": return ["Nobody is left to finish.", `The unpaid $${run.total - run.paid} goes back to the client in ${refundIn} s.`];
    case "complete": return run.agents["agent-b"].earned
      ? ["Agent A failed. The job still got done.", `Agent A kept $${run.agents["agent-a"].earned} for work that passed, and Agent B earned $${run.agents["agent-b"].earned}.`]
      : ["Agent A finished the job.", "Nothing went wrong this time. Run it again and kill the agent."];
    case "refunded": return ["The client got its money back.", `$${run.refunded} was never earned, so it was returned.`];
    default: return ["The run stopped.", run.error ?? ""];
  }
}

function drawControls(state) {
  const { run, running } = state;
  const [headline, detail] = story(run);
  setText($("headline"), headline);
  setText($("detail"), detail, null);

  const clock = $("clock");
  const ticking = run?.status === "working" && run.replace_at;
  clock.hidden = !ticking;
  if (ticking) {
    const share = Math.min(1, Math.max(0, (run.replace_at - run.now) / 30));
    $("clock-bar").style.transform = `scaleX(${share})`;
    clock.classList.toggle("late", run.agents[run.current].state === "silent");
  }

  const kill = $("kill");
  const setup = $("setup");
  if (setup.hidden !== running) {
    setup.hidden = running;
    kill.hidden = !running;
    replay(running ? kill : setup, "arrive");
  }
  kill.disabled = !(run?.status === "working" && run.agents[run.current].state === "working");
  setText(kill.firstElementChild, `Kill ${LABEL[run?.current] ?? "Agent A"}`);
  setText($("start").firstElementChild, run ? "Run it again with $20" : "Fund the job with $20");
  $("testnet").disabled = !state.testnet_ready;
  $("testnet").parentElement.title = state.testnet_ready ? "" : "Run python3 -m engine.setup_testnet first";
}

function draw(state) {
  if (!task) {
    task = state.task;
    buildTrack(task);
    buildPanels();
  }
  drawTrack(task, state.run);
  drawControls(state);
  drawMoney(state.run);
  drawPackage(state.run);
  drawLog(state.run);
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
}

$("setup").addEventListener("submit", (event) => {
  event.preventDefault();
  act("/api/start", { testnet: $("testnet").checked, wrong_first: $("wrong").checked });
});
$("kill").addEventListener("click", () => act("/api/kill", {}));

async function poll() {
  try {
    draw(await ask("/api/state"));
    if ($("problem").dataset.lost) { delete $("problem").dataset.lost; setText($("problem"), ""); }
  } catch {
    $("problem").dataset.lost = "1";
    setText($("problem"), "The dashboard lost RELAY. Start it again with: python3 -m engine.server");
  }
  setTimeout(poll, 300);
}
poll();

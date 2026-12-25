import { RADIUS } from "./baton.js";
import { LANES, along } from "./track.js";

const ease = (now, goal, speed, dt) => now + (goal - now) * (1 - Math.exp(-speed * dt));
const smooth = (p) => p * p * (3 - 2 * p);

/** Moves the baton: carried, dropped with real bounces, thrown to the next lane, or on show. */
export function createMotion(group, onBounce) {
  const at = { x: 0, y: 1.6, z: LANES[0] };
  const turn = { x: 0, y: 0, z: 0 };
  let mode = null;
  let lane = 0;
  let fall = null;
  let arc = 1;
  let jolt = 0;
  let grip = { x: 0, y: 0, tilt: 0, yaw: 0 };

  function goal(view, t, calm) {
    const x = along(view.paid + view.progress);
    const sway = calm ? 0 : 1;
    switch (view.mode) {
      case "working":
        return { x, y: 1.35 + sway * Math.sin(t * 5.2) * 0.07, z: LANES[view.lane], tilt: 0.3 + sway * Math.sin(t * 5.2 + 1) * 0.07, yaw: 0.12 };
      case "handover":
        return { x: along(view.paid), y: 2.1, z: 0, tilt: 0.12, yaw: -0.3 };
      case "complete":
        return { x: along(20), y: 1.95 + sway * Math.sin(t * 1.3) * 0.06, z: 0, tilt: 0.42, yaw: sway * Math.sin(t * 0.5) * 0.45 };
      default: // On show: idle, funding, refunded.
        return { x: along(view.paid), y: 1.75 + sway * Math.sin(t * 1.1) * 0.06, z: 0, tilt: 0.32, yaw: sway * Math.sin(t * 0.45) * 0.35 };
    }
  }

  const down = (m) => m === "silent" || m === "waiting";

  return {
    at,
    jolt() { jolt = 1; },
    step(view, dt, t, pointer, { snap, calm }) {
      if (view.mode !== mode || view.lane !== lane) {
        if (down(view.mode) && !down(mode)) {
          fall = { vx: snap || calm ? 0 : 1.1, vy: 2.6, spin: 7, rest: snap || calm };
          if (fall.rest) Object.assign(at, { x: along(view.paid + 1.5), y: RADIUS, z: LANES[view.lane] });
        } else if (!down(view.mode)) {
          fall = null;
          if (view.lane !== lane && !snap && !calm) arc = 0;
        }
        mode = view.mode;
        lane = view.lane;
      }

      if (fall) {
        drop(dt);
      } else {
        const to = goal(view, t, calm);
        // The pointer turns the baton whenever it is on show.
        const held = view.mode !== "working";
        grip.yaw = ease(grip.yaw, held ? pointer.x * 0.9 : pointer.x * 0.15, 5, dt);
        grip.tilt = ease(grip.tilt, held ? -pointer.y * 0.5 : 0, 5, dt);
        const speed = snap ? 1e6 : 4.5;
        arc = Math.min(1, arc + dt / 1.1);
        at.x = ease(at.x, to.x, speed, dt);
        at.y = ease(at.y, to.y + Math.sin(arc * Math.PI) * 0.8, snap ? speed : 7, dt);
        at.z = ease(at.z, to.z, speed, dt);
        turn.z = ease(turn.z, to.tilt + grip.tilt, speed, dt);
        turn.y = ease(turn.y, to.yaw + grip.yaw, speed, dt);
        turn.x += dt * 0.5 + pointer.speed * 0.02;
      }
      jolt *= Math.exp(-5 * dt);
      const shake = calm ? 0 : Math.sin(t * 60) * jolt * 0.16;
      group.position.set(at.x + shake, at.y, at.z);
      const flip = arc < 1 ? smooth(arc) * Math.PI * 2 : 0;
      group.rotation.set(turn.x, turn.y, turn.z - flip, "YZX");
    },
  };

  function drop(dt) {
    if (!fall.rest) {
      fall.vy -= 17 * dt;
      at.x += fall.vx * dt;
      at.y += fall.vy * dt;
      turn.x -= fall.spin * dt;
      if (at.y <= RADIUS && fall.vy < 0) {
        at.y = RADIUS;
        onBounce(Math.min(1, -fall.vy / 7));
        turn.z = -turn.z * 0.55;
        fall.vy *= -0.42;
        fall.vx *= 0.6;
        fall.spin *= 0.5;
        if (fall.vy < 0.6) fall.rest = true;
      }
    } else {
      at.y = RADIUS;
      turn.x -= fall.spin * dt;
      fall.spin *= Math.exp(-2.5 * dt);
    }
    // Lifted off the floor while it still rocks, so the ends never sink in.
    turn.z = ease(turn.z, 0, fall.rest ? 12 : 1.2, dt);
    turn.y = ease(turn.y, 0.42, 3, dt);
    at.y = Math.max(at.y, RADIUS + Math.abs(Math.sin(turn.z)) * 1.6);
  }
}

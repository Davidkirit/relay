import * as THREE from "three";
import { RoomEnvironment } from "../vendor/RoomEnvironment.js";
import { createBaton } from "./baton.js";
import { createConfetti } from "./confetti.js";
import { createMotion } from "./motion.js";
import { createTrack } from "./track.js";

// Camera position and the point it looks at, both measured from the baton's ground spot.
const SHOTS = {
  show: { from: [0.4, 2.1, 10], to: [0, 1, 0] },
  working: { from: [-2.6, 3.7, 11.2], to: [0.9, 0.7, 0.4] },
  down: { from: [-2.2, 1.5, 7.4], to: [0.1, -0.05, 0] },
  handover: { from: [1.6, 3.6, 10.4], to: [0, 1.55, 0.3] },
  complete: { from: [-1, 2.4, 10], to: [0, 1.1, 0] },
};
const shotFor = (mode) => ({
  working: SHOTS.working, silent: SHOTS.down, waiting: SHOTS.down, handover: SHOTS.handover, complete: SHOTS.complete,
}[mode] ?? SHOTS.show);

export function createStage(canvas, milestones) {
  const renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: "high-performance" });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(32, 1, 0.1, 90);
  scene.fog = new THREE.Fog("#000000", 13, 34);
  const pmrem = new THREE.PMREMGenerator(renderer);
  scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.03).texture;
  pmrem.dispose();

  const sun = new THREE.DirectionalLight("#fff6e6", 2.6);
  sun.castShadow = true;
  sun.shadow.mapSize.set(1024, 1024);
  sun.shadow.radius = 5;
  Object.assign(sun.shadow.camera, { left: -5, right: 5, top: 5, bottom: -5, near: 1, far: 22 });
  scene.add(sun, sun.target);

  const calmQuery = matchMedia("(prefers-reduced-motion: reduce)");
  const baton = createBaton(milestones.map((m) => m.dollars));
  const track = createTrack(milestones);
  const confetti = createConfetti();
  let shake = 0;
  const motion = createMotion(baton.group, (hit) => { shake = Math.max(shake, hit); });
  scene.add(baton.group, track.group, confetti.mesh);

  const field = new THREE.Color();
  const ink = new THREE.Color("#ffffff");
  const eye = new THREE.Vector3();
  const look = new THREE.Vector3();
  const goal = new THREE.Vector3();
  const pointer = { x: 0, y: 0, speed: 0 };
  let view = null;
  let snap = true;
  let far = 1;
  let onScreen = true;
  let last = performance.now();

  addEventListener("pointermove", (event) => {
    const x = (event.clientX / innerWidth) * 2 - 1;
    pointer.speed = Math.min(6, Math.abs(x - pointer.x) * 60);
    pointer.x = x;
    pointer.y = (event.clientY / innerHeight) * 2 - 1;
  }, { passive: true });

  function resize() {
    const { clientWidth: w, clientHeight: h } = canvas.parentElement;
    renderer.setPixelRatio(Math.min(devicePixelRatio, 1.75));
    renderer.setSize(w, h, false);
    camera.aspect = w / h;
    far = Math.max(1, 0.98 / camera.aspect); // Step back on tall screens so the baton fits.
    scene.fog.near = 13 * far;
    scene.fog.far = 34 * far;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(canvas.parentElement);
  new IntersectionObserver(([entry]) => { onScreen = entry.isIntersecting; }).observe(canvas);
  resize();

  function frame(now) {
    requestAnimationFrame(frame);
    const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000)); // The first gap can be negative.
    last = now;
    if (!view || !onScreen) return;
    const t = now / 1000;
    const calm = calmQuery.matches;
    motion.step(view, dt, t, pointer, { snap, calm });
    const lit = view.mode === "idle" ? milestones.map(() => true) : milestones.map((_, i) => Boolean(view.paidBy[i]));
    baton.step(dt, lit, snap);
    const fade = snap ? 1 : 1 - Math.exp(-6 * dt);
    field.lerp(goalColour.set(view.field), fade);
    ink.lerp(goalInk.set(view.ink), fade);
    scene.fog.color.copy(field);
    track.step(dt, view.paidBy, ink, view.mode === "idle" ? 0.35 : 1, snap);
    confetti.step(dt);

    const shot = shotFor(view.mode);
    const { x, z } = motion.at;
    const glide = snap || calm ? 1 : 1 - Math.exp(-2.6 * dt);
    eye.lerp(goal.set(x + shot.from[0] * far, shot.from[1] * (0.6 + 0.4 * far), z * 0.5 + shot.from[2] * far), glide);
    look.lerp(goal.set(x + shot.to[0], shot.to[1] - (far - 1) * 1.25, z * 0.5 + shot.to[2]), glide);
    shake *= Math.exp(-7 * dt);
    camera.position.copy(eye);
    if (!calm) camera.position.y += Math.sin(t * 70) * shake * 0.09;
    camera.lookAt(look);
    sun.position.set(x - 3, 9, z + 4);
    sun.target.position.set(x, 0, z);
    pointer.speed *= 0.9;
    renderer.render(scene, camera);
    snap = false;
  }
  const goalColour = new THREE.Color();
  const goalInk = new THREE.Color();
  requestAnimationFrame(frame);

  return {
    show(next) {
      if (view && next.rejected && !view.rejected) motion.jolt();
      if (view && next.mode === "complete" && view.mode !== "complete" && !calmQuery.matches) {
        setTimeout(() => confetti.burst(motion.at), 350);
      }
      view = next;
    },
  };
}

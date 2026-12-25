import * as THREE from "three";

export const RADIUS = 0.36;
const LENGTH = 3.9;
const STEEL = new THREE.Color("#c9d0dc");
const AMBER = new THREE.Color("#ffae0d");

/** A cylinder with softened rims, lying along x. `left`/`right` are the rim radii. */
function segment(from, to, left, right) {
  const points = [[0, from]];
  const steps = 8;
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI / 2;
    points.push([RADIUS - left + left * Math.sin(a), from + left - left * Math.cos(a)]);
  }
  for (let i = 0; i <= steps; i++) {
    const a = (i / steps) * Math.PI / 2;
    points.push([RADIUS - right + right * Math.cos(a), to - right + right * Math.sin(a)]);
  }
  points.push([0, to]);
  const shape = new THREE.LatheGeometry(points.map(([x, y]) => new THREE.Vector2(x, y)), 72);
  return shape.rotateZ(-Math.PI / 2);
}

/** One segment per milestone, as long as its pay. A segment turns amber once paid. */
export function createBaton(dollars) {
  const group = new THREE.Group();
  const total = dollars.reduce((sum, d) => sum + d, 0);
  const gap = 0.05;
  let start = -LENGTH / 2;
  const segments = dollars.map((amount, i) => {
    const size = (amount / total) * LENGTH;
    const first = i === 0;
    const last = i === dollars.length - 1;
    const material = new THREE.MeshPhysicalMaterial({
      color: AMBER, metalness: 0.75, roughness: 0.24, clearcoat: 1, clearcoatRoughness: 0.12,
      emissive: AMBER, emissiveIntensity: 0.12,
    });
    const mesh = new THREE.Mesh(
      segment(start + (first ? 0 : gap / 2), start + size - (last ? 0 : gap / 2), first ? 0.2 : 0.045, last ? 0.2 : 0.045), material);
    mesh.castShadow = true;
    group.add(mesh);
    start += size;
    return { material, heat: 0, lit: 1 };
  });
  const core = new THREE.Mesh(
    new THREE.CylinderGeometry(RADIUS * 0.86, RADIUS * 0.86, LENGTH - 0.6, 48).rotateZ(Math.PI / 2),
    new THREE.MeshStandardMaterial({ color: "#0b0d14", roughness: 0.5 }));
  group.add(core);

  return {
    group,
    /** `lit` is one boolean per segment. A newly lit one flares, then cools. */
    step(dt, lit, snap) {
      segments.forEach((s, i) => {
        if (lit[i] && !s.on && !snap) s.heat = 1;
        s.on = lit[i];
        const goal = lit[i] ? 1 : 0;
        s.lit = snap ? goal : s.lit + (goal - s.lit) * (1 - Math.exp(-7 * dt));
        s.heat *= Math.exp(-1.8 * dt);
        s.material.color.lerpColors(STEEL, AMBER, s.lit);
        s.material.metalness = 0.95 - 0.2 * s.lit;
        s.material.emissiveIntensity = 0.12 * s.lit + 2.4 * s.heat;
      });
    },
  };
}

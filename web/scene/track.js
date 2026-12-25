import * as THREE from "three";

const PER_DOLLAR = 1.25;
export const LANES = [-1.5, 1.5]; // Agent B's lane is nearer the camera.
const WIDTH = 3;
export const along = (dollars) => dollars * PER_DOLLAR;

function painted(text, width, height, size) {
  const canvas = Object.assign(document.createElement("canvas"), { width: width * 128, height: height * 128 });
  const pen = canvas.getContext("2d");
  pen.fillStyle = "#fff";
  pen.font = `800 ${size * 128}px Archivo, sans-serif`;
  if ("fontStretch" in pen) pen.fontStretch = "expanded";
  pen.textBaseline = "middle";
  pen.fillText(text, 0, canvas.height / 2);
  const map = new THREE.CanvasTexture(canvas);
  map.anisotropy = 8;
  map.colorSpace = THREE.SRGBColorSpace;
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(width, height).rotateX(-Math.PI / 2),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false, toneMapped: false }));
  return mesh;
}

/** The ground: lane lines, one leg per milestone with its price painted on, and paid legs filled in. */
export function createTrack(milestones) {
  const group = new THREE.Group();
  const total = milestones.reduce((sum, m) => sum + m.dollars, 0);
  const paint = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.9, toneMapped: false });
  const inks = [paint];
  const strip = (x, z, w, d, material = paint) => {
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(w, d).rotateX(-Math.PI / 2), material);
    mesh.position.set(x, 0.01, z);
    group.add(mesh);
    return mesh;
  };
  const long = along(total) + 60;
  for (const z of [-WIDTH, 0, WIDTH]) strip(along(total) / 2, z, long, 0.07);

  const fills = [];
  let start = 0;
  strip(0, 0, 0.12, WIDTH * 2);
  milestones.forEach((m, i) => {
    const from = along(start);
    const size = along(m.dollars);
    start += m.dollars;
    strip(along(start), 0, i === milestones.length - 1 ? 0.5 : 0.12, WIDTH * 2);
    const label = painted(`$${m.dollars}`, 3.4, 1.7, 1.6);
    label.position.set(from + 2, 0.012, WIDTH + 1.15);
    group.add(label);
    inks.push(label.material);
    fills.push(LANES.map((z) => {
      const material = new THREE.MeshBasicMaterial({ color: "#ffffff", transparent: true, opacity: 0.28, toneMapped: false });
      const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, WIDTH - 0.2).rotateX(-Math.PI / 2).translate(0.5, 0, 0), material);
      mesh.position.set(from + 0.1, 0.006, z);
      mesh.scale.x = 0.0001;
      group.add(mesh);
      return { mesh, size: size - 0.2 };
    }));
  });

  const floor = new THREE.Mesh(new THREE.PlaneGeometry(160, 60).rotateX(-Math.PI / 2),
    new THREE.ShadowMaterial({ opacity: 0.42 }));
  floor.receiveShadow = true;
  group.add(floor);

  return {
    group,
    step(dt, paidBy, ink, strength, snap) {
      const grow = snap ? 1 : 1 - Math.exp(-4 * dt);
      fills.forEach((pair, i) => pair.forEach(({ mesh, size }, lane) => {
        const goal = paidBy[i] === (lane ? "agent-b" : "agent-a") ? size : 0.0001;
        mesh.scale.x += (goal - mesh.scale.x) * grow;
        mesh.visible = mesh.scale.x > 0.01;
        mesh.material.color.copy(ink);
      }));
      for (const material of inks) {
        material.color.copy(ink);
        material.opacity += (0.9 * strength - material.opacity) * grow;
      }
    },
  };
}

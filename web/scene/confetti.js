import * as THREE from "three";

const COUNT = 170;
const COLOURS = ["#ffae0d", "#1d4ed0", "#08704d", "#c4122b"].map((c) => new THREE.Color(c));

/** A single burst of paper, thrown from a point and left to fall. */
export function createConfetti() {
  const mesh = new THREE.InstancedMesh(new THREE.PlaneGeometry(0.17, 0.1),
    new THREE.MeshBasicMaterial({ side: THREE.DoubleSide, toneMapped: false }), COUNT);
  mesh.frustumCulled = false;
  mesh.visible = false;
  const dummy = new THREE.Object3D();
  let bits = [];
  let age = 0;

  return {
    mesh,
    burst({ x, y, z }) {
      age = 0;
      mesh.visible = true;
      bits = Array.from({ length: COUNT }, (_, i) => {
        const angle = Math.random() * Math.PI * 2;
        const force = 2 + Math.random() * 5;
        mesh.setColorAt(i, COLOURS[i % COLOURS.length]);
        return {
          x, y, z, vx: Math.cos(angle) * force, vy: 3 + Math.random() * 6, vz: Math.sin(angle) * force * 0.6,
          a: Math.random() * 6, b: Math.random() * 6, s: 4 + Math.random() * 8,
        };
      });
      mesh.instanceColor.needsUpdate = true;
    },
    step(dt) {
      if (!mesh.visible) return;
      age += dt;
      if (age > 6) { mesh.visible = false; return; }
      bits.forEach((p, i) => {
        if (p.y > 0.03) {
          const drag = Math.exp(-1.6 * dt);
          p.vx *= drag; p.vz *= drag;
          p.vy = Math.max(p.vy - 9 * dt, -1.7);
          p.x += p.vx * dt; p.y += p.vy * dt; p.z += p.vz * dt;
          p.a += p.s * dt; p.b += p.s * 0.6 * dt;
        } else { p.y = 0.03; p.a = Math.PI / 2; p.b = 0; }
        dummy.position.set(p.x, p.y, p.z);
        dummy.rotation.set(p.a, p.b, 0);
        dummy.scale.setScalar(Math.min(1, (6 - age) * 2));
        dummy.updateMatrix();
        mesh.setMatrixAt(i, dummy.matrix);
      });
      mesh.instanceMatrix.needsUpdate = true;
    },
  };
}

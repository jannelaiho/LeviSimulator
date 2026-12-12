import * as THREE from "three";

export interface YetiRig {
  root: THREE.Group;
  armR: THREE.Group;
  armL: THREE.Group;
  legR: THREE.Group;
  legL: THREE.Group;
  body: THREE.Group;
}

const FUR = new THREE.MeshLambertMaterial({ color: 0xe6edf2 });
const FUR_SHADE = new THREE.MeshLambertMaterial({ color: 0xb9c6d0 });
const FACE = new THREE.MeshLambertMaterial({ color: 0x56606b });
const EYE = new THREE.MeshBasicMaterial({ color: 0xf6e7a8 });

const part = (g: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh => {
  const o = new THREE.Mesh(g, m);
  o.position.set(x, y, z);
  return o;
};

/** About 2.4 m tall, a dozen low-poly primitives sharing four materials: one draw call each, cheap on Low graphics. */
export function makeYeti(): YetiRig {
  const root = new THREE.Group();
  root.name = "yeti";
  const body = new THREE.Group();
  body.position.y = 1.15;
  root.add(body);
  body.add(part(new THREE.SphereGeometry(0.62, 10, 8).scale(1, 1.25, 0.85), FUR, 0, 0.35, 0));
  body.add(part(new THREE.SphereGeometry(0.4, 8, 6).scale(1.1, 1, 0.7), FUR_SHADE, 0, 0.1, -0.25));
  const head = new THREE.Group();
  head.position.set(0, 1.28, -0.1);
  head.add(part(new THREE.SphereGeometry(0.34, 10, 8), FUR, 0, 0, 0));
  head.add(part(new THREE.SphereGeometry(0.22, 8, 6).scale(1, 0.9, 0.5), FACE, 0, -0.03, -0.26));
  head.add(part(new THREE.SphereGeometry(0.04, 5, 4), EYE, -0.09, 0.03, -0.37));
  head.add(part(new THREE.SphereGeometry(0.04, 5, 4), EYE, 0.09, 0.03, -0.37));
  head.add(part(new THREE.ConeGeometry(0.2, 0.3, 6), FUR_SHADE, 0, 0.3, 0));
  body.add(head);
  const limb = (x: number, y: number, len: number, r: number): THREE.Group => {
    const g = new THREE.Group();
    g.position.set(x, y, 0);
    g.add(part(new THREE.CapsuleGeometry(r, len, 3, 7), FUR, 0, -len / 2, 0));
    g.add(part(new THREE.SphereGeometry(r * 1.25, 7, 5), FUR_SHADE, 0, -len - r * 0.6, 0));
    return g;
  };
  const armR = limb(0.72, 1.0, 1.0, 0.17);
  const armL = limb(-0.72, 1.0, 1.0, 0.17);
  body.add(armR, armL);
  const legR = limb(0.28, -0.1, 0.75, 0.22);
  const legL = limb(-0.28, -0.1, 0.75, 0.22);
  body.add(legR, legL);
  return { root, armR, armL, legR, legL, body };
}

/** Swing the limbs: `walk` is the gait phase scaled by speed, `wave` 0..1 raises the right arm and waves it. */
export function poseYeti(r: YetiRig, phase: number, speed: number, wave: number, clock: number): void {
  const s = Math.min(1, speed / 2.5);
  const sw = Math.sin(phase) * 0.7 * s;
  r.legR.rotation.x = sw;
  r.legL.rotation.x = -sw;
  r.armL.rotation.x = sw * 0.8;
  r.armR.rotation.x = -sw * 0.8 * (1 - wave) - wave * 2.9;
  r.armR.rotation.z = wave * (0.3 + Math.sin(clock * 7) * 0.35);
  r.body.position.y = 1.15 + Math.abs(Math.sin(phase)) * 0.08 * s;
}

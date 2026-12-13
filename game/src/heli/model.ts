/**
 * The helicopter, built once from a handful of primitives (about 700 triangles, 14 draw calls; nothing is textured).
 * The ride in this folder flies it; anything that wants a helicopter can build another with `buildHelicopter()`.
 * Local space: forward is -z (the game's yaw 0), up is +y, the skids rest on y = 0, the rotor mast is on the origin.
 */
import * as THREE from "three";

/** metres: the main rotor's radius, and the skids' height off the ground */
export const ROTOR_R = 5.2;
export const SKID_Y = 0.05;

export interface Helicopter {
  group: THREE.Group;
  /** turns the rotors by `dt` seconds at `rpm` 0..1 of full speed */
  spin(dt: number, rpm: number): void;
}

const RED = "#b3261e";
const WHITE = "#e9edf0";
const GLASS = "#25323d";
const STEEL = "#3c4147";

/** shared by every helicopter built: a few materials, never disposed */
let mats: Record<"red" | "white" | "glass" | "steel", THREE.MeshStandardMaterial> | null = null;
const material = (): NonNullable<typeof mats> =>
  (mats ??= {
    red: new THREE.MeshStandardMaterial({ color: RED, roughness: 0.45, metalness: 0.2 }),
    white: new THREE.MeshStandardMaterial({ color: WHITE, roughness: 0.5, metalness: 0.1 }),
    glass: new THREE.MeshStandardMaterial({ color: GLASS, roughness: 0.12, metalness: 0.5 }),
    steel: new THREE.MeshStandardMaterial({ color: STEEL, roughness: 0.6, metalness: 0.4 }),
  });

function add(g: THREE.Object3D, geo: THREE.BufferGeometry, m: THREE.Material, x: number, y: number, z: number): THREE.Mesh {
  const o = new THREE.Mesh(geo, m);
  o.position.set(x, y, z);
  g.add(o);
  return o;
}

export function buildHelicopter(): Helicopter {
  const m = material();
  const group = new THREE.Group();
  group.name = "helicopter";

  // cabin: a squashed sphere, white above a red belly, and a dark glass nose
  const belly = add(group, new THREE.SphereGeometry(1, 14, 10), m.red, 0, 1.55, -0.2);
  belly.scale.set(1.15, 1.05, 2.1);
  const roof = add(group, new THREE.SphereGeometry(1, 14, 6, 0, Math.PI * 2, 0, Math.PI / 2), m.white, 0, 1.75, -0.2);
  roof.scale.set(1.16, 0.9, 2.12);
  const nose = add(group, new THREE.SphereGeometry(1, 12, 8, 0, Math.PI * 2, 0, Math.PI * 0.62), m.glass, 0, 1.7, -1.55);
  nose.scale.set(1.0, 0.9, 1.0);
  nose.rotation.x = -Math.PI / 2 + 0.2;

  // tail boom and fin
  const boom = add(group, new THREE.CylinderGeometry(0.16, 0.42, 5.2, 8), m.red, 0, 2.05, 3.6);
  boom.rotation.x = Math.PI / 2;
  add(group, new THREE.BoxGeometry(0.1, 1.5, 1.0), m.red, 0, 2.55, 6.1);

  // engine hump and mast
  add(group, new THREE.BoxGeometry(1.3, 0.6, 1.8), m.steel, 0, 2.65, 0.4);
  add(group, new THREE.CylinderGeometry(0.1, 0.1, 0.6, 6), m.steel, 0, 3.15, 0);

  // skids: two rails on struts
  for (const sx of [-1, 1]) {
    const rail = add(group, new THREE.CylinderGeometry(0.06, 0.06, 4.2, 6), m.steel, sx * 1.15, SKID_Y + 0.06, -0.1);
    rail.rotation.x = Math.PI / 2;
    for (const sz of [-0.9, 0.9]) add(group, new THREE.CylinderGeometry(0.05, 0.05, 0.9, 5), m.steel, sx * 1.05, SKID_Y + 0.5, sz);
  }

  // main rotor: two crossed blades on one hub; the tail rotor is a small pair on the fin
  const main = new THREE.Group();
  main.position.set(0, 3.5, 0);
  group.add(main);
  for (const a of [0, Math.PI / 2]) {
    const blade = add(main, new THREE.BoxGeometry(ROTOR_R * 2, 0.04, 0.32), m.steel, 0, 0, 0);
    blade.rotation.y = a;
  }
  add(main, new THREE.CylinderGeometry(0.16, 0.16, 0.14, 8), m.steel, 0, 0, 0);
  const tail = new THREE.Group();
  tail.position.set(0.16, 2.6, 6.3);
  group.add(tail);
  for (const a of [0, Math.PI / 2]) {
    const blade = add(tail, new THREE.BoxGeometry(0.03, 1.5, 0.12), m.steel, 0, 0, 0);
    blade.rotation.x = a;
  }

  let mainA = 0;
  let tailA = 0;
  return {
    group,
    spin(dt, rpm) {
      mainA += dt * rpm * 38;
      tailA += dt * rpm * 70;
      main.rotation.y = mainA;
      tail.rotation.x = tailA;
    },
  };
}

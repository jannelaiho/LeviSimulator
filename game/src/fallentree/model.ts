import * as THREE from "three";
import { mergeOrThrow, prep } from "../npc/animalRig";
import { hash01 } from "../npc/rng";
import { BLADE_LONG } from "./pose";
import { TRUNK } from "./rules";

const BARK = "#4a3626";
const WOOD = "#c79a63";
const NEEDLES = ["#1f3d2a", "#284a33", "#1a3424"];
const SNOW = "#e9eff5";
const SEED = 0x7472;
const LIE_Y = 0.55;
const BUTT_R = 0.42;
const TIP_R = 0.07;
const WHORLS = 11;
const PER_WHORL = 6;
/** the crown is sawn away piece by piece */
export const PIECES = 6;

const h = (i: number, salt: number) => hash01(SEED, i, salt);
const UP = new THREE.Vector3(0, 1, 0);

const along = (g: THREE.BufferGeometry, dir: THREE.Vector3, x: number, y: number, z: number): THREE.BufferGeometry =>
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(UP, dir.normalize())).translate(x, y, z);

export function trunkGeometry(): THREE.BufferGeometry {
  const parts = [
    prep(new THREE.CylinderGeometry(TIP_R, BUTT_R, TRUNK, 9).rotateZ(-Math.PI / 2).translate(0, LIE_Y, 0), BARK),
    prep(new THREE.SphereGeometry(0.75, 9, 6).scale(0.4, 1, 1).translate(-TRUNK / 2 - 0.05, LIE_Y + 0.1, 0), BARK),
    prep(new THREE.BoxGeometry(TRUNK * 0.36, 0.07, 0.4).translate(-TRUNK * 0.28, LIE_Y + BUTT_R - 0.05, 0), SNOW),
  ];
  for (let i = 0; i < 11; i++) {
    const a = (i / 11) * Math.PI * 2 + h(i, 1) * 0.4;
    const long = 0.7 + h(i, 2) * 0.8;
    const dir = new THREE.Vector3(-0.35 - h(i, 3) * 0.5, Math.cos(a), Math.sin(a)).normalize();
    const y = LIE_Y + 0.1 + dir.y * (0.45 + long / 2);
    parts.push(
      prep(
        along(new THREE.CylinderGeometry(0.02, 0.11, long, 5), dir, -TRUNK / 2 - 0.1 + (dir.x * long) / 2, y, dir.z * (0.45 + long / 2)),
        i % 3 ? BARK : WOOD,
      ),
    );
  }
  return mergeOrThrow(parts, "fallen trunk");
}

export function crownPieces(): THREE.BufferGeometry[] {
  const pieces: THREE.BufferGeometry[][] = Array.from({ length: PIECES }, () => []);
  for (let w = 0; w < WHORLS; w++) {
    const f = w / (WHORLS - 1);
    const x = -TRUNK * 0.14 + f * TRUNK * 0.62;
    const long = 2.3 - f * 1.75;
    const into = pieces[Math.min(PIECES - 1, Math.floor(f * PIECES))];
    for (let k = 0; k < PER_WHORL; k++) {
      const n = w * PER_WHORL + k;
      const a = ((k + h(n, 4) * 0.6 + (w % 2) * 0.5) / PER_WHORL) * Math.PI * 2;
      const dir = new THREE.Vector3(0.55 + h(n, 5) * 0.3, Math.cos(a), Math.sin(a));
      if (dir.y < 0) dir.y *= 0.2;
      dir.normalize();
      const l = long * (0.75 + h(n, 6) * 0.4);
      const cone = () => new THREE.ConeGeometry(0.2 + l * 0.17, l, 5).scale(1, 1, 0.5);
      const at = [x + (dir.x * l) / 2, LIE_Y + (dir.y * l) / 2, (dir.z * l) / 2] as const;
      into.push(prep(along(cone(), dir, ...at), NEEDLES[n % NEEDLES.length]));
      if (dir.y > 0.35) into.push(prep(along(cone().scale(0.7, 0.72, 0.5), dir, at[0], at[1] + 0.13, at[2]), SNOW));
    }
  }
  const top = pieces[PIECES - 1];
  top.push(prep(new THREE.ConeGeometry(0.3, 1.5, 6).rotateZ(-Math.PI / 2).translate(TRUNK / 2 + 0.3, LIE_Y, 0), NEEDLES[1]));
  return pieces.map((p, i) => mergeOrThrow(p, `fallen crown ${i}`));
}

/** metres along the trunk from its middle: clear of the crown */
export const SAW_X = -1.9;
const HANDLE = "#8a5a33";
const STEEL = "#b9c0c6";

/** A two-man saw: a long blade with a bellied, toothed edge and an upright handle at each end. */
export function sawGeometry(): THREE.BufferGeometry {
  const half = BLADE_LONG / 2;
  const teeth = 30;
  const edge = (z: number) => -0.055 * (1 - (z / half) ** 2);
  const shape = new THREE.Shape().moveTo(-half, 0.1).lineTo(half, 0.1);
  for (let i = teeth; i >= 0; i--) {
    const z = -half + (BLADE_LONG * i) / teeth;
    shape.lineTo(z, edge(z) + (i % 2 ? 0 : 0.03));
  }
  const parts = [prep(new THREE.ExtrudeGeometry(shape, { depth: 0.012, bevelEnabled: false }).translate(0, 0, -0.006).rotateY(-Math.PI / 2), STEEL)];
  for (const end of [-1, 1]) parts.push(prep(new THREE.CylinderGeometry(0.019, 0.022, 0.36, 7).translate(0, 0.17, end * half), HANDLE));
  return mergeOrThrow(parts, "two-man saw");
}

export function logGeometry(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < 3; i++) {
    const x = -4 + (i % 2) * 0.3;
    const y = 0.3 + (i === 2 ? 0.5 : 0);
    const z = 5.4 + (i % 2) * 0.7;
    parts.push(prep(new THREE.CylinderGeometry(0.3, 0.3, 1.3, 9, 1, true).rotateZ(Math.PI / 2).translate(x, y, z), BARK));
    for (const side of [-1, 1]) parts.push(prep(new THREE.CircleGeometry(0.3, 9).rotateY((side * Math.PI) / 2).translate(x + side * 0.65, y, z), WOOD));
  }
  return mergeOrThrow(parts, "sawn logs");
}

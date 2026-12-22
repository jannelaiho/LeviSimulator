import * as THREE from "three";
import { box, C, cyl, deform, Proto, rod, sphere, type Part } from "../mesh";
import { rng } from "../util";
import { loaf } from "./doors";

const V = (x: number, y: number, z: number) => new THREE.Vector3(x, y, z);
const SNOW = C("#eef3fa");
const SNOW_SHADE = C("#d3dde9");
const TIMBER = C("#33241b");
const STONE = C("#6f716c");
const STONE_DARK = C("#4d4f4c");
const STRAW = C("#b99a5e");
const BENGARA = C("#8f2f22");
const SUMI = C("#17161a");
const PAPER = C("#ffcf8c");

const mound = (rx: number, h: number, rz: number, x = 0, y = 0, z = 0, seg = 14): THREE.BufferGeometry =>
  deform(sphere(1, seg, 8), (v) => v.set(v.x * rx, Math.max(v.y, -0.05) * h, v.z * rz)).translate(x, y, z);

/** Yukitsuri: ropes from a tall mast hold every branch, so that wet snow cannot break the old pine. */
export function ropedPine(): Proto {
  const r = rng(8);
  const parts: Part[] = [];
  const bark = C("#5b3a2c");
  parts.push({ geo: cyl(0.42, 0.75, 0.9, 12, 0.02, 0.35, 0), color: bark }, { geo: mound(1.9, 0.45, 1.8), color: SNOW });
  const stem = [V(0, 0, 0), V(0.3, 1.8, 0.2), V(-0.35, 3.6, 0.35), V(0.3, 5.5, -0.1), V(0.05, 7.4, 0)];
  for (let i = 0; i < 4; i++) parts.push({ geo: rod(stem[i], stem[i + 1], 0.36 - i * 0.07, 9), color: bark });
  const mast = 12.2;
  parts.push({ geo: cyl(0.07, 0.1, mast, 7, 0, mast / 2, -0.25), color: C("#a98f5e") });
  parts.push({ geo: new THREE.ConeGeometry(0.34, 0.7, 10).translate(0, mast + 0.15, -0.25), color: STRAW });
  parts.push({ geo: sphere(0.2, 8, 6, 0, mast + 0.5, -0.25), color: STRAW });
  const top = V(0, mast - 0.2, -0.25);
  const tiers = [
    { y: 2.5, reach: 4.0, n: 7, size: 1.5 },
    { y: 4.0, reach: 3.1, n: 6, size: 1.3 },
    { y: 5.5, reach: 2.2, n: 5, size: 1.1 },
    { y: 6.9, reach: 1.1, n: 4, size: 0.95 },
  ];
  tiers.forEach((t, ti) => {
    for (let i = 0; i < t.n; i++) {
      const a = (i / t.n) * Math.PI * 2 + ti * 0.6 + r() * 0.4;
      const d = t.reach * (0.85 + r() * 0.25);
      const y = t.y + (r() - 0.5) * 0.7;
      const tip = V(Math.cos(a) * d, y, Math.sin(a) * d);
      parts.push({ geo: rod(stem[ti + 1].clone().lerp(stem[Math.min(4, ti + 2)], r() * 0.4), tip, 0.09, 5), color: bark });
      const green = C(i % 2 ? "#22392d" : "#2c4635");
      parts.push({ geo: mound(t.size, 0.34, t.size * 0.8, tip.x * 0.92, y - 0.05, tip.z * 0.92, 11), color: green });
      parts.push({ geo: mound(t.size * 0.86, 0.5, t.size * 0.68, tip.x * 0.91, y + 0.1, tip.z * 0.91, 11), color: SNOW });
    }
  });
  const ropes = 30;
  const ring: THREE.Vector3[] = [];
  for (let i = 0; i < ropes; i++) {
    const a = (i / ropes) * Math.PI * 2;
    const end = V(Math.cos(a) * 5, 1.9, Math.sin(a) * 5 - 0.1);
    ring.push(end);
    parts.push({ geo: rod(top, end, 0.022, 3), color: STRAW });
  }
  ring.forEach((p, i) => parts.push({ geo: rod(p, ring[(i + 1) % ropes], 0.045, 4), color: C("#a98f5e") }));
  return new Proto(parts);
}

/** Yuki-usagi: the snow rabbit every child makes on a tray (leaves for ears, red berries for eyes), at the size of a bus. */
export function snowRabbit(): Proto {
  const body = deform(sphere(1, 26, 16), (v) => {
    const nose = Math.max(0, v.z);
    v.set(v.x * (2.3 - nose * 0.85), Math.max(v.y, -0.12) * (3.15 - nose * 1.0), v.z * 4.35);
  }).translate(0, 1.0, -0.2);
  const parts: Part[] = [
    { geo: box(6.6, 1.0, 9, 0, 0.45, 0), color: SNOW_SHADE },
    { geo: body, color: SNOW },
  ];
  for (const s of [-1, 1]) {
    const leaf = deform(sphere(1, 9, 10), (v) => v.set(v.x * 0.78 * (1 - v.y * 0.25), v.y * 2.3, v.z * 0.1 + v.x * v.x * 0.22));
    parts.push({
      geo: leaf
        .rotateX(-1.12)
        .rotateY(s * 0.3)
        .translate(s * 1.15, 4.75, -0.5),
      color: C("#2f5a3a"),
    });
    parts.push({
      geo: box(0.07, 4.2, 0.06)
        .rotateX(-1.12)
        .rotateY(s * 0.3)
        .translate(s * 1.15, 4.88, -0.5),
      color: C("#7d9a62"),
    });
    parts.push({ geo: sphere(0.34, 12, 9, s * 1.16, 2.5, 2.75), color: C("#b3201c") });
  }
  return new Proto(parts);
}

/** Kamakura, the Yokote snow hut, with its row of palm-sized ones that each hold a candle. */
export function kamakura(): { snow: Proto; light: Proto; candles: [number, number][] } {
  const parts: Part[] = [];
  const light: Part[] = [];
  const hut = (x: number, s: number) => {
    const shell = deform(sphere(1, 22, 14), (v) => {
      const k = 1 + 0.03 * Math.sin(v.x * 7) * Math.sin(v.y * 6 + v.z * 5);
      v.set(v.x * 1.95 * k, Math.max(v.y, -0.02) * 2.75 * k, v.z * 1.8 * k);
    });
    parts.push({ geo: shell.scale(s, s, s).translate(x, 0, -0.6), color: SNOW });
    const arch = new THREE.TorusGeometry(0.68, 0.2, 8, 16, Math.PI).scale(1, 1.15, 1.5);
    parts.push({ geo: arch.translate(0, 0.95, 1.42).scale(s, s, s).translate(x, 0, -0.6), color: SNOW_SHADE });
    for (const e of [-1, 1])
      parts.push({
        geo: box(0.36, 1.0, 0.55, e * 0.68, 0.48, 1.42)
          .scale(s, s, s)
          .translate(x, 0, -0.6),
        color: SNOW_SHADE,
      });
    const door = new THREE.Shape();
    door.moveTo(-0.56, 0.05).lineTo(-0.56, 0.95).absarc(0, 0.95, 0.56, Math.PI, 0, true).lineTo(0.56, 0.05);
    light.push({ geo: new THREE.ShapeGeometry(door, 10).translate(0, 0, 1.62).scale(s, s, s).translate(x, 0, -0.6), color: C("#e8943c") });
    parts.push({ geo: box(0.7, 0.34, 0.1, 0, 0.17, 1.68).scale(s, s, s).translate(x, 0, -0.6), color: BENGARA });
  };
  hut(-1.9, 0.82);
  hut(1.9, 1);
  const candles: [number, number][] = [];
  for (let i = 0; i < 9; i++) {
    const x = -4 + i;
    const z = 2.3 + 0.35 * Math.sin(i * 0.8);
    parts.push({ geo: mound(0.3, 0.42, 0.28, x, 0, z, 9), color: SNOW });
    light.push({ geo: new THREE.CircleGeometry(0.115, 9).translate(x, 0.17, z + 0.275), color: C("#ffb14e") });
    candles.push([x, z]);
  }
  return { snow: new Proto(parts), light: new Proto(light), candles };
}

/** Yukidaruma: two balls, never three, and a bucket for a hat. */
export function yukidaruma(kind: number): Proto {
  const s = kind === 2 ? 0.7 : 1;
  const parts: Part[] = [
    {
      geo: sphere(0.62 * s, 13, 9)
        .scale(1, 0.9, 1)
        .translate(0, 0.5 * s, 0),
      color: SNOW,
    },
    { geo: sphere(0.44 * s, 12, 8, 0.03, 1.28 * s, 0.02), color: SNOW },
  ];
  for (const e of [-1, 1]) {
    parts.push({ geo: sphere(0.052 * s, 6, 5, e * 0.15 * s, 1.36 * s, 0.42 * s), color: SUMI });
    parts.push({ geo: rod(V(e * 0.5 * s, 0.72 * s, 0.05), V(e * 1.0 * s, (kind === 1 ? 0.62 : 0.98) * s, 0.14), 0.024, 4), color: TIMBER });
  }
  parts.push({ geo: box(0.17 * s, 0.03, 0.03, 0.02, 1.17 * s, 0.445 * s), color: SUMI });
  if (kind !== 2) {
    const bucket = cyl(0.25, 0.19, 0.34, 12).rotateX(Math.PI);
    parts.push({ geo: bucket.rotateZ(0.2).translate(-0.05, 1.82, 0), color: kind === 3 ? BENGARA : C("#28405f") });
  } else parts.push({ geo: new THREE.ConeGeometry(0.42, 0.24, 12).translate(0, 1.32, 0), color: STRAW });
  return new Proto(parts);
}

/** The vending machine: the only modern colour allowed in the village. */
export function vendingMachine(kind: number): { body: Proto; light: Proto } {
  const skin = C(["#c3261f", "#e9ebe8", "#1d4f9c"][kind % 3]);
  const parts: Part[] = [
    { geo: box(1.02, 1.83, 0.72, 0, 0.95, 0), color: skin },
    { geo: box(0.9, 0.24, 0.05, 0, 0.34, 0.37), color: SUMI },
    { geo: box(0.13, 0.3, 0.05, 0.35, 0.68, 0.38), color: C("#b8bcc0") },
    ...loaf(1.12, 0.82, 0.42, 0, 1.86, 0),
  ];
  const light: Part[] = [{ geo: box(0.9, 0.86, 0.02, 0, 1.33, 0.37), color: C("#dfeefa") }];
  const cans = ["#c3261f", "#1d4f9c", "#e2b22e", "#2f7a48", "#6b3a1e", "#f2f2ee", "#d9662c"];
  for (let row = 0; row < 3; row++) {
    for (let i = 0; i < 7; i++)
      light.push({ geo: cyl(0.04, 0.04, 0.15, 6, -0.36 + i * 0.12, 1.06 + row * 0.28, 0.41), color: C(cans[(i * 3 + row * 2 + kind) % cans.length]) });
    light.push({ geo: box(0.84, 0.035, 0.02, 0, 0.95 + row * 0.28, 0.41), color: C(row === 0 ? "#2b7de0" : "#e0402b") });
  }
  return { body: new Proto(parts), light: new Proto(light) };
}

/** Kasa-jizo: six roadside guardians, given straw hats against the snow by an old hat seller in the folk tale. */
export function jizoRow(): Proto {
  const parts: Part[] = [{ geo: box(4.7, 0.34, 0.9, 0, 0.14, 0), color: STONE_DARK }];
  for (let i = 0; i < 6; i++) {
    const x = -1.9 + i * 0.76;
    const h = 0.92 + 0.08 * Math.sin(i * 2.3);
    parts.push({ geo: cyl(0.16, 0.25, h * 0.68, 10, x, 0.3 + h * 0.34, 0), color: STONE });
    parts.push({ geo: sphere(0.17, 10, 8, x, 0.3 + h * 0.82, 0), color: STONE });
    parts.push({ geo: cyl(0.175, 0.262, 0.27, 10, x, 0.3 + h * 0.5, 0.022, true), color: BENGARA });
    if (i === 4) parts.push({ geo: mound(0.17, 0.2, 0.17, x, 0.36 + h * 0.92, 0, 9), color: SNOW });
    else {
      parts.push({ geo: new THREE.ConeGeometry(0.37, 0.24, 12).translate(x, 0.42 + h * 0.92, 0), color: STRAW });
      parts.push({ geo: mound(0.27, 0.2, 0.27, x, 0.42 + h * 0.95, 0, 9), color: SNOW });
    }
  }
  parts.push({ geo: mound(2.7, 0.24, 0.75, 0, 0, 0.45), color: SNOW });
  return new Proto(parts);
}

/** Yukimi-doro, the broad "snow-viewing" garden lantern. */
export function stoneLantern(): { body: Proto; light: Proto } {
  const parts: Part[] = [];
  for (let i = 0; i < 3; i++) {
    const a = (i / 3) * Math.PI * 2;
    parts.push({ geo: rod(V(Math.cos(a) * 0.42, 0, Math.sin(a) * 0.42), V(Math.cos(a) * 0.25, 0.62, Math.sin(a) * 0.25), 0.08, 6), color: STONE });
  }
  parts.push({ geo: cyl(0.4, 0.34, 0.14, 6, 0, 0.68, 0), color: STONE });
  for (let i = 0; i < 6; i++) {
    const a = (i / 6) * Math.PI * 2;
    parts.push({ geo: box(0.07, 0.36, 0.07, Math.cos(a) * 0.27, 0.92, Math.sin(a) * 0.27), color: STONE });
  }
  parts.push({ geo: new THREE.ConeGeometry(0.72, 0.3, 6).translate(0, 1.24, 0), color: STONE_DARK });
  parts.push({ geo: mound(0.72, 0.5, 0.72, 0, 1.2, 0, 12), color: SNOW });
  return { body: new Proto(parts), light: new Proto([{ geo: cyl(0.22, 0.22, 0.32, 6, 0, 0.92, 0), color: PAPER }]) };
}

/** A myojin torii with a rope across it, and the small shrine that it leads to. */
export function shrine(): { body: Proto; light: Proto } {
  const parts: Part[] = [];
  for (const s of [-1, 1]) {
    parts.push({ geo: rod(V(s * 1.85, 0, 3), V(s * 1.62, 4.2, 3), 0.17, 10), color: BENGARA });
    parts.push({ geo: cyl(0.24, 0.26, 0.5, 10, s * 1.84, 0.25, 3), color: SUMI });
  }
  parts.push({ geo: box(4.0, 0.24, 0.2, 0, 3.35, 3), color: BENGARA });
  parts.push({ geo: box(0.3, 0.56, 0.12, 0, 3.78, 3), color: BENGARA });
  const beam = (y: number, h: number, w: number, d: number, color: THREE.Color) =>
    parts.push({ geo: deform(new THREE.BoxGeometry(w, h, d, 10, 1, 1), (v) => v.set(v.x, v.y + v.x * v.x * 0.035, v.z)).translate(0, y, 3), color });
  beam(4.16, 0.26, 5.2, 0.28, BENGARA);
  beam(4.4, 0.2, 5.7, 0.42, SUMI);
  beam(4.68, 0.4, 5.6, 0.56, SNOW);
  for (let i = -4; i <= 4; i++) parts.push({ geo: sphere(0.12, 6, 5, i * 0.34, 2.98 + i * i * 0.014, 3), color: STRAW });
  for (const x of [-0.95, -0.3, 0.35, 1.0]) parts.push({ geo: box(0.13, 0.42, 0.02, x, 2.68, 3.02), color: C("#f4f2ea") });
  parts.push({ geo: box(2.5, 0.5, 2.1, 0, 0.25, -1.4), color: STONE });
  parts.push({ geo: box(1.7, 1.7, 1.3, 0, 1.35, -1.5), color: TIMBER });
  for (const s of [-1, 1]) {
    parts.push({ geo: box(0.12, 1.9, 0.12, s * 0.95, 1.4, -0.5), color: TIMBER });
    parts.push({
      geo: box(1.75, 0.12, 2.9, 0, 0, 0)
        .rotateZ(-s * 0.62)
        .translate(s * 0.68, 2.6, -1.2),
      color: SUMI,
    });
    parts.push({
      geo: new THREE.CapsuleGeometry(0.34, 1.15, 4, 9)
        .rotateZ(Math.PI / 2)
        .scale(1, 1, 4.5)
        .rotateZ(-s * 0.62)
        .translate(s * 0.62, 2.95, -1.2),
      color: SNOW,
    });
  }
  return { body: new Proto(parts), light: new Proto([{ geo: box(0.9, 0.9, 0.03, 0, 1.45, -0.84), color: C("#d98f45") }]) };
}

const WIRE_TOP = 8.2;
/** Concrete street pole with its cross-arms, insulators and grey can of a transformer. */
export function utilityPole(can: boolean): Proto {
  const grey = C("#8b8d8a");
  const parts: Part[] = [
    { geo: cyl(0.11, 0.18, 9, 9, 0, 4.5, 0), color: grey },
    { geo: box(1.8, 0.09, 0.09, 0, WIRE_TOP, 0.1), color: STONE_DARK },
    { geo: box(1.2, 0.09, 0.09, 0, 7.2, 0.1), color: STONE_DARK },
    { geo: mound(0.16, 0.24, 0.16, 0, 9, 0, 7), color: SNOW },
    { geo: box(1.7, 0.1, 0.13, 0, WIRE_TOP + 0.09, 0.1), color: SNOW },
    { geo: cyl(0.187, 0.192, 1.4, 9, 0, 1.6, 0, true), color: C("#c9a51f") },
  ];
  for (let i = 0; i < 3; i++) parts.push({ geo: cyl(0.192, 0.195, 0.18, 9, 0, 1.15 + i * 0.42, 0, true), color: SUMI });
  if (can) {
    parts.push({ geo: cyl(0.27, 0.27, 0.8, 10, 0.42, 6.3, 0), color: C("#a3a6a3") });
    parts.push({ geo: mound(0.28, 0.22, 0.28, 0.42, 6.7, 0, 9), color: SNOW });
  }
  return new Proto(parts);
}

/** Wires between two pole feet, in world space. */
export function wires(a: THREE.Vector3, b: THREE.Vector3): Proto {
  const parts: Part[] = [];
  const side = V(-(b.z - a.z), 0, b.x - a.x).normalize();
  for (const [off, y] of [
    [-0.8, WIRE_TOP + 0.12],
    [0, WIRE_TOP + 0.12],
    [0.8, WIRE_TOP + 0.12],
    [0.45, 7.3],
    [-0.1, 6.3],
  ]) {
    let last = a
      .clone()
      .addScaledVector(side, off)
      .setY(a.y + y);
    for (let i = 1; i <= 5; i++) {
      const t = i / 5;
      const p = a.clone().lerp(b, t).addScaledVector(side, off);
      p.y += y - Math.sin(t * Math.PI) * 0.75;
      parts.push({ geo: rod(last, p, y < 7 ? 0.032 : 0.018, 3), color: SUMI });
      last = p;
    }
  }
  return new Proto(parts);
}

/** Street lamp as a roofed wooden post with a paper box. */
export function lampPost(): { post: THREE.BufferGeometry[]; lamp: THREE.BufferGeometry } {
  return {
    post: [
      box(0.15, 3.1, 0.15, 0, 1.55, 0),
      box(0.62, 0.07, 0.62, 0, 3.78, 0),
      box(0.4, 0.06, 0.4, 0, 3.08, 0),
      ...[-1, 1].flatMap((x) => [-1, 1].map((z) => box(0.045, 0.66, 0.045, x * 0.19, 3.42, z * 0.19))),
    ],
    lamp: new THREE.BoxGeometry(0.33, 0.58, 0.33).translate(0, 3.42, 0),
  };
}
export const lampPostSnow = (): THREE.BufferGeometry => mound(0.42, 0.4, 0.42, 0, 3.8, 0, 10);

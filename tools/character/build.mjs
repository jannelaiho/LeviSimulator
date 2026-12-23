// Sculpts the game's character: node tools/character/build.mjs (about 20 s), writes game/src/npc/body/character.bin.
// The shape is in shape.mjs, except the head and hair: Blender shapes those (head.py) and writes them to head.json.
// The look of the surface is in game/src/npc/body/shader.ts.
import fs from "node:fs";
import { clamp, simplify, surface } from "./sdf.mjs";
import { BONES, joints, pieces } from "./shape.mjs";

const OUT = new URL("../../game/src/npc/body/character.bin", import.meta.url);
const LEVELS = [
  { keep: 1, err: 1, small: true, rings: [12, 8] },
  { keep: 0.34, err: 5, small: true, rings: [8, 4] },
  { keep: 0.11, err: 14, small: false, rings: [6, 2] },
];

function eyeballs({ centre, radius }, [nu, nv]) {
  const m = { pos: [], nor: [], idx: [] };
  for (const side of [-1, 1]) {
    const first = m.pos.length / 3;
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const a = (j / nv) * Math.PI * 0.56;
        const b = (i / nu) * Math.PI * 2;
        const n = [Math.sin(a) * Math.cos(b), Math.sin(a) * Math.sin(b), -Math.cos(a)];
        m.pos.push(side * centre[0] + n[0] * radius, centre[1] + n[1] * radius, centre[2] + n[2] * radius);
        m.nor.push(...n);
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = first + j * (nu + 1) + i;
        const b = a + nu + 1;
        if (j) m.idx.push(a, a + 1, b);
        m.idx.push(b, a + 1, b + 1);
      }
  }
  return m;
}

const solids = pieces.filter((p) => p.solid);
const inside = (p, q) => q.every((v, i) => v > p.lo[i] - 0.1 && v < p.hi[i] + 0.1);
function openness(p, q, n) {
  let dark = 0;
  let weight = 1;
  for (const h of [0.012, 0.028, 0.055, 0.1]) {
    const at = q.map((v, i) => v + n[i] * h);
    let d = p.f ? p.f(...at) : 1;
    const overBare = p.show === 45 || p.show === 47;
    if (!overBare) for (const o of solids) if (o !== p && inside(o, at)) d = Math.min(d, o.f(...at));
    dark += (weight * Math.max(0, h - Math.max(d, 0))) / h;
    weight *= 0.72;
  }
  return clamp(1 - dark * 0.36, 0.28, 1);
}

// Weights are bytes that add up to exactly 255: a crowd is drawn far from the origin, where a rounding error moves a limb.
function skin(weights) {
  const top = Object.entries(weights)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0);
  const bytes = top.map((e) => Math.round((e[1] / sum) * 255));
  bytes[0] += 255 - bytes.reduce((s, v) => s + v, 0);
  const pad = [0, 0, 0, 0];
  return { bones: pad.map((_, i) => (top[i] ? Number(top[i][0]) : 0)), bytes: pad.map((_, i) => bytes[i] ?? 0) };
}

const surfaces = new Map(pieces.filter((p) => p.f && !p.meshes).map((p) => [p, surface(p.f, p.lo, p.hi, p.cell)]));
const VERTEX = 20;
const SCALE = 16000;
const levels = [];
const chunks = [];
for (const level of LEVELS) {
  const verts = [];
  const index = [];
  const perPiece = [];
  for (const p of pieces) {
    if (p.small && !level.small) continue;
    const m =
      p.meshes?.[levels.length] ??
      (p.ball
        ? eyeballs(p.ball, level.rings)
        : simplify(surfaces.get(p), p.levels?.[levels.length] ?? Math.max(24, p.tris * level.keep), (p.err ?? 0.03) * level.err));
    const first = verts.length;
    for (let i = 0; i < m.pos.length; i += 3) {
      const q = m.pos.slice(i, i + 3);
      const n = m.nor.slice(i, i + 3);
      const { bones, bytes } = skin(p.weights(q));
      const v = Buffer.alloc(VERTEX);
      q.forEach((c, k) => v.writeInt16LE(Math.round(c * SCALE), k * 2));
      v.writeUInt8(p.mat, 6);
      v.writeUInt8(p.show, 7);
      n.forEach((c, k) => v.writeInt8(Math.round(clamp(c, -1, 1) * 127), 8 + k));
      v.writeUInt8(Math.round(openness(p, q, n) * 255), 11);
      bones.forEach((b, k) => v.writeUInt8(b, 12 + k));
      bytes.forEach((b, k) => v.writeUInt8(b, 16 + k));
      verts.push(v);
    }
    for (const i of m.idx) index.push(i + first);
    perPiece.push(m.idx.length / 3);
  }
  const ib = Buffer.alloc(Math.ceil(index.length / 2) * 4);
  index.forEach((v, i) => ib.writeUInt16LE(v, i * 2));
  chunks.push(...verts, ib);
  levels.push({ verts: verts.length, index: index.length });
  console.log(`${verts.length} vertices, ${index.length / 3} triangles: ${perPiece.join(" ")}`);
}
const head = Buffer.from(JSON.stringify({ scale: SCALE, bones: BONES, joints, levels }));
const padded = Buffer.alloc(Math.ceil((head.length + 4) / 4) * 4, " ");
padded.writeUInt32LE(padded.length - 4, 0);
head.copy(padded, 4);
fs.writeFileSync(OUT, Buffer.concat([padded, ...chunks]));

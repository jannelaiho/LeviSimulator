import { MeshoptSimplifier } from "../../game/node_modules/meshoptimizer/index.js";
import { clamp, smin, sub, surface } from "../character/sdf.mjs";

export const BONES = [
  "hips",
  "chest",
  "neck",
  "nape",
  "head",
  "jaw",
  "earL",
  "earR",
  "tail",
  "tailTip",
  "foreL",
  "shinL",
  "toeL",
  "foreR",
  "shinR",
  "toeR",
  "thighL",
  "hockL",
  "heelL",
  "thighR",
  "hockR",
  "heelR",
];
export const SLOT = { back: 0, flank: 1, pale: 2, face: 3, leg: 4, dark: 5, horn: 6, nose: 7 };
const PAIRED = new Set(["ear", "fore", "shin", "toe", "thigh", "hock", "heel"]);

/** solids: [bone, sdf, blend radius]; a paired bone ("fore") is modelled on +x and mirrored. */
export function body({ solids, lo, hi, cell, paint, tris, err = 0.01, part = 0 }) {
  const all = solids.flatMap(([bone, f, k]) =>
    PAIRED.has(bone)
      ? [
          { bone: BONES.indexOf(`${bone}R`), f, k },
          { bone: BONES.indexOf(`${bone}L`), f: (x, y, z) => f(-x, y, z), k },
        ]
      : [{ bone: BONES.indexOf(bone), f, k }],
  );
  const f = (x, y, z) => {
    let d = 1e3;
    for (const s of all) d = smin(d, s.f(x, y, z), s.k);
    return d;
  };
  const weights = ([x, y, z]) => {
    const near = new Map();
    for (const s of all) near.set(s.bone, Math.min(near.get(s.bone) ?? 1e3, s.f(x, y, z)));
    const w = {};
    for (const [bone, d] of near) w[bone] = 1 / (Math.max(0, d) + 0.35 * cell) ** 3;
    return w;
  };
  return { f, lo, hi, cell, weights, paint, tris, err, part };
}

export function sweep({ paths, sides = 5, bone, paint, part = 0, flat = 1, far = true }) {
  const m = { pos: [], nor: [], idx: [] };
  for (const path of paths) {
    let side = null;
    const first = m.pos.length / 3;
    path.forEach(([x, y, z, r], i) => {
      const a = path[Math.max(0, i - 1)],
        b = path[Math.min(path.length - 1, i + 1)];
      const t = unit(sub(b, a));
      side ??= unit(cross(t, Math.abs(t[1]) > 0.9 ? [1, 0, 0] : [0, 1, 0]));
      side = unit(
        sub(
          side,
          t.map((v) => v * dot(side, t)),
        ),
      );
      const up = cross(t, side);
      for (let j = 0; j < sides; j++) {
        const c = Math.cos((j / sides) * Math.PI * 2),
          s = Math.sin((j / sides) * Math.PI * 2);
        const n = [0, 1, 2].map((k) => side[k] * c * flat + up[k] * s);
        m.pos.push(x + n[0] * r, y + n[1] * r, z + n[2] * r);
        m.nor.push(...unit(n));
      }
      if (i)
        for (let j = 0; j < sides; j++) {
          const p = first + (i - 1) * sides + j,
            q = first + (i - 1) * sides + ((j + 1) % sides);
          m.idx.push(p, q, p + sides, q, q + sides, p + sides);
        }
    });
  }
  return { mesh: m, weights: () => ({ [BONES.indexOf(bone)]: 1 }), paint, part, far };
}

export function balls({ at, radius, bone, slot, nu = 8, nv = 5, far = true, part = 0 }) {
  const m = { pos: [], nor: [], idx: [] };
  for (const c of at) {
    const first = m.pos.length / 3;
    const r = Array.isArray(radius) ? radius : [radius, radius, radius];
    for (let j = 0; j <= nv; j++)
      for (let i = 0; i <= nu; i++) {
        const a = (j / nv) * Math.PI,
          b = (i / nu) * Math.PI * 2;
        const n = [Math.sin(a) * Math.cos(b), Math.cos(a), Math.sin(a) * Math.sin(b)];
        m.pos.push(c[0] + n[0] * r[0], c[1] + n[1] * r[1], c[2] + n[2] * r[2]);
        m.nor.push(...unit(n.map((v, k) => v / r[k])));
      }
    for (let j = 0; j < nv; j++)
      for (let i = 0; i < nu; i++) {
        const a = first + j * (nu + 1) + i,
          b = a + nu + 1;
        if (j) m.idx.push(a, a + 1, b);
        if (j < nv - 1) m.idx.push(b, a + 1, b + 1);
      }
  }
  return { mesh: m, weights: () => ({ [BONES.indexOf(bone)]: 1 }), paint: () => [slot, slot, 0], part, far };
}

export const mirrored = (path) => path.map(([x, y, z, r]) => [-x, y, z, r]);
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const unit = (a) => {
  const l = Math.hypot(...a) || 1;
  return a.map((v) => v / l);
};

await MeshoptSimplifier.ready;
const memo = new Map();
export function meshOf(piece, tris, err, preview) {
  if (piece.mesh) return piece.mesh;
  if (!memo.has(piece)) memo.set(piece, surface(piece.f, piece.lo, piece.hi, piece.cell));
  const { P, N, I } = memo.get(piece);
  const n = P.length / 3;
  const attributes = new Float32Array(n * 6);
  for (let i = 0; i < n; i++) {
    const q = [...P.subarray(i * 3, i * 3 + 3)],
      nor = [...N.subarray(i * 3, i * 3 + 3)];
    const [a, b, t] = piece.paint(q, nor);
    attributes.set(nor, i * 6);
    for (let k = 0; k < 3; k++) attributes[i * 6 + 3 + k] = preview[a][k] + (preview[b][k] - preview[a][k]) * t;
  }
  const [r] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, attributes, 6, [0.25, 0.25, 0.25, 0.5, 0.5, 0.5], null, Math.floor(tris) * 3, err, []);
  const map = new Map(),
    out = { pos: [], nor: [], idx: [] };
  for (const a of r) {
    let m = map.get(a);
    if (m === undefined) {
      m = map.size;
      map.set(a, m);
      out.pos.push(...P.subarray(a * 3, a * 3 + 3));
      out.nor.push(...N.subarray(a * 3, a * 3 + 3));
    }
    out.idx.push(m);
  }
  return out;
}

export function openness(pieces, q, n, reach) {
  let dark = 0,
    weight = 1;
  for (const k of [0.15, 0.35, 0.7, 1.2]) {
    const h = reach * k;
    const at = q.map((v, i) => v + n[i] * h);
    let d = h;
    for (const p of pieces) if (p.f && p.lo.every((v, i) => at[i] > v && at[i] < p.hi[i])) d = Math.min(d, p.f(...at));
    dark += (weight * Math.max(0, h - Math.max(d, 0))) / h;
    weight *= 0.7;
  }
  return clamp(1 - dark * 0.3, 0.35, 1);
}

// Weights are bytes that add up to exactly 255: animals are drawn far from the origin, where a rounding error moves a limb.
export function skin(weights) {
  const top = Object.entries(weights)
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4);
  const sum = top.reduce((s, e) => s + e[1], 0);
  const bytes = top.map((e) => Math.round((e[1] / sum) * 255));
  bytes[0] += 255 - bytes.reduce((s, v) => s + v, 0);
  const pad = [0, 0, 0, 0];
  return { bones: pad.map((_, i) => (top[i] ? Number(top[i][0]) : 0)), bytes: pad.map((_, i) => bytes[i] ?? 0) };
}

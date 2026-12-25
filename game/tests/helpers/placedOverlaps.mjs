import { cross, dot } from "./vectors.mjs";

const CELL = 3;
const FLAT_CELL = 2;
const cellKey = (x, z) => (x + 4000) * 8192 + z + 4000;
const AXES = [
  [1, 0, 0],
  [0, 1, 0],
  [0, 0, 1],
];
const K = [0, 1, 2];
const BOX_FACES = [0, 1, 3, 0, 3, 2, 4, 6, 7, 4, 7, 5, 0, 4, 5, 0, 5, 1, 2, 3, 7, 2, 7, 6, 0, 2, 6, 0, 6, 4, 1, 5, 7, 1, 7, 3];
const linear = (c) => Math.round(255 * ((c / 255 + 0.055) / 1.055) ** 2.4);
/** The colours of the village's snow and ice as written in the code. White alone says nothing: signs, poles and cars are white too. */
const SNOW = [
  "#eef3fa",
  "#dde5ef",
  "#f1f0ed",
  "#cbd4da",
  "#f2f6fc",
  "#d1dad8",
  "#cfd8d7",
  "#cfe6f5",
  "#e8eef6",
  "#e9eff5",
  "#f4f7fb",
  "#f4f8ff",
  "#f8f7f1",
].map((hex) => [1, 3, 5].map((i) => linear(Number.parseInt(hex.slice(i, i + 2), 16))));
/** Rime comes in a shade of its own for every bush. */
const RIMED = "nature.placeRime";
const isSnow = (colour) => SNOW.some((snow) => K.every((k) => Math.abs(snow[k] - colour[k]) <= 3));
/** The colour a placed piece is drawn in: the builder fills in its paint where the model is magenta, then tints it. */
function drawnColour(colour, [tint, paint] = []) {
  const painted = paint && colour[0] === 255 && colour[1] === 0 && colour[2] === 255 ? paint : colour;
  return tint ? K.map((k) => (painted[k] * tint[k]) / 255) : painted;
}
const minus = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];

function* cellsOver(lo, hi, size = CELL) {
  for (let x = Math.floor(lo[0] / size); x <= Math.floor(hi[0] / size); x++)
    for (let z = Math.floor(lo[2] / size); z <= Math.floor(hi[2] / size); z++) yield cellKey(x, z);
}
const push = (map, key, v) => {
  const l = map.get(key);
  if (l) l.push(v);
  else map.set(key, [v]);
};
const movedInto = (e, pos) => {
  const out = new Float64Array(pos.length);
  for (let i = 0; i < pos.length; i += 3) for (const k of K) out[i + k] = e[k] * pos[i] + e[4 + k] * pos[i + 1] + e[8 + k] * pos[i + 2] + e[12 + k];
  return out;
};
const boxOf = (pos) => {
  const lo = [Infinity, Infinity, Infinity],
    hi = [-Infinity, -Infinity, -Infinity];
  for (let i = 0; i < pos.length; i++) {
    lo[i % 3] = Math.min(lo[i % 3], pos[i]);
    hi[i % 3] = Math.max(hi[i % 3], pos[i]);
  }
  return { lo, hi };
};
const colourAt = (m, corner) => (m.col.length === m.pos.length ? K.map((k) => m.col[corner * 3 + k]) : K.map((k) => m.col[k] ?? 255));

/** A model is one mesh of loose pieces: a bench's legs and seat are looked at one by one, so that hollow things stay hollow. */
function piecesOf(m) {
  const n = m.pos.length / 3;
  if (n > 30000 || m.idx.length > 90000) return [];
  const up = Array.from({ length: n }, (_, i) => i);
  const root = (i) => {
    while (up[i] !== i) i = up[i] = up[up[i]];
    return i;
  };
  const at = new Map();
  for (let i = 0; i < n; i++) {
    const key = K.map((k) => Math.round(m.pos[i * 3 + k] * 1000)).join();
    if (at.has(key)) up[root(i)] = root(at.get(key));
    else at.set(key, i);
  }
  for (let i = 0; i < m.idx.length; i += 3) for (const k of [1, 2]) up[root(m.idx[i + k])] = root(m.idx[i]);
  const groups = new Map();
  for (let i = 0; i < m.idx.length; i += 3) push(groups, root(m.idx[i]), [m.idx[i], m.idx[i + 1], m.idx[i + 2]]);
  return [...groups.values()].map((tris) => {
    const corners = [...new Set(tris.flat())];
    const place = new Map(corners.map((c, i) => [c, i]));
    const pos = corners.flatMap((c) => K.map((k) => m.pos[c * 3 + k]));
    const colours = corners.map((c) => colourAt(m, c));
    const colour = K.map((k) => Math.round(colours.reduce((t, c) => t + c[k], 0) / colours.length));
    return { pos, idx: tris.flat().map((c) => place.get(c)), colour, ...boxOf(pos) };
  });
}

/** One placed piece, with its corners in the world worked out when first asked for. */
class Piece {
  constructor(thing, shape) {
    this.thing = thing;
    this.shape = shape;
    this.snow = !!shape.colour && (thing.by.includes(RIMED) || isSnow(drawnColour(shape.colour, thing.colours)));
    const corners = [];
    for (let c = 0; c < 8; c++) corners.push(...K.map((k) => (c & (1 << k) ? shape.hi[k] : shape.lo[k])));
    Object.assign(this, boxOf(movedInto(thing.at, corners)));
  }
  get corners() {
    return (this._corners ??= movedInto(this.thing.at, this.shape.pos));
  }
  triangle(i) {
    const w = this.corners;
    return K.map((j) => {
      const v = this.shape.idx[i + j] * 3;
      return [w[v], w[v + 1], w[v + 2]];
    });
  }
  get faces() {
    if (this._faces) return this._faces;
    const seen = new Map();
    for (let i = 0; i < this.shape.idx.length && seen.size < 24; i += 3) {
      const [a, b, c] = this.triangle(i);
      const n = cross(minus(b, a), minus(c, a));
      const l = Math.hypot(...n);
      if (l < 1e-7) continue;
      const flip = (n.find((v) => Math.abs(v) > 1e-3 * l) ?? 1) < 0 ? -l : l;
      const unit = n.map((v) => v / flip);
      const key = unit.map((v) => Math.round(v * 20)).join();
      if (!seen.has(key)) seen.set(key, unit);
    }
    return (this._faces = [...seen.values()]);
  }
  trianglesIn(lo, hi) {
    const out = [];
    for (let i = 0; i < this.shape.idx.length; i += 3) {
      const t = this.triangle(i);
      if (K.every((k) => Math.max(t[0][k], t[1][k], t[2][k]) >= lo[k] && Math.min(t[0][k], t[1][k], t[2][k]) <= hi[k])) out.push(t);
    }
    return out;
  }
}

const span = (w, n) => {
  let a = Infinity,
    b = -Infinity;
  for (let i = 0; i < w.length; i += 3) {
    const v = w[i] * n[0] + w[i + 1] * n[1] + w[i + 2] * n[2];
    a = Math.min(a, v);
    b = Math.max(b, v);
  }
  return [a, b];
};

function depthOf(a, b, least) {
  let depth = Infinity;
  const apart = (n) => {
    const [p, q] = span(a.corners, n),
      [r, s] = span(b.corners, n);
    depth = Math.min(depth, q - r, s - p);
    return depth <= least;
  };
  if (AXES.some(apart) || a.faces.some(apart) || b.faces.some(apart)) return 0;
  for (const p of a.faces.slice(0, 5))
    for (const q of b.faces.slice(0, 5)) {
      const n = cross(p, q),
        l = Math.hypot(...n);
      if (l > 0.05 && apart(n.map((v) => v / l))) return 0;
    }
  return depth;
}

function lineCuts(p, q, [a, b, c]) {
  const d = minus(q, p),
    e1 = minus(b, a),
    e2 = minus(c, a),
    h = cross(d, e2),
    k = dot(e1, h);
  if (Math.abs(k) < 1e-12) return false;
  const s = minus(p, a),
    u = dot(s, h) / k;
  if (u < 0 || u > 1) return false;
  const r = cross(s, e1),
    v = dot(d, r) / k;
  if (v < 0 || u + v > 1) return false;
  const t = dot(e2, r) / k;
  return t >= 0 && t <= 1;
}
const cuts = (s, t) => K.some((k) => lineCuts(s[k], s[(k + 1) % 3], t) || lineCuts(t[k], t[(k + 1) % 3], s));
const crossing = (a, b) => {
  const other = b.trianglesIn(a.lo, a.hi);
  return a.trianglesIn(b.lo, b.hi).some((s) => other.some((t) => cuts(s, t)));
};
const within = (a, b) => {
  const [x, y, z] = a.corners;
  let n = 0;
  for (let i = 0; i < b.shape.idx.length; i += 3) if (lineCuts([x, y, z], [x + 0.013, y + 500, z + 0.017], b.triangle(i))) n++;
  return n % 2 === 1;
};

const WRAPPER =
  /^(props|dress|yards|nature|view)\.(put|putTilted|bar|\?)$|^(util|setup|main|index|host)|\.(Town|Props|Yards|run|dress|stand|dressOpenYards|finishOpenYards|XcTracks|Nature|Roadside)$/;
/** Merged meshes: their parts are already looked at one by one. */
const MERGED = /"(props-|yards|nature|buildings|log-cabins|roofs|building-details|sky|tori-paving|lift-cables|xc-latu|slope-|looks-signs|venue-)/;
const atWorldMiddle = (r) => Math.hypot(r.at[12], r.at[14]) < 40;
const TREES = "trees-hi";

const kindOf = (r) =>
  r.own === undefined
    ? r.by
        .filter((b) => !WRAPPER.test(b))
        .slice(0, 2)
        .join(" < ") || r.by[0]
    : r.by.slice(0, 2).join(" < ");

/** Things made in one go, such as a fire and its ring of stones, are meant to touch. */
function madeTogether(a, b) {
  if (a === b) return true;
  if (a.own !== undefined || b.own !== undefined) return a.own !== undefined && b.own !== undefined && a.by.at(-1) === b.by.at(-1);
  const apart = Math.abs(a.order - b.order);
  if ([a, b].every((t) => /^(town|looks)\./.test(t.by[0]))) return apart < 400;
  if (apart > 60) return false;
  let same = 0;
  while (same < a.by.length && a.by.at(-1 - same) === b.by.at(-1 - same)) same++;
  return same >= (a.by.length > 10 ? 9 : 5) || a.kind === b.kind;
}

export function piecesPlaced({ placed, own, models }, least = 0.1) {
  const shapes = models.map(piecesOf);
  const things = [...placed, ...own.filter((r) => !MERGED.test(r.by[0]) && !atWorldMiddle(r) && !r.clear)].map((r) => ({ ...r, kind: kindOf(r) }));
  const taken = new Set();
  const out = [];
  for (const trees of [false, true])
    for (const t of things) {
      if (t.kind.includes(TREES) !== trees) continue;
      for (const shape of shapes[t.shape]) {
        const p = new Piece(t, shape);
        const size = Math.max(...K.map((k) => p.hi[k] - p.lo[k]));
        if (!(size < 60) || size < least || shape.idx.length > 12000) continue;
        const cells = [...cellsOver(p.lo, p.hi)];
        if (trees && !cells.some((c) => taken.has(c))) continue;
        if (!trees) for (const c of cells) taken.add(c);
        out.push(p);
      }
    }
  return out;
}

const middle = (lo, hi) => K.map((k) => (lo[k] + hi[k]) / 2);

export function insideEachOther(pieces, least = 0.1) {
  const grid = new Map(),
    found = new Map();
  for (const p of pieces) {
    if (p.snow) continue;
    const tree = p.thing.kind.includes(TREES);
    const seen = new Set();
    for (const c of cellsOver(p.lo, p.hi)) {
      for (const o of grid.get(c) ?? []) {
        if (seen.has(o)) continue;
        seen.add(o);
        if (K.some((k) => Math.min(p.hi[k], o.hi[k]) - Math.max(p.lo[k], o.lo[k]) < least) || madeTogether(p.thing, o.thing)) continue;
        if (tree && o.thing.kind.startsWith("nature.")) continue;
        const depth = depthOf(p, o, least);
        if (!depth || !(crossing(p, o) || within(p, o) || within(o, p))) continue;
        const pair = found.get(p.thing) ?? found.set(p.thing, new Map()).get(p.thing);
        if ((pair.get(o.thing)?.depth ?? 0) >= depth) continue;
        const at = middle(
          K.map((k) => Math.max(p.lo[k], o.lo[k])),
          K.map((k) => Math.min(p.hi[k], o.hi[k])),
        );
        pair.set(o.thing, { kind: [p.thing.kind, o.thing.kind].sort().join("  ><  "), depth, at });
      }
      if (!tree) push(grid, c, p);
    }
  }
  return [...found.values()].flatMap((m) => [...m.values()]);
}

const sizeOf = (m) => (m.size ??= K.map((k) => m.hi[k] - m.lo[k]));
/** The same model, or one made like it: the ski racks in a row differ only in their skis. */
const alike = (a, b) => a === b || K.every((k) => Math.abs(sizeOf(a)[k] - sizeOf(b)[k]) < 0.1 * Math.max(sizeOf(a)[k], sizeOf(b)[k]) + 0.02);

/** A car's paint, glass and lamps are meshes of their own about one point. */
const sameSpot = (a, b) => a.shape !== b.shape && [12, 13, 14].every((i) => Math.abs(a.at[i] - b.at[i]) < 0.01);

/** A row of equal things made in one go, which `insideEachOther` takes for parts of one thing. Touching is enough: their parts are often thin. */
export function rowsInsideThemselves(pieces, least = 0.1, touch = 0.02) {
  const whole = new Map(),
    grid = new Map(),
    found = [];
  for (const p of pieces) if (!p.snow && !p.thing.kind.includes(TREES)) push(whole, p.thing, p);
  for (const [thing, parts] of whole) {
    const shape = { ...boxOf(parts.flatMap((p) => [...p.shape.lo, ...p.shape.hi])), idx: BOX_FACES };
    shape.pos = Array.from({ length: 8 }, (_, c) => K.map((k) => (c & (1 << k) ? shape.hi[k] : shape.lo[k]))).flat();
    const box = new Piece(thing, shape);
    const seen = new Set();
    for (const c of cellsOver(box.lo, box.hi)) {
      for (const o of grid.get(c) ?? []) {
        if (seen.has(o)) continue;
        seen.add(o);
        if (!alike(shape, o.shape) || !madeTogether(thing, o.thing) || sameSpot(thing, o.thing)) continue;
        const depth = depthOf(box, o, least);
        if (!depth || !parts.some((p) => whole.get(o.thing).some((q) => depthOf(p, q, touch)))) continue;
        const at = middle(
          K.map((k) => Math.max(box.lo[k], o.lo[k])),
          K.map((k) => Math.min(box.hi[k], o.hi[k])),
        );
        found.push({ kind: `row of ${[...new Set([thing.kind, o.thing.kind])].sort().join("  ><  ")}`, depth, at });
      }
      push(grid, c, box);
    }
  }
  return found;
}

function pointIn(x, z, pts) {
  let odd = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
    if (pts[i][1] > z !== pts[j][1] > z && x < ((pts[j][0] - pts[i][0]) * (z - pts[i][1])) / (pts[j][1] - pts[i][1]) + pts[i][0]) odd = !odd;
  return odd;
}

export function throughHouses(pieces, { own, models }, buildings, least = 0.15) {
  const grid = new Map();
  for (const r of own) {
    const name = /^"(buildings|log-cabins|roofs)"/.exec(r.by[0])?.[1];
    if (!name) continue;
    const w = movedInto(r.at, models[r.shape].pos),
      idx = models[r.shape].idx;
    for (let i = 0; i < idx.length; i += 3) {
      const t = K.map((j) => K.map((k) => w[idx[i + j] * 3 + k]));
      const n = cross(minus(t[1], t[0]), minus(t[2], t[0])),
        l = Math.hypot(...n);
      if (l < 1e-6) continue;
      const face = { t, flat: t.flat(), n: n.map((v) => v / l), what: name === "roofs" ? "roof" : "wall", ...boxOf(t.flat()) };
      for (const c of cellsOver(face.lo, face.hi)) push(grid, c, face);
    }
  }
  const outlines = buildings.map((b) => ({ points: b.points, ...boxOf(b.points.flatMap(([x, z]) => [x, 0, z])) }));
  const underRoof = ([x, y, z]) =>
    outlines.some((o) => x > o.lo[0] && x < o.hi[0] && z > o.lo[2] && z < o.hi[2] && pointIn(x, z, o.points)) &&
    (grid.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL))) ?? []).some(
      (f) => f.what === "roof" && lineCuts([x + 0.001, y, z + 0.002], [x + 0.001, y + 60, z + 0.002], f.t),
    );

  const worst = new Map();
  for (const p of pieces) {
    if (p.snow || p.shape.idx.length > 6000) continue;
    let best = null;
    const faces = new Set([...cellsOver(p.lo, p.hi)].flatMap((c) => grid.get(c) ?? []));
    for (const f of faces) {
      if (K.some((k) => f.hi[k] < p.lo[k] || f.lo[k] > p.hi[k])) continue;
      const [a, b] = span(p.corners, f.n),
        plane = dot(f.n, f.t[0]);
      let depth = Math.min(b - plane, plane - a);
      for (const n of p.faces) {
        const [q, r] = span(p.corners, n),
          [s, t] = span(f.flat, n);
        const shared = Math.min(r, t) - Math.max(q, s);
        if (shared < 0.8 * Math.min(r - q, t - s) - 1e-6) depth = Math.min(depth, shared);
      }
      if (depth < least || (best && depth <= best.depth)) continue;
      if (p.trianglesIn(f.lo, f.hi).some((t) => cuts(t, f.t))) best = { depth, what: `through a ${f.what}` };
    }
    const at = middle(p.lo, p.hi);
    if (!best && underRoof(at)) best = { depth: Math.max(...K.map((k) => p.hi[k] - p.lo[k])), what: "shut in under a roof" };
    if (!best) continue;
    const key = `${best.what}: ${p.thing.kind}`;
    const old = worst.get(p.thing);
    if (!old || old.depth < best.depth) worst.set(p.thing, { kind: key, depth: best.depth, at });
  }
  return [...worst.values()];
}

const FLICKER_SKIP = /"(props-|yards|nature|building-details|sky|trees|roof-slabs|wheels|vehicle|venue-glass|lift-carrier|xc-latu)/;
const side = (a, b, p) => (b[0] - a[0]) * (p[1] - a[1]) - (b[1] - a[1]) * (p[0] - a[0]);
function sharedArea(a, b) {
  let poly = a;
  for (let i = 0; i < 3 && poly.length; i++) {
    const from = b[i],
      to = b[(i + 1) % 3],
      next = [];
    for (let k = 0; k < poly.length; k++) {
      const p = poly[k],
        q = poly[(k + 1) % poly.length],
        dp = side(from, to, p),
        dq = side(from, to, q);
      if (dp >= 0) next.push(p);
      if (dp >= 0 !== dq >= 0) next.push([p[0] + ((q[0] - p[0]) * dp) / (dp - dq), p[1] + ((q[1] - p[1]) * dp) / (dp - dq)]);
    }
    poly = next;
  }
  let area = 0;
  for (let k = 0; k < poly.length; k++) area += side([0, 0], poly[k], poly[(k + 1) % poly.length]) / 2;
  return { area, poly };
}

/** Faces of clearly different colours that lie in one plane and look the same way, so that the graphics card can't tell which is in front. */
export function flickering({ placed, own, models }, gap = 0.003, leastArea = 0.03) {
  const drawn = [...placed, ...own.filter((r) => !r.clear && !FLICKER_SKIP.test(r.by[0]) && (!atWorldMiddle(r) || r.by.includes('"world"')))];
  const faces = [],
    grid = new Map();
  for (const r of drawn) {
    const thing = { kind: kindOf(r) },
      m = models[r.shape],
      w = movedInto(r.at, m.pos);
    for (let i = 0; i < m.idx.length; i += 3) {
      const t = K.map((j) => K.map((k) => w[m.idx[i + j] * 3 + k]));
      const n = cross(minus(t[1], t[0]), minus(t[2], t[0])),
        l = Math.hypot(...n);
      if (l < leastArea || n[1] / l < -0.7) continue;
      const { lo, hi } = boxOf(t.flat());
      if (hi[0] - lo[0] > 80 || hi[2] - lo[2] > 80) continue;
      const unit = n.map((v) => v / l);
      const id = faces.push({ t, n: unit, d: dot(unit, t[0]), colour: colourAt(m, m.idx[i]), thing }) - 1;
      for (const c of cellsOver(lo, hi, FLAT_CELL)) push(grid, c, id);
    }
  }
  const seen = new Set(),
    found = new Map();
  for (const cell of grid.values()) {
    cell.sort((a, b) => faces[a].n[0] - faces[b].n[0]);
    for (let i = 0; i < cell.length; i++)
      for (let j = i + 1; j < cell.length; j++) {
        const a = faces[cell[i]],
          b = faces[cell[j]];
        if (b.n[0] - a.n[0] > 0.003) break;
        if (Math.abs(a.n[1] - b.n[1]) > 0.003 || Math.abs(a.n[2] - b.n[2]) > 0.003 || Math.abs(dot(a.n, b.t[0]) - a.d) > 0.3) continue;
        if (Math.max(...K.map((k) => Math.abs(a.colour[k] - b.colour[k]))) < 12) continue;
        const pair = Math.min(cell[i], cell[j]) * 1e8 + Math.max(cell[i], cell[j]);
        if (seen.has(pair)) continue;
        seen.add(pair);
        const right = cross(Math.abs(a.n[1]) > 0.7 ? AXES[0] : AXES[1], a.n),
          l = Math.hypot(...right),
          u = right.map((v) => v / l),
          v = cross(a.n, u);
        const flat = (f) => f.t.map((p) => [dot(minus(p, a.t[0]), u), dot(minus(p, a.t[0]), v)]);
        const { area, poly } = sharedArea(flat(a), flat(b));
        if (area < leastArea / 2) continue;
        const [x, y] = [0, 1].map((k) => poly.reduce((s, p) => s + p[k], 0) / poly.length);
        const at = K.map((k) => a.t[0][k] + x * u[k] + y * v[k]);
        // measured where they meet: a small face's own tilt is rounded, and far from it that adds up to centimetres
        if (Math.abs(dot(b.n, minus(at, b.t[0]))) > gap) continue;
        const key = a.thing === b.thing ? `within ${a.thing.kind}` : [a.thing.kind, b.thing.kind].sort().join("  ><  ");
        const old = found.get(a.thing)?.get(b.thing);
        if (old && old.depth >= area) continue;
        if (!found.has(a.thing)) found.set(a.thing, new Map());
        found.get(a.thing).set(b.thing, { kind: key, depth: area, at });
      }
  }
  return [...found.values()].flatMap((m) => [...m.values()]);
}

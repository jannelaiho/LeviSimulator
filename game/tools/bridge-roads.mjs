// The elevation model has bridges removed, so a road over an underpass drops into the cut below it, and a street
// under a footbridge climbs over the footbridge's ramp. This levels both: every road crossing is at grade.
// build_world.py runs it after writing height.bin; running it again changes nothing.
import fs from "node:fs";
import { placeJson } from "../placeConfig.ts";

const STEP = 2;
const SPAN = 44;
const REACH = 70;
const MIN_DIP = 1.5;
const MIN_BARE_DIP = 2.5;
const STRAIGHT = 0.9;
const MIN_HUMP = 3;
const ROAD_SHOULDER = 5;
const PATH_SHOULDER = 2;
const LOWER_ROAD_SHOULDER = 3;
const BANK_SLOPE = 0.5;
const PATH_GRADE = 0.15;
const PATH_MERGE_GRADE = 0.05;
const PISTE_GRADE = 0.1;
const PISTE_WIDTH = 8;
const MAX_BANK = 24;
const LAKE_NODES = 250;

const isDriven = (r) => r.kind === "main" || r.kind === "street" || r.kind === "service";
const isPiste = (p) => !p.area && (p.type === "downhill" || p.type === "nordic");
const key = (p) => `${p[0]},${p[1]}`;

export function heightReader(h, n, size) {
  const cell = size / (n - 1);
  return (x, z) => {
    const px = Math.min(Math.max((x + size / 2) / cell, 0), n - 1.001);
    const pz = Math.min(Math.max((z + size / 2) / cell, 0), n - 1.001);
    const i = Math.floor(px);
    const j = Math.floor(pz);
    const a = px - i;
    const b = pz - j;
    const k = j * n + i;
    return (h[k] * (1 - a) + h[k + 1] * a) * (1 - b) + (h[k + n] * (1 - a) + h[k + n + 1] * a) * b;
  };
}

function vertexIndex(lines) {
  const at = new Map();
  lines.forEach((line, owner) => {
    line.points.forEach((p, i) => {
      const k = key(p);
      if (!at.has(k)) at.set(k, []);
      at.get(k).push({ owner, i });
    });
  });
  return at;
}

function straightOn(lines, vertices, start, from, end) {
  const out = [];
  const used = new Set([start]);
  let prev = from;
  let cur = end;
  let left = REACH;
  while (left > 0) {
    const dx = cur[0] - prev[0];
    const dz = cur[1] - prev[1];
    let best = null;
    for (const { owner, i } of vertices.get(key(cur)) ?? []) {
      if (used.has(owner)) continue;
      for (const dir of [1, -1]) {
        const q = lines[owner].points[i + dir];
        if (!q) continue;
        const cos = ((q[0] - cur[0]) * dx + (q[1] - cur[1]) * dz) / (Math.hypot(q[0] - cur[0], q[1] - cur[1]) * Math.hypot(dx, dz) || 1);
        if (cos > (best?.cos ?? 0.3)) best = { cos, owner, i, dir };
      }
    }
    if (!best) break;
    used.add(best.owner);
    const pts = lines[best.owner].points;
    for (let i = best.i + best.dir; pts[i] && left > 0; i += best.dir) {
      left -= Math.hypot(pts[i][0] - cur[0], pts[i][1] - cur[1]);
      out.push(pts[i]);
      prev = cur;
      cur = pts[i];
    }
  }
  return out;
}

function sample(points) {
  const out = [];
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const [x, z] = points[i];
    out.push({ x, z, s });
    const next = points[i + 1];
    if (!next) break;
    const len = Math.hypot(next[0] - x, next[1] - z);
    const n = Math.max(1, Math.round(len / STEP));
    for (let k = 1; k < n; k++) out.push({ x: x + ((next[0] - x) * k) / n, z: z + ((next[1] - z) * k) / n, s: s + (len * k) / n });
    s += len;
  }
  return out;
}

function bridged(samples, heights) {
  const out = heights.slice();
  for (let i = 0; i < samples.length; i++)
    for (let j = i + 2; j < samples.length && samples[j].s - samples[i].s <= SPAN; j++) {
      const run = samples[j].s - samples[i].s;
      if (Math.hypot(samples[j].x - samples[i].x, samples[j].z - samples[i].z) < STRAIGHT * run) continue;
      for (let k = i + 1; k < j; k++) {
        const t = (samples[k].s - samples[i].s) / run;
        out[k] = Math.max(out[k], heights[i] * (1 - t) + heights[j] * t);
      }
    }
  return out;
}

/** Stretches of driven road that drop at least `minDip` below a straight deck over at most SPAN metres. */
export function findGaps(roads, heightAt, minDip = MIN_DIP) {
  const driven = roads.filter((r) => isDriven(r) && r.points.length > 1);
  const vertices = vertexIndex(driven);
  const gaps = [];
  driven.forEach((road, owner) => {
    const p = road.points;
    const before = straightOn(driven, vertices, owner, p[1], p[0]).reverse();
    const after = straightOn(driven, vertices, owner, p[p.length - 2], p[p.length - 1]);
    const samples = sample([...before, ...p, ...after]);
    const ground = samples.map((q) => heightAt(q.x, q.z));
    const deck = bridged(samples, ground);
    for (let i = 0; i < samples.length; i++) {
      if (deck[i] - ground[i] < 0.01) continue;
      let j = i;
      let depth = 0;
      while (j < samples.length && deck[j] - ground[j] >= 0.01) {
        depth = Math.max(depth, deck[j] - ground[j]);
        j++;
      }
      if (depth >= minDip)
        gaps.push({
          road: road.id,
          width: road.width,
          depth,
          deck: samples.slice(i, j).map((q, k) => ({ x: q.x, z: q.z, y: deck[i + k], raise: deck[i + k] - ground[i + k] })),
        });
      i = j;
    }
  });
  return gaps;
}

function deckNear(gaps, x, z) {
  let best = null;
  for (const gap of gaps)
    for (const q of gap.deck) {
      const d = Math.hypot(q.x - x, q.z - z);
      if (d <= gap.width / 2 + ROAD_SHOULDER && q.raise > 0.3 && (!best || d < best.d)) best = { d, y: q.y };
    }
  return best;
}

function pathRamps(paths, gaps, heightAt) {
  const nodes = [];
  const byVertex = new Map();
  for (const path of paths) {
    let prev = -1;
    for (const q of sample(path.points)) {
      const k = key([q.x, q.z]);
      let id = byVertex.get(k);
      if (id === undefined) {
        id = nodes.length;
        byVertex.set(k, id);
        nodes.push({
          x: q.x,
          z: q.z,
          width: path.width ?? PISTE_WIDTH,
          isPath: !!path.width,
          ground: heightAt(q.x, q.z),
          fill: 0,
          deck: 0,
          next: [],
        });
      }
      if (prev >= 0 && prev !== id) {
        const d = Math.hypot(nodes[prev].x - q.x, nodes[prev].z - q.z);
        nodes[prev].next.push([id, d]);
        nodes[id].next.push([prev, d]);
      }
      prev = id;
    }
  }
  const open = [];
  nodes.forEach((n, id) => {
    const deck = deckNear(gaps, n.x, n.z);
    if (!deck || deck.y <= n.ground) return;
    n.deck = deck.y;
    n.fill = deck.y - n.ground;
    open.push(id);
  });
  while (open.length) {
    const n = nodes[open.pop()];
    for (const [id, d] of n.next) {
      const m = nodes[id];
      const descent = (n.ground - m.ground) / d;
      const merge = m.isPath ? Math.min(PATH_GRADE, Math.max(PATH_MERGE_GRADE, PATH_GRADE - descent)) : PISTE_GRADE;
      const fill = n.fill - d * merge;
      if (fill <= m.fill + 1e-6 || m.ground >= n.deck) continue;
      m.fill = fill;
      m.deck = n.deck;
      open.push(id);
    }
  }
  return nodes.filter((n) => n.fill > 0).map((n) => ({ x: n.x, z: n.z, width: n.width, y: Math.min(n.ground + n.fill, n.deck) }));
}

function eachNodeNear(p, reach, n, size, visit) {
  const cell = size / (n - 1);
  const first = (v) => Math.max(0, Math.ceil((v - reach + size / 2) / cell));
  const last = (v) => Math.min(n - 1, Math.floor((v + reach + size / 2) / cell));
  for (let j = first(p.z); j <= last(p.z); j++)
    for (let i = first(p.x); i <= last(p.x); i++) visit(j * n + i, Math.hypot(i * cell - size / 2 - p.x, j * cell - size / 2 - p.z));
}

function raise(h, n, size, points, shoulder, others, locked) {
  const lift = new Float64Array(n * n).fill(-Infinity);
  const nearest = new Float64Array(n * n).fill(Infinity);
  for (const p of points) {
    const flat = p.width / 2 + shoulder;
    eachNodeNear(p, flat + MAX_BANK, n, size, (k, d) => {
      if (d <= flat) {
        if (d < nearest[k]) {
          nearest[k] = d;
          lift[k] = p.y;
        }
      } else if (nearest[k] === Infinity) lift[k] = Math.max(lift[k], p.y - (d - flat) * BANK_SLOPE);
    });
  }
  for (const p of others) {
    const flat = p.width / 2 + LOWER_ROAD_SHOULDER;
    eachNodeNear(p, flat + MAX_BANK, n, size, (k, d) => {
      lift[k] = Math.min(lift[k], p.y + Math.max(0, d - flat) * BANK_SLOPE);
    });
  }
  let changed = 0;
  for (let k = 0; k < lift.length; k++)
    if (lift[k] > h[k] + 0.02 && !locked[k]) {
      h[k] = lift[k];
      changed++;
    }
  return changed;
}

function lakeNodes(h, n) {
  const counts = new Map();
  for (const v of h) counts.set(v, (counts.get(v) ?? 0) + 1);
  const out = new Uint8Array(n * n);
  for (let j = 1; j < n - 1; j++)
    for (let i = 1; i < n - 1; i++) {
      const k = j * n + i;
      if (counts.get(h[k]) <= LAKE_NODES) continue;
      if ([-n - 1, -n, -n + 1, -1, 1, n - 1, n, n + 1].every((d) => h[k + d] === h[k])) out[k] = 1;
    }
  return out;
}

function fill(h, n, size, features, locked, minDip, accept) {
  const at = heightReader(h, n, size);
  const gaps = findGaps(features.roads, at, minDip).filter(accept);
  if (!gaps.length) return { gaps, changed: 0 };
  const paths = features.roads.filter((r) => !isDriven(r) && r.points.length > 1);
  const pistes = features.pistes.filter(isPiste).map((p) => ({ points: p.points }));
  const ramps = [...pathRamps(paths, gaps, at), ...pathRamps(pistes, gaps, at)];
  const decks = gaps.flatMap((g) => g.deck.map((q) => ({ ...q, width: g.width })));
  const others = features.roads
    .filter(isDriven)
    .flatMap((r) => sample(r.points).map((q) => ({ ...q, width: r.width, y: at(q.x, q.z) })))
    .filter((q) => !decks.some((d) => Math.hypot(d.x - q.x, d.z - q.z) < d.width / 2 + 1));
  const changed = raise(h, n, size, decks, ROAD_SHOULDER, others, locked) + raise(h, n, size, ramps, PATH_SHOULDER, others, locked);
  return { gaps, changed };
}

function footbridgeRamps(paths, heightAt) {
  const vertices = vertexIndex(paths);
  const crests = [];
  paths.forEach((path, owner) => {
    const p = path.points;
    const before = straightOn(paths, vertices, owner, p[1], p[0]).reverse();
    const after = straightOn(paths, vertices, owner, p[p.length - 2], p[p.length - 1]);
    const samples = sample([...before, ...p, ...after]);
    const y = samples.map((q) => heightAt(q.x, q.z));
    const lowest = (from, dir) => {
      let low = Infinity;
      for (let k = from; samples[k] && Math.abs(samples[k].s - samples[from].s) <= REACH; k += dir) low = Math.min(low, y[k]);
      return low;
    };
    samples.forEach((q, i) => {
      if (y[i] - Math.max(lowest(i, 1), lowest(i, -1)) > MIN_HUMP) crests.push(q);
    });
  });
  return crests;
}

export function bridgeRoads(h, n, size, features) {
  const locked = lakeNodes(h, n);
  const crests = footbridgeRamps(
    features.roads.filter((r) => !isDriven(r) && r.points.length > 1),
    heightReader(h, n, size),
  );
  const crossedBy = (g, line) => line.some((p) => g.deck.some((q) => q.raise > g.depth * 0.8 && Math.hypot(p.x - q.x, p.z - q.z) < 3));
  const upsideDown = h.map((v) => -v);
  const humps = fill(upsideDown, n, size, features, locked, MIN_HUMP, (g) => crossedBy(g, crests));
  if (humps.changed) upsideDown.forEach((v, k) => (h[k] = -v));
  const crossings = [...features.roads.filter((r) => !isDriven(r)), ...features.pistes.filter(isPiste)].flatMap((r) => sample(r.points));
  const dips = fill(h, n, size, features, locked, MIN_DIP, (g) => g.depth >= MIN_BARE_DIP || crossedBy(g, crossings));
  return { dips: dips.gaps, humps: humps.gaps, changed: dips.changed + humps.changed };
}

export function loadWorld(dir) {
  const meta = JSON.parse(fs.readFileSync(`${dir}/meta.json`, "utf8"));
  const features = JSON.parse(fs.readFileSync(`${dir}/features.json`, "utf8"));
  const bytes = fs.readFileSync(`${dir}/${meta.heightFile}`);
  const raw = new Uint16Array(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.length));
  const range = meta.heightMax - meta.heightMin;
  return { meta, features, raw, h: Float64Array.from(raw, (v) => meta.heightMin + (v / 65535) * range) };
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const dir = process.argv[2] ?? new URL(`../public/${placeJson.world}`, import.meta.url).pathname;
  const { meta, features, raw, h } = loadWorld(dir);
  const { dips, humps, changed } = bridgeRoads(h, meta.heightGrid, meta.size, features);
  for (const [name, gaps] of Object.entries({ dips, humps }))
    for (const g of gaps) {
      const mid = g.deck.reduce((a, b) => (b.raise > a.raise ? b : a));
      console.log(`${name} ${g.road} ${g.depth.toFixed(1)} m at ${mid.x.toFixed(0)}, ${mid.z.toFixed(0)}`);
    }
  if (changed) {
    const scale = 65535 / (meta.heightMax - meta.heightMin);
    h.forEach((v, k) => {
      raw[k] = Math.min(65535, Math.max(0, Math.round((v - meta.heightMin) * scale)));
    });
    fs.writeFileSync(`${dir}/${meta.heightFile}`, new Uint8Array(raw.buffer));
  }
  console.log(`bridge-roads: ${dips.length} dips, ${humps.length} humps, ${changed} height nodes changed`);
}

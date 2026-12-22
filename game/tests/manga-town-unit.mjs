import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
installBrowserStubs();

const out = await build({
  stdin: {
    contents: `
import * as THREE from "three";
import * as hooks from "./src/art/hooks.ts";
import { mangaBuildings, ROOF_SNOW_M, sagBuilding } from "./src/art/manga/buildings.ts";
export const flat = [];
function bendBuilding(points, ground, top) {
  const bend = sagBuilding(points, ground, top);
  return {
    ...bend,
    split(mesh, from, peak) {
      bend.split(mesh, from, peak);
      const want = mesh.pos.slice(from * 3);
      for (let i = 0; i < want.length; i += 3) bend.move(want, i);
      flat.push({ mesh, from: from * 3, want });
    },
  };
}
hooks.useArtStyle({ values: { buildings: () => mangaBuildings, roofSnow: (today) => ({ ...today, depth: ROOF_SNOW_M }) }, models: { bendBuilding } });
const { Heightfield, buildTerrain } = await import("./src/world/terrain.ts");
const { WorldQueries } = await import("./src/world/queries.ts");
const { GlowMap } = await import("./src/world/lights.ts");
const { MeshBuilder, Proto } = await import("./src/world/mesh.ts");
const { Town } = await import("./src/world/town.ts");
const P = await import("./src/roofstairs/plan.ts");
const { RoofStairsView } = await import("./src/roofstairs/view.ts");
export { GlowMap, Heightfield, MeshBuilder, P, Proto, RoofStairsView, THREE, Town, WorldQueries, buildTerrain };
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const W = `${ROOT}public/world/`;
const meta = JSON.parse(readFileSync(`${W}meta.json`, "utf8"));
const f = JSON.parse(readFileSync(`${W}features.json`, "utf8"));
const hb = readFileSync(W + meta.heightFile);
const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
const terrain = M.buildTerrain(hf, { image: {} }, 2);
const q = new M.WorldQueries(f, meta.size / 2);
q.groundAt = (x, z) => hf.heightAt(x, z);

let straight = 0,
  bent = 0,
  at = [];
const { add, bend } = M.MeshBuilder.prototype;
/** Ready-made parts move whole, so only what is drawn piece by piece is measured. */
const parts = new WeakMap();
M.MeshBuilder.prototype.add = function (...args) {
  const later = this.deferred;
  this.deferred = false;
  if (!parts.has(this)) parts.set(this, new Set());
  const from = this.idx.length;
  add.apply(this, args);
  for (let t = from; t < this.idx.length; t += 3) parts.get(this).add(t);
  this.deferred = later;
};
M.MeshBuilder.prototype.bend = function (from, move) {
  const before = this.pos.slice(from[0]);
  const first = this.idx.findLastIndex((v) => v * 3 < from[0]) + 1;
  bend.call(this, from, move);
  for (let t = first; t + 2 < this.idx.length; t += 3) {
    if (parts.get(this)?.has(t)) continue;
    for (const [a, b] of [
      [this.idx[t], this.idx[t + 1]],
      [this.idx[t + 1], this.idx[t + 2]],
    ]) {
      if (Math.abs(before[a * 3 - from[0] + 1] - before[b * 3 - from[0] + 1]) > 0.2) continue;
      const mid = [0, 1, 2].map((k) => (before[a * 3 - from[0] + k] + before[b * 3 - from[0] + k]) / 2);
      const p = mid.slice();
      move(p, 0);
      bent = Math.max(bent, Math.abs(p[1] - mid[1]));
      const gap = Math.abs((this.pos[a * 3 + 1] + this.pos[b * 3 + 1]) / 2 - p[1]);
      if (gap > straight) [straight, at] = [gap, mid];
    }
  }
};
const info = console.info;
console.info = noop;
const town = new M.Town(hf, f, q, new M.GlowMap(meta.size / 2, 8), [], terrain.uniforms);
console.info = info;
Object.assign(M.MeshBuilder.prototype, { add, bend });

ok(M.flat.length > 100 && M.flat.every(({ mesh, from, want }) => want.every((v, i) => mesh.pos[from + i] === v)), "walls and roofs are bent");
ok(bent > 0.4, `what is fixed to them is bent the same way (up to ${bent.toFixed(2)} m)`);
{
  const parts = new M.MeshBuilder(false, false, true);
  const cube = new M.Proto([{ geo: new M.THREE.BoxGeometry(1, 1, 1), color: new M.THREE.Color(1, 1, 1) }]);
  parts.add(cube, new M.THREE.Matrix4().makeTranslation(0, 5, 0));
  const mark = parts.mark();
  parts.add(cube, new M.THREE.Matrix4().makeTranslation(0, 5, 0));
  parts.bend(mark, (pos, i) => void (pos[i + 1] -= 2));
  const y = parts
    .geometry()
    .getAttribute("position")
    .array.filter((_, i) => i % 3 === 1);
  ok(
    Math.max(...y.slice(0, y.length / 2)) === 5.5 && Math.max(...y.slice(y.length / 2)) === 3.5,
    "a ready-made part moves whole, and only the ones added after the mark",
  );
}
ok(straight < 0.15, `ledges, glass and boards follow the bent wall (off by ${straight.toFixed(3)} m at most, near ${at.map(Math.round)})`);

const probes = { terrain: q.groundAt, ground: q.groundAt, taken: () => false, nearDoor: () => false, roadEdge: () => 99 };
const plan = M.P.planRoofAccess(f.buildings, f.venues, town.roofInfo, probes, town.windows);
const ladders = plan.list.filter((a) => a.kind === "ladder" && a.ridge > 0);
const roof = town.group.getObjectByName("roofs").geometry.getAttribute("position").array;
const snowAt = (x, z) => {
  let y = Number.NEGATIVE_INFINITY;
  for (let i = 0; i < roof.length; i += 9) {
    const ax = roof[i] - x,
      bx = roof[i + 3] - x,
      cx = roof[i + 6] - x;
    if ((ax > 0 && bx > 0 && cx > 0) || (ax < 0 && bx < 0 && cx < 0)) continue;
    const az = roof[i + 2] - z,
      bz = roof[i + 5] - z,
      cz = roof[i + 8] - z;
    const a = bx * cz - bz * cx,
      b = cx * az - cz * ax,
      c = ax * bz - az * bx,
      s = a + b + c;
    if (Math.abs(s) < 1e-6 || Math.min(a / s, b / s, c / s) < 0) continue;
    y = Math.max(y, (a * roof[i + 1] + b * roof[i + 4] + c * roof[i + 7]) / s);
  }
  return y;
};
const gaps = [];
for (const l of ladders) {
  const view = new M.RoofStairsView([l], meta.size / 2, 650, town.roofInfo);
  const p = view.group.children[0].geometry.getAttribute("position").array;
  for (let i = 0; i < p.length; i += 72) {
    const d = (p[i] - l.ox) * l.nx + (p[i + 2] - l.oz) * l.nz;
    if (d > l.eave - 0.3 || d < -l.ridge + 0.5 || p[i + 1] < l.step - 0.3) continue;
    const gap = p[i + 1] - snowAt(p[i], p[i + 2]);
    gaps.push(gap);
  }
}
gaps.sort((a, b) => a - b);
// some ladders cross a dormer, a neighbour's roof or an eave the snow has slid off, in today's look too
const [under, over] = [0.03, 0.85].map((share) => gaps[Math.floor(share * gaps.length)]);
ok(ladders.length > 20, `${ladders.length} ladders go over a roof`);
ok(under > -0.1 && over < 0.25, `ladders lie on the drawn snow (${under.toFixed(2)} to ${over.toFixed(2)} m above it)`);

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}

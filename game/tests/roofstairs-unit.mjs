// Node unit checks for roof stairs and ladders (src/roofstairs): the pick by building id, the stair sizes, then the
// placement on the whole world as the game builds it at load (town, props, roads, doors), twice, and what it keeps
// clear of: doors and counters, roads and parking, props, other buildings, steep ground. Then the solids the
// placement makes: you walk up a tower's flights, stand on its landings and step onto the roof; NPCs and cars are
// kept out, the camera is not.
//   node tests/roofstairs-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources are bundled in memory with esbuild, with ROOFSTAIRS_ENABLED switched on in that bundle only (as a
// VITE_FLAGS build does), so the town keeps the roof lines the placement reads.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;

const ctx2d = () =>
  new Proxy(
    {},
    {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "getImageData") return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (k === "measureText") return (s) => ({ width: String(s).length * 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
        if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern") return () => ({ addColorStop() {} });
        return () => {};
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    },
  );
const noop = () => {};
globalThis.document = {
  createElement: (n) =>
    n === "canvas"
      ? { width: 1, height: 1, style: {}, getContext: ctx2d, toDataURL: () => "", addEventListener: noop }
      : { style: {}, appendChild: noop, addEventListener: noop },
  querySelector: () => null,
  body: { appendChild: noop },
  addEventListener: noop,
};
globalThis.window = globalThis;
globalThis.addEventListener = noop;
globalThis.removeEventListener = noop;
globalThis.requestAnimationFrame = () => 0;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.screen = { width: 1920, height: 1080 };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.matchMedia = () => ({ matches: false });
globalThis.Image = class {};

const flagsOn = {
  name: "roofstairs-on",
  setup(b) {
    b.onLoad({ filter: /src[\\/]flags\.ts$/ }, (a) => ({
      contents: readFileSync(a.path, "utf8").replace("ROOFSTAIRS_ENABLED: boolean = false", "ROOFSTAIRS_ENABLED: boolean = true"),
      loader: "ts",
    }));
  },
};

const out = await build({
  stdin: {
    contents: `
export { Heightfield, buildTerrain } from "./src/world/terrain.ts";
export { WorldQueries } from "./src/world/queries.ts";
export { GlowMap } from "./src/world/lights.ts";
export { Town } from "./src/world/town.ts";
export { XcTracks, LIFT as XC_LIFT } from "./src/world/xcTracks.ts";
export { Yards } from "./src/world/yards.ts";
export { RoadSurface } from "./src/world/roads.ts";
export { SlopeJumps } from "./src/world/slopeJumps.ts";
export { Props } from "./src/world/props.ts";
export { setSolidSink } from "./src/world/thinSolids.ts";
export { KeepClear } from "./src/world/keepClear.ts";
export { XC_ENABLED, ROOFSTAIRS_ENABLED } from "./src/flags.ts";
export * as P from "./src/roofstairs/plan.ts";
export { RoofSolids } from "./src/roofstairs/solids.ts";
export { surfaceAt } from "./src/sim/climbShape.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  plugins: [flagsOn],
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { P } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// ---- the pick and the sizes
{
  ok(M.ROOFSTAIRS_ENABLED, "the bundle has the flag on");
  const ids = Array.from({ length: 4000 }, (_, i) => `b${1000003 * i + 17}`);
  const share = ids.filter((id) => P.picked(id)).length / ids.length;
  ok(share > 0.35 && share < 0.45, `about ${P.SHARE}% of buildings are picked (${(share * 100).toFixed(1)}%)`);
  ok(
    ids.every((id) => P.picked(id) === P.picked(String(id))),
    "the pick depends on the id alone",
  );
  for (const h of [2.4, 3.3, 4, 6.5, 9.8, 16.6]) {
    const st = P.stairSteps(h);
    ok(
      Math.abs(st.flights * st.rise - h) < 1e-9 && st.rise >= 1.05 && st.rise <= 2.4 && Math.abs(st.run * P.STAIR.slope - st.rise) < 1e-9,
      `a ${h} m climb: ${st.flights} flights of ${st.rise.toFixed(2)} m over ${st.run.toFixed(2)} m`,
    );
  }
}

// ---- the whole world, built as world/index.ts builds it
const W = ROOT + "public/world/";
const meta = JSON.parse(readFileSync(W + "meta.json", "utf8"));
const f = JSON.parse(readFileSync(W + "features.json", "utf8"));
const hb = readFileSync(W + meta.heightFile);
const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
const terrain = M.buildTerrain(hf, { image: {} }, 2);
const q = new M.WorldQueries(f, meta.size / 2);
q.groundAt = (x, z) => hf.heightAt(x, z);
M.setSolidSink((x, z, r) => q.addCircle(x, z, r));
const glow = new M.GlowMap(meta.size / 2, 8);
const lights = [];
const info = console.info;
console.info = noop;
const town = new M.Town(hf, f, q, glow, lights, terrain.uniforms);
const xc = M.XC_ENABLED ? new M.XcTracks(hf, f, glow, lights, terrain.uniforms, terrain.heightTex, terrain.detailTex) : null;
if (xc)
  for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
    l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
const keepClear = new M.KeepClear();
keepClear.doors(town.doors, f.venues);
const props = new M.Props(hf, f, q, town, glow, lights, terrain.uniforms, keepClear);
new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
props.finishOpenYards();
const roads = new M.RoadSurface(hf, f, q, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
if (xc) for (const t of xc.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, M.XC_LIFT);
const jumps = new M.SlopeJumps(hf, f, (x, z, r) => q.obstacleNear(x, z, r));
console.info = info;
const world = {
  heightAt: (x, z) => hf.heightAt(x, z) + jumps.bump(x, z) + roads.deck.at(x, z),
  roadDeckAt: (x, z) => roads.deck.at(x, z),
  isOnRoad: (x, z) => q.isOnRoad(x, z),
  ground: { hf },
  placement: {
    occHit: (x, z, r) => props.occ.hit(x, z, r),
    obstacleNear: (x, z, r) => q.obstacleNear(x, z, r),
    roadEdge: (x, z) => q.nearestRoad(x, z)?.edge ?? Number.POSITIVE_INFINITY,
  },
  keepClear,
};

const t0 = performance.now();
const plan = P.planRoofAccess(f.buildings, f.venues, town.roofInfo, P.worldProbes(world));
const ms = performance.now() - t0;
const again = P.planRoofAccess(f.buildings, f.venues, town.roofInfo, P.worldProbes(world));
const stairs = plan.list.filter((a) => a.kind === "stairs");
const ladders = plan.list.filter((a) => a.kind === "ladder");
const byId = new Map(f.buildings.map((b) => [b.id, b]));
console.log(
  `     ${plan.list.length} ways up (${stairs.length} stairs, ${ladders.length} ladders) on ${f.buildings.length} buildings, ${plan.skipped.length} picked but no room, ${ms.toFixed(0)} ms`,
);
ok(JSON.stringify(plan) === JSON.stringify(again), "the placement comes out the same every time");
const share = plan.list.length / f.buildings.length;
ok(share > 0.22 && share < 0.34, `a quarter to a third of the buildings get a way up (${(share * 100).toFixed(1)}%)`);
ok(stairs.length >= 10 && ladders.length >= 40, `both stairs (${stairs.length}) and ladders (${ladders.length}) are placed`);
ok(!!plan.hotel && plan.list.some((a) => a.building === plan.hotel && a.kind === "stairs"), `the player's hotel has stairs (${plan.hotel})`);
ok(
  plan.list.every((a) => a.building === plan.hotel || P.picked(a.building)),
  "only picked buildings (and the hotel) get one",
);
ok(
  stairs.every(
    (a) =>
      ["hotel", "commercial", "apartments", "industrial", "other"].includes(byId.get(a.building).kind) ||
      byId.get(a.building).roof === "flat" ||
      a.building === plan.hotel ||
      Math.abs(byId.get(a.building).points.reduce((t, p, i, q) => t + p[0] * q[(i + 1) % q.length][1] - q[(i + 1) % q.length][0] * p[1], 0)) / 2 >= 250,
  ),
  "stairs go on hotels, shops, apartments, halls, flat roofs and big buildings",
);
const roofLadders = ladders.filter((a) => a.ridge > 0);
const plain = ladders.filter((a) => a.ridge === 0);
console.log(`     ${roofLadders.length} ladders with a roof ladder, ${plain.length} plain ones where nothing else fits`);
ok(
  roofLadders.every((a) => ["cabin", "house"].includes(byId.get(a.building).kind)),
  "ladders with a roof ladder go on cabins and houses",
);

// ---- what each placement keeps clear of
const footprintPts = (a) => {
  const pts = [];
  if (a.kind === "stairs") {
    const TL = P.towerLength(a);
    for (let s = 0; s <= TL + 1e-6; s += TL / 6) for (let d = a.gap; d <= a.gap + 2 * a.lane + 1e-6; d += a.lane / 2) pts.push(P.toWorld(a, s, d));
  } else for (const s of [-0.3, 0, 0.3]) for (let d = 0.3; d <= a.off + 0.6; d += 0.3) pts.push(P.toWorld(a, s, d));
  return pts;
};
const pip = (x, z, pts) => {
  let c = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++)
    if (pts[i][1] > z !== pts[j][1] > z && x < ((pts[j][0] - pts[i][0]) * (z - pts[i][1])) / (pts[j][1] - pts[i][1]) + pts[i][0]) c = !c;
  return c;
};
const seg = (x, z, a, b) => {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const l = dx * dx + dz * dz;
  const t = l ? Math.max(0, Math.min(1, ((x - a[0]) * dx + (z - a[1]) * dz) / l)) : 0;
  return Math.hypot(a[0] + dx * t - x, a[1] + dz * t - z);
};
const nearOther = (x, z, self) =>
  f.buildings.some((b) => b.id !== self && (pip(x, z, b.points) || b.points.some((p, i) => seg(x, z, p, b.points[(i + 1) % b.points.length]) < 0.5)));
const fails = { door: [], road: [], prop: [], other: [], steep: [] };
for (const a of plan.list) {
  const pts = footprintPts(a);
  const gs = pts.map(([x, z]) => world.heightAt(x, z));
  if (pts.some(([x, z]) => keepClear.hit(x, z, 0.3))) fails.door.push(a.building);
  if (pts.some(([x, z]) => q.isOnRoad(x, z) || roads.deck.at(x, z) > 0.02)) fails.road.push(a.building);
  if (pts.some(([x, z]) => q.obstacleNear(x, z, 0.3) || props.occ.hit(x, z, 0.3))) {
    fails.prop.push(a.building);
    if (process.env.DBG)
      console.log(
        a,
        pts
          .filter(([x, z]) => q.obstacleNear(x, z, 0.3) || props.occ.hit(x, z, 0.3))
          .map(([x, z]) => [x, z, q.obstacleNear(x, z, 0.3), props.occ.hit(x, z, 0.3), q.obstacleNear(x, z, 0.35)]),
      );
  }
  if (pts.some(([x, z]) => nearOther(x, z, a.building))) fails.other.push(a.building);
  if (Math.max(...gs) - Math.min(...gs) > 0.85) fails.steep.push(a.building);
}
ok(fails.door.length === 0, `none in front of a door or a counter ${fails.door.join(" ")}`);
ok(fails.road.length === 0, `none on a road, path or parking bay ${fails.road.join(" ")}`);
ok(fails.prop.length === 0, `none on a parked car, prop or other solid ${fails.prop.join(" ")}`);
ok(fails.other.length === 0, `none against another building ${fails.other.join(" ")}`);
ok(fails.steep.length === 0, `none on steep ground ${fails.steep.join(" ")}`);
ok(
  stairs.every((a) => Math.abs(a.foot + a.flights * a.rise - a.top) < 1e-6 && a.top - a.foot >= 2),
  "every tower's flights climb from its foot to the roof's edge",
);
ok(
  stairs.every((a) => {
    const b = byId.get(a.building);
    const top = (a.flights % 2 === 0 ? 0 : a.land + a.run) + a.land / 2;
    const [x, z] = P.toWorld(a, top, -0.5);
    return pip(x, z, b.points);
  }),
  "every tower's top landing bridges onto its own roof",
);
ok(
  plain.every((a) => {
    const [x, z] = P.toWorld(a, 0, -0.5);
    return pip(x, z, byId.get(a.building).points);
  }),
  "every plain ladder's walkway reaches over onto its own roof",
);
ok(
  ladders.every((a) => a.step - a.foot >= 1.8 && a.step - a.foot <= 20 && a.off > a.eave && (a.ridge === 0 ? a.ridgeY === a.step : a.ridgeY > a.step)),
  "every ladder stands clear of its eave, and a roof ladder's walkway climbs to the ridge",
);

// ---- the solids: up a tower on foot, kept out of it otherwise
{
  const solids = new M.RoofSolids(plan.list);
  const hot = stairs.find((a) => a.building === plan.hotel);
  const out = [];
  // the highest walkable top under (x, z) at or below maxY, as the sim's climbGround reads it
  const topAt = (x, z, maxY) => {
    const n = solids.climbShapes(x, z, 0.8, out, 0);
    let y = Number.NEGATIVE_INFINITY;
    for (let i = 0; i < n; i++) {
      if (out[i].ck !== 8) continue;
      const t = M.surfaceAt(out[i], x, z, 0.12);
      if (t <= maxY && t > y) y = t;
    }
    return y;
  };
  // walk the tower's path: lane A up, across each landing, lane B back, … feet following the tops
  const a = hot;
  const W = a.lane,
    D = a.land,
    L = a.run;
  let y = a.foot;
  let worst = 0;
  let blocked = 0;
  const walk = (s0, d0, s1, d1) => {
    const n = Math.ceil(Math.hypot(s1 - s0, d1 - d0) / 0.1);
    for (let i = 1; i <= n; i++) {
      const s = s0 + ((s1 - s0) * i) / n,
        d = d0 + ((d1 - d0) * i) / n;
      const [x, z] = P.toWorld(a, s, d);
      const t = Math.max(topAt(x, z, y + 0.47), world.heightAt(x, z));
      worst = Math.max(worst, Math.abs(t - y) > 0.3 ? Math.abs(t - y) : 0);
      y = Math.max(t, y - 0.3);
      const pos = { x, z };
      if (solids.collide(pos, 0.4, y, 0) && Math.hypot(pos.x - x, pos.z - z) > 0.12) blocked++;
    }
  };
  const dA = a.gap + 1.5 * W,
    dB = a.gap + 0.5 * W;
  walk(-0.6, dA, D + 0.1, dA);
  for (let k = 0; k < a.flights; k++) {
    const d = k % 2 ? dB : dA,
      up = k % 2 === 0;
    walk(up ? D + 0.1 : D + L - 0.1, d, up ? D + L + 0.5 : D - 0.5, d);
    if (k < a.flights - 1) walk(up ? D + L + 0.5 : D - 0.5, d, up ? D + L + 0.5 : D - 0.5, k % 2 ? dA : dB);
    else walk(up ? D + L + 0.5 : D - 0.5, d, up ? D + L + 0.5 : D - 0.5, -0.6);
  }
  ok(
    worst < 0.31 && blocked === 0,
    `up the hotel's ${a.flights} flights from the ground to the roof's edge with no jump or wall in the way (worst step ${worst.toFixed(2)} m, ${blocked} pushes)`,
  );
  ok(Math.abs(y - a.top) < 0.15, `the walk ends on the bridge at the roof's edge (${y.toFixed(2)} vs ${a.top.toFixed(2)})`);
  // a walker beside a flight is held by its rail; an NPC or a car (no feet height) is kept off the whole tower
  const [rx, rz] = P.toWorld(a, D + L / 2, a.gap + 2 * W + 0.3);
  const side = { x: rx, z: rz };
  ok(solids.collide(side, 0.4, a.foot + 0.6 * a.rise, 0), "the outer rail holds a walker on the first flight");
  const [cx, cz] = P.toWorld(a, D + L / 2, a.gap + W);
  const npc = { x: cx, z: cz };
  solids.collide(npc, 0.4, undefined, 0);
  ok(Math.hypot(npc.x - cx, npc.z - cz) > W, "an NPC or a car is pushed out of the tower");
  const cam = { x: cx, z: cz };
  ok(!solids.collide(cam, 0.3, a.foot + 1, 0.15), "the camera's probe passes through the open steelwork");
  const l = ladders[0];
  const [lx, lz] = P.toWorld(l, 0, l.off);
  const n = solids.climbShapes(lx, lz, 1, out, 0);
  ok(
    Array.from({ length: n }, (_, i) => out[i]).some((s) => s.ck === 9 && Math.abs(s.base + s.h - l.step) < 1e-6),
    "a ladder is a climbable shape that reaches the eave",
  );
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

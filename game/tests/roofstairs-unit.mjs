import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;

installBrowserStubs();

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

export * as P from "./src/roofstairs/plan.ts";
export { RoofSolids } from "./src/roofstairs/solids.ts";
export { RoofStairsView, RANGE, RANGE_LOW } from "./src/roofstairs/view.ts";
export { surfaceAt, STAIR_ID, onStairs } from "./src/sim/climbShape.ts";
export { climbStep, climbGround, CA } from "./src/sim/climb.ts";
export { step } from "./src/sim/index.ts";
export { slideBody } from "./src/sim/fall.ts";
export { newState } from "./src/sim/state.ts";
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
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { P } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

{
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
const xc = new M.XcTracks(hf, f, glow, lights, terrain.uniforms, terrain.heightTex, terrain.detailTex);
for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
  l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
const keepClear = new M.KeepClear();
keepClear.doors(town.doors, f.venues);
const props = new M.Props(hf, f, q, town, glow, lights, terrain.uniforms, keepClear);
new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
props.finishOpenYards();
const roads = new M.RoadSurface(hf, f, q, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
for (const t of xc.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, M.XC_LIFT);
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
const plan = P.planRoofAccess(f.buildings, f.venues, town.roofInfo, P.worldProbes(world), town.windows);
const ms = performance.now() - t0;
const again = P.planRoofAccess(f.buildings, f.venues, town.roofInfo, P.worldProbes(world), town.windows);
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
{
  const h = plan.list.find((a) => a.building === plan.hotel);
  const up = h ? (h.kind === "stairs" ? h.top : h.step) - h.foot : 0;
  ok(!!h, `the player's hotel has a way up (${plan.hotel}: ${h ? `a ${h.kind}, ${up.toFixed(1)} m` : "none"})`);
}
ok(
  stairs.every((a) => a.flights <= P.STAIR.maxFlights),
  `no tower has more than ${P.STAIR.maxFlights} flights (most ${Math.max(...stairs.map((a) => a.flights))})`,
);
{
  // a ladder never runs over a drawn window of its wall
  let over = 0,
    wins = 0;
  for (const a of ladders) {
    const w = town.windows.get(a.building);
    if (!w) continue;
    wins += w.length / 6;
    if (P.overWindow(a, 0, a.foot, a.step, w)) over++;
  }
  const blind = P.planRoofAccess(f.buildings, f.venues, town.roofInfo, P.worldProbes(world));
  let would = 0;
  for (const a of blind.list)
    if (a.kind === "ladder" && town.windows.get(a.building) && P.overWindow(a, 0, a.foot, a.step, town.windows.get(a.building))) would++;
  ok(wins > 0 && over === 0, `no ladder over a window (${over} of ${ladders.length}; ${would} would be without the window check)`);
}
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
{
  const cameras = new M.RoofSolids(plan.list);
  const pushed = (f, side, out, y) => {
    const [x, z] = P.toWorld(f, side, out);
    const at = { x, y, z };
    cameras.clearCamera(at);
    return Math.hypot(at.x - x, at.y - y, at.z - z);
  };
  const beside = (l, side) => pushed(l, side, l.off, l.step + 0.5);
  ok(
    ladders.every((l) => beside(l, 0.45) > 0.1 && beside(l, 1) === 0),
    "a camera keeps off the top of a ladder, and only when it is right beside it",
  );
  const rail = (t, out) => pushed(t, P.STAIR.land / 2, t.gap + 2 * t.lane + out, t.foot + P.STAIR.rail);
  ok(
    stairs.every((t) => rail({ ...t, foot: t.foot + 2 * t.rise }, 0.15) > 0.1 || t.flights < 2),
    "and off the rail of a landing",
  );
}
console.log(`     ${roofLadders.length} ladders with a roof ladder, ${plain.length} plain ones where nothing else fits`);
ok(
  roofLadders.every((a) => ["cabin", "house"].includes(byId.get(a.building).kind)),
  "ladders with a roof ladder go on cabins and houses",
);

{
  const near = ladders.filter((a) =>
    town.roofInfo.get(a.building).chimneys.some((c) => {
      const s = (c[0] - a.ox) * a.ux + (c[2] - a.oz) * a.uz,
        d = (c[0] - a.ox) * a.nx + (c[2] - a.oz) * a.nz;
      return a.ridge > 0 && Math.abs(s) < 0.6 && d > -a.ridge - 0.35;
    }),
  );
  ok(near.length === 0, `no roof ladder runs into a chimney ${near.map((a) => a.building).join(" ")}`);
}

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
const wingsOf = (a) => {
  const p = f.buildings.find((b) => b.id === a.building).points;
  const before = ([x, z]) => Math.abs((x - a.ox) * a.nx + (z - a.oz) * a.nz) > 0.5;
  return p.map((c, i) => [c, p[(i + 1) % p.length]]).filter(([c, d]) => before(c) && before(d));
};
const fails = { door: [], road: [], prop: [], other: [], steep: [], wing: [] };
for (const a of plan.list) {
  const pts = footprintPts(a);
  const gs = pts.map(([x, z]) => world.heightAt(x, z));
  if (a.kind === "stairs" && pts.some(([x, z]) => wingsOf(a).some(([c, d]) => seg(x, z, c, d) < 1.4))) fails.wing.push(a.building);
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
ok(fails.wing.length === 0, `no stairs stand under the eaves of a wing of their own house ${fails.wing.join(" ")}`);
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

{
  const solids = new M.RoofSolids(plan.list);
  const roofLadders = ladders.filter((a) => a.ridge > 0);
  const eaveOff = roofLadders.filter((a) => {
    const [x, z] = P.toWorld(a, 0, a.eave);
    const planks = solids.shapes.filter((s) => s.grid && s.base === a.foot && Math.hypot(s.x - x, s.z - z) < 12 && s.c === a.nz && s.s === a.nx);
    const top = Math.max(...planks.map((s) => s.base + s.grid.h[2]));
    return Math.abs(top - a.step - P.OVER_EAVE_SNOW_M) > 1e-3;
  });
  ok(
    roofLadders.length > 50 && eaveOff.length === 0,
    `feet stand on the roof ladders as they are drawn (${roofLadders.length}) ${eaveOff.map((a) => a.building).join(" ")}`,
  );
  const hot = stairs.reduce((m, a) => (a.top - a.foot > m.top - m.foot ? a : m), stairs[0]);
  {
    const [hx, hz] = P.toWorld(hot, P.towerLength(hot) / 2, hot.gap + hot.lane / 2);
    const stops = (y, thrown) => solids.collide({ x: hx, z: hz }, 0.06, y, 0, thrown);
    let walker = 0;
    let ball = 0;
    for (let y = hot.foot; y < hot.top + 3; y += 0.1) {
      if (stops(y, false)) walker++;
      if (stops(y, true)) ball++;
    }
    ok(walker > 0 && ball < walker / 2, `the stairs above and below a thrown thing do not stop it (${ball} of ${walker} heights)`);
  }
  const out = [];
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
    `up the tallest tower's ${a.flights} flights from the ground to the roof's edge with no jump or wall in the way (worst step ${worst.toFixed(2)} m, ${blocked} pushes)`,
  );
  ok(Math.abs(y - a.top) < 0.15, `the walk ends on the bridge at the roof's edge (${y.toFixed(2)} vs ${a.top.toFixed(2)})`);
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

{
  const solids = new M.RoofSolids(plan.list);
  let missed = 0;
  let level = 0;
  for (const f of solids.flights)
    for (const share of [0.02, 0.5, 0.98]) {
      const x = f.x + f.ux * f.run * share;
      const z = f.z + f.uz * f.run * share;
      const y = f.foot + f.rise * share;
      if (solids.flightAt(x, y, z) !== f) missed++;
      if (share === 0.5 && solids.flightAt(x, y + 1, z) === f) level++;
    }
  ok(
    solids.flights.length >= stairs.length && missed === 0 && level === 0,
    `feet find every one of ${solids.flights.length} flights, and only at its own height`,
  );
  const f = solids.flights[0];
  ok(solids.flightAt(f.x - f.uz * (f.half + 0.2), f.foot, f.z + f.ux * (f.half + 0.2)) !== f, "beside a flight is not on it");
}

{
  const solids = new M.RoofSolids(plan.list);
  const st = stairs[0],
    l = ladders[0];
  const [tx, tz] = P.toWorld(st, P.towerLength(st) / 2, st.gap + st.lane);
  const [ex, ez] = P.toWorld(st, -0.8, st.gap + 1.5 * st.lane);
  const [lx, lz] = P.toWorld(l, 0, l.off + 1);
  const [fx, fz] = P.toWorld(st, P.towerLength(st) / 2, st.gap + 2 * st.lane + 3);
  ok(
    solids.near(tx, tz, 0.5) && solids.near(ex, ez, 0.5) && solids.near(lx, lz, 0.5),
    "a tower, its entry and a ladder's foot are taken for things placed later",
  );
  ok(!solids.near(fx, fz, 0.5), "3 m out from a tower is free");
  const view = new M.RoofStairsView(plan.list, meta.size / 2, M.RANGE_LOW);
  const sp = f.spawns.find((q) => q.id === "village") ?? f.spawns[0];
  view.update({ position: { x: sp.x, z: sp.z } });
  const low = view.visibleTriangles;
  const full = new M.RoofStairsView(plan.list, meta.size / 2, M.RANGE);
  full.update({ position: { x: sp.x, z: sp.z } });
  console.log(
    `     drawn near the village centre: ${low} triangles on low graphics (${M.RANGE_LOW} m), ${full.visibleTriangles} on the others (${M.RANGE} m), ${view.stats.triangles} in all, ${view.stats.chunks} chunks`,
  );
  ok(view.stats.triangles > 0 && low > 0, "the stairs are counted");
  ok(low < full.visibleTriangles || full.visibleTriangles === view.stats.triangles, "the low tier draws fewer of them");
}

{
  const { climbStep, climbGround, CA, newState, STAIR_ID, onStairs } = M;
  const box = (id, ck, x, hw, base, h) => ({ id, x, z: 0, c: 1, s: 0, hw, hd: 2, circle: false, base, h, ck, slick: 0, grid: null });
  const mk = (shapes) => ({
    heightAt: () => 0,
    climbShapes(x, z, r, o) {
      let n = 0;
      for (const sh of shapes) if (Math.abs(sh.x - x) < sh.hw + r + 1) o[n++] = { ...sh };
      return n;
    },
    collide: () => false,
  });
  const idle = () => ({ forward: 0, right: 0, run: false, jump: false, camYaw: 0 });
  const stand = (s, w, x) => {
    const p = s.player;
    p.x = x;
    climbGround(s, w, 0, 1 / 60);
  };
  const roof = box(-1, 0, 0, 1, 0, 2.5),
    shed = box(-1, 0, 2, 1, 1.5, 1.0),
    stair = box(STAIR_ID, 8, 4, 1, 0, 2.5);
  const w1 = mk([roof, shed, stair]);
  const s = newState(0, 0, 1);
  const p = s.player;
  Object.assign(p, { mode: "walk", x: 0, y: 2.5, z: 0, grounded: true, perch: null });
  stand(s, w1, 0);
  const onRoof = !!p.perch?.roof;
  stand(s, w1, 2);
  ok(onRoof && p.perch?.roof === true, "from a roof onto a low top beside it you are still up on the roof (as before the stairs)");
  stand(s, w1, 4);
  ok(p.perch?.roof === false && onStairs(p), "onto a roof stair: on the stairs, not on a roof");
  stand(s, w1, 2);
  ok(p.perch?.roof === false && !onStairs(p), "from the stair onto the low top: not on a roof, as the top says");
  stand(s, w1, 0);
  ok(p.perch?.roof === false, "and on to the roof keeps the top's say, as stepping between static tops always has");

  const skiWorld = {
    ...w1,
    features: { venues: [], lifts: [], pistes: [], roads: [], spawns: [], buildings: [] },
    normalAt: (_x, _z, o) => {
      o.x = 0;
      o.y = 1;
      o.z = 0;
      return o;
    },
    pisteAt: () => null,
    isOnRoad: () => false,
    liftPath: () => null,
  };
  for (const style of [undefined, "classic", "skate"]) {
    const skier = newState(0, 0, 1);
    Object.assign(skier.player, { mode: "walk", x: 0, y: 2.5, z: 0, grounded: true, perch: null });
    skier.stats.hasSkis = true;
    skier.stats.xcSkis = style;
    climbGround(skier, skiWorld, 0, 1 / 60);
    M.step(skier, { forward: 0, right: 0, run: false, jump: false, camYaw: 0 }, [{ type: "toggleSkis" }], skiWorld, 1 / 60);
    ok(
      skier.player.mode === "ski" && skier.player.grounded && skier.player.y > 2.49 && skier.player.perch?.air === undefined,
      `equipping ${style ?? "downhill"} skis on a roof keeps the player on the roof`,
    );
  }

  const lad = { id: STAIR_ID, x: 0, z: 0.4, c: 1, s: 0, hw: 0.4, hd: 0.06, circle: false, base: 0, h: 8, ck: 9, slick: 0, grid: null };
  const w2 = mk([lad]);
  const grab = () => {
    const q = newState(0, 0, 1);
    Object.assign(q.player, { mode: "walk", x: 0, y: 0, z: 1.3, yaw: 0, grounded: true, perch: null, jumpGo: 0 });
    climbStep(q, { ...idle(), forward: 1, jump: true }, w2, 1 / 60);
    q.player.jumpGo = undefined;
    return q;
  };
  const run = (q, sec, inp) => {
    for (let t = 0; t < sec && q.player.clm; t += 1 / 60) climbStep(q, inp(t), w2, 1 / 60);
  };
  const a = grab();
  ok(a.player.clm?.k === CA.ladder, "Space at a ladder's foot takes hold of it");
  run(a, 0.1, () => ({ ...idle(), jump: true }));
  ok(a.player.clm?.k === CA.ladder, "the press that grabbed it does not let go");
  run(a, 2, () => idle());
  const high = a.player.y;
  run(a, 0.05, () => ({ ...idle(), forward: -1 }));
  run(a, 20, () => idle());
  ok(high > 1 && !a.player.clm && a.player.grounded && Math.abs(a.player.y) < 0.01, `S on the way up climbs back down from ${high.toFixed(1)} m to the foot`);
  const b = grab();
  run(b, 0.6, () => idle());
  const y0 = b.player.y;
  run(b, 0.05, (t) => ({ ...idle(), jump: t < 0.02 }));
  ok(y0 < 1.6 && !b.player.clm && !b.player.grounded, `Space low on the ladder (${y0.toFixed(1)} m) lets go of it`);
  const c = grab();
  run(c, 3, () => idle());
  const yc = c.player.y;
  run(c, 0.05, (t) => ({ ...idle(), jump: t < 0.02 }));
  ok(yc > 1.6 && c.player.clm?.k === CA.ladder, `but not high up it (${yc.toFixed(1)} m): no letting go into a fall`);
}

{
  const { slideBody, newState, STAIR_ID } = M;
  const flight = {
    id: STAIR_ID,
    x: 0,
    z: 0,
    c: 1,
    s: 0,
    hw: 1,
    hd: 0.6,
    circle: false,
    base: 0,
    h: 2.5,
    ck: 8,
    slick: 0,
    grid: { nx: 2, nz: 2, gx: 1, gz: 0.6, h: new Float32Array([2.5, 1, 2.5, 1]) },
  };
  const same = { ...flight, id: -1, ck: 0 };
  const world = (sh) => ({
    heightAt: () => 0,
    normalAt: (_x, _z, o) => Object.assign(o, { x: 0, y: 1, z: 0 }),
    pisteAt: () => null,
    isOnRoad: () => false,
    collide: () => false,
    climbShapes(_x, _z, _r, o) {
      o[0] = { ...sh };
      return 1;
    },
  });
  const down = (sh, perchId) => {
    const s = newState(0, 0, 1);
    Object.assign(s.player, { mode: "walk", x: 0, z: 0, y: 1.75, vx: 1.5, vz: 0, grounded: true });
    s.player.perch = { id: perchId, x: 0, z: 0, yaw: 0, vx: 0, vz: 0, car: false, roof: false, cop: false, slick: 0 };
    const w = world(sh);
    const ys = [];
    for (let i = 0; i < 30; i++) {
      slideBody(s, w, 1 / 60, 0.6, false);
      ys.push(s.player.y);
    }
    return { p: s.player, ys };
  };
  const a = down(flight, STAIR_ID);
  const top = (x) => 1.75 - 0.75 * x;
  ok(
    a.ys.every((y) => y > 0.9) && Math.abs(a.p.y - top(a.p.x)) < 0.05 && a.p.x > 0.1,
    `knocked down on a flight: slides down it on the treads (${a.ys[0].toFixed(2)} → ${a.p.y.toFixed(2)} m at x ${a.p.x.toFixed(2)}), not to the ground`,
  );
  const b = down(same, -1);
  ok(
    b.ys.every((y) => y > 0.9) && Math.abs(b.p.y - top(b.p.x)) < 0.05,
    `on any other fixed top a knockdown stays on it (${b.p.y.toFixed(2)} m), not dropped through to the ground`,
  );
  const c = down({ ...same, id: 7, ck: 1 }, 7);
  ok(c.p.y === 0, "on a vehicle a knockdown lands on the ground under it, as before");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

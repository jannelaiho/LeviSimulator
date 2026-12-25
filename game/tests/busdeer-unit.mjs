import { bodiesNear } from "./helpers/bodiesNear.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { installBeasts } from "./helpers/beasts.mjs";
import fs from "node:fs";

installBrowserStubs();
const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { BusLine } from "./src/bus/line.ts";
export { timetable, pathAt } from "./src/bus/route.ts";
export { Reindeer } from "./src/npc/reindeer.ts";
export { BEASTS } from "./src/npc/beast/list.ts";
export { installBeast } from "./src/npc/beast/data.ts";
`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

installBeasts(M);
const { BusLine, timetable, pathAt, Reindeer } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 20;
const features = JSON.parse(fs.readFileSync(root + "public/world/features.json", "utf8"));
const world = { features, heightAt: () => 0, isOnRoad: () => true, collide: () => false, pisteAt: () => null };
const state = { player: { x: 1e6, y: 0, z: 1e6, mode: "walk" }, interior: null, stats: {} };
let T = 1_000_000;
const said = [];
const rig = (shoo) => {
  const herd = new Reindeer(world, 7);
  const c = { dt: DT, px: 1e6, pz: 1e6, bodies: [], obstacles: [] };
  const npcs = {
    traffic: { props: [], solids: [], herd: [], gates: [], fixed: [], carFoot: () => null, kindFootprint: () => [1.28, 6.5, 6.1] },
    bodies: c.bodies,
    bodiesNear: bodiesNear(c.bodies),
    bubbles: { say: (t) => said.push(t) },
    rideDeer: shoo ? herd : { anyNear: () => false, makeWay: () => false },
  };
  const bus = new BusLine({ world, npcs, net: null, getState: () => state, toast() {}, tour: null });
  bus.clock = () => T;
  bus.update(DT, state);
  const deer = herd.deer[0];
  const step = () => {
    c.bodies.length = 0;
    herd.stepDeer(c, deer);
    bus.update(DT, state);
  };
  return { herd, bus, deer, step };
};

const o = [0, 0, 0, 0];
const run = (shoo, blocker, lat) => {
  const { bus, deer, step } = rig(shoo);
  const L = bus.route;
  const c = bus.coaches[0];
  let worst = 0,
    late = 0,
    touched = 0,
    tries = 0;
  for (let n = 0; n < 60; n++) {
    T += 37;
    c.init = false;
    deer.active = false;
    step();
    pathAt(L.pts, L.cum, (c.s + 90) % L.total, o);
    const x = o[0] - o[3] * lat,
      z = o[1] + o[2] * lat;
    Object.assign(deer, { active: true, x, z, y: 0, yaw: 0, t: 1e9, walking: false, blocker, bx: x, bz: z, blockT: 1e9, asideT: 0, asideWait: 0 });
    tries++;
    let off = 0,
      hit = false;
    for (let t = 0; t < 45; t += DT) {
      T += DT;
      step();
      const d = Math.abs(timetable(L, T).s - (((c.s % L.total) + L.total) % L.total));
      off = Math.max(off, Math.min(d, L.total - d));
      const dx = deer.x - c.x,
        dz = deer.z - c.z;
      const along = -dx * Math.sin(c.yaw) - dz * Math.cos(c.yaw);
      if (Math.abs(dx * Math.cos(c.yaw) - dz * Math.sin(c.yaw)) < 1.28 && along < 6.5 && along > -6.1) hit = true;
    }
    worst = Math.max(worst, off);
    if (off > 20) late++;
    if (hit) touched++;
  }
  return { worst, late, touched, tries };
};

const before = run(false, true, 0);
ok(before.late > 40, `a reindeer that stands its ground makes the bus late (${before.late} of ${before.tries} times)`);
for (const [name, blocker, lat] of [
  ["one standing in the lane", true, 0],
  ["one at the kerb side of the lane", true, 1.2],
  ["one near the middle of the road", true, -1.2],
  ["one grazing on the road", false, 0.3],
]) {
  said.length = 0;
  const r = run(true, blocker, lat);
  ok(
    r.late === 0 && r.touched <= 1,
    `the bus stays on its timetable past ${name} (${r.late} late of ${r.tries}, worst ${r.worst.toFixed(1)} m, touched ${r.touched})`,
  );
  ok(said.includes("*honk*") && said.length <= r.tries * 4, `after sounding its horn, not all the time (${said.length} times)`);
}

{
  const { herd, deer } = rig(true);
  const c = { dt: DT, px: 1e6, pz: 1e6, bodies: [], obstacles: [] };
  Object.assign(deer, { active: true, x: 1, z: -20, t: 1e9, blocker: true, bx: 1, bz: -20, blockT: 1e9 });
  let out = 0;
  for (let t = 0; t < 10; t += DT) {
    herd.makeWay(0, 0, 0, -1, 40, 3.3);
    herd.stepDeer(c, deer);
    if (t > 3 && Math.abs(deer.x) < 3.3) out++;
  }
  ok(out === 0, "a reindeer that blocks the road waits beside it as long as the bus comes");
  for (let t = 0; t < 20; t += DT) herd.stepDeer(c, deer);
  ok(Math.hypot(deer.x - 1, deer.z + 20) < 1.5, "and goes back when it has passed");
  herd.makeWay(0, 0, 0, -1, 40, 3.3);
  herd.take(deer);
  herd.release(deer, 1, -20, 0, 0, 5);
  ok(!(deer.asideWait > 0), "one that was ridden meanwhile bolts at once");
}

{
  const { herd, deer } = rig(true);
  Object.assign(deer, { active: true, x: 1, z: -20 });
  ok(!herd.makeWay(0, 0, 0, -1, 10, 3) && !herd.makeWay(0, 0, 0, -1, 40, 0.5), "a reindeer off the strip pays no attention");
  ok(herd.makeWay(0, 0, 0, -1, 40, 3) && !herd.makeWay(0, 0, 0, -1, 40, 3), "one on it notices once");
  ok(deer.asideX > 0.99, "and leaves by the nearer side");
  deer.asideT = 0;
  deer.dead = true;
  ok(!herd.makeWay(0, 0, 0, -1, 40, 3), "a dead one does not get up");
}

{
  const { herd, deer } = rig(true);
  world.collide = (p, r) => {
    if (p.x <= 2 - r) return false;
    p.x = 2 - r;
    return true;
  };
  Object.assign(deer, { active: true, x: 1, z: -20, t: 1e9 });
  let left = 0;
  const c = { dt: DT, px: 1e6, pz: 1e6, bodies: [], obstacles: [] };
  for (let t = 0; t < 8; t += DT) {
    herd.makeWay(0, 0, 0, -1, 40, 3.3);
    herd.stepDeer(c, deer);
    if (Math.abs(deer.x) > 3.3) left++;
  }
  ok(left > 0, "one with a wall on the nearer side leaves by the other");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

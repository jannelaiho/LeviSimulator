// Node unit checks for the shared road traffic fleet (src/npc/trafficFleet.ts): two clients that step the fleet
// differently (every frame from long ago, or once now) have every car at the same place, a car held up locally
// lands back on its timetable, and the busy-hour fleet near the village fits the drawn-car pool.
import { readFileSync } from "node:fs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { Fleet, TRIP } from "./src/npc/trafficFleet.ts"; export { RoadNet } from "./src/npc/roads.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});

let fails = 0;
const check = (ok, what) => {
  if (!ok) {
    fails++;
    console.log(`FAIL ${what}`);
  }
};

const roads = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url))).roads;
const make = () => new m.Fleet(new m.RoadNet(roads, ["main", "street"]), new m.RoadNet(roads, ["track"]), 0x7eaf1c);
const env = { level: () => 0.8, speed: () => 1 };
const none = () => {};

const T0 = 1_765_000_000;
const span = 2.5 * m.TRIP;
const a = make();
for (let t = T0; t <= T0 + span; t += 1 / 30) a.tick(t, env, none);
const b = make();
b.tick(T0 + span, env, none);
// a's last tick landed a hair before T0 + span; bring both to the same moment
a.tick(T0 + span, env, none);

check(a.slots.length > 200 && a.slots.length < 500, `fleet size ${a.slots.length}`);
let on = 0,
  worst = 0;
for (let k = 0; k < a.slots.length; k++) {
  const p = a.slots[k],
    q = b.slots[k];
  check(p.trip === q.trip && p.on === q.on && p.type === q.type && p.look === q.look, `slot ${k} trip`);
  if (!p.on) continue;
  on++;
  worst = Math.max(worst, Math.hypot(p.x - q.x, p.z - q.z));
}
check(on > 100, `cars running ${on}`);
check(worst < 0.05, `stepped every frame vs once: worst gap ${worst.toFixed(3)} m`);

// a car held up locally (stopped 20 s, then driving at its own pace) and let go lands on its timetable
const c = make();
const t1 = T0 + 30;
c.tick(t1, env, none);
const k = c.slots.findIndex((s) => s.on && s.t0 < t1 - 5 && s.t0 + m.TRIP > t1 + 90);
check(k >= 0, "a slot with a long trip left");
const sl = c.slots[k];
sl.held = true;
for (let t = t1; t < t1 + 60; t += 0.05) {
  c.tick(t, env, none);
  // as Vehicles drives a drawn slot: stopped, then up to 50 % over the timetable speed until it is back on time
  if (t > t1 + 15) c.move(sl, Math.max(0, Math.min(sl.vs * 1.5, sl.vs + (c.due(sl, t) - sl.s) * 0.8)) * 0.05);
}
const behind = c.due(sl, t1 + 60) - sl.s;
check(Math.abs(behind) < 3, `a car held up 15 s has made up its timetable 45 s later (${behind.toFixed(1)} m behind)`);
sl.held = false;
const d = make();
c.tick(t1 + 60, env, none);
d.tick(t1 + 60, env, none);
check(
  Math.hypot(sl.x - d.slots[k].x, sl.z - d.slots[k].z) < 1,
  `held car back on its timetable: ${Math.hypot(sl.x - d.slots[k].x, sl.z - d.slots[k].z).toFixed(3)} m`,
);

// the busiest hour, around the village centre: about as many cars as the unshared traffic drew, within its pool
const full = make();
full.tick(T0 + 1000, { level: () => 1, speed: () => 1 }, none);
const near = full.slots.filter((s) => s.on && Math.hypot(s.x + 1450, s.z + 2200) < 500).length;
check(near >= 12 && near <= 36, `cars within 500 m of the village centre: ${near}`);

if (fails) process.exit(1);
console.log(`traffic-fleet: all passed (${a.slots.length} slots, ${on} running, ${near} near the village)`);

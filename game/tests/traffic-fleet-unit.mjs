import { readFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";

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

const c = make();
const t1 = T0 + 30;
c.tick(t1, env, none);
const k = c.slots.findIndex((s) => s.on && s.t0 < t1 - 5 && s.t0 + m.TRIP > t1 + 90);
check(k >= 0, "a slot with a long trip left");
const sl = c.slots[k];
sl.held = true;
for (let t = t1; t < t1 + 60; t += 0.05) {
  c.tick(t, env, none);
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

{
  const all = make(),
    waits = make();
  const near = { x: -1450, z: -2200, reach: 500 };
  let seen = 0,
    off = 0,
    slept = 0;
  const same = (t, compared) => {
    all.tick(t, env, none);
    waits.tick(t, env, none, near);
    if (!compared) return;
    all.slots.forEach((p, k) => {
      const q = waits.slots[k];
      if (!p.on || p.held) return;
      if (Math.hypot(p.x - near.x, p.z - near.z) > near.reach) {
        if (p.s !== q.s) slept++;
        return;
      }
      seen++;
      off = Math.max(off, Math.hypot(p.x - q.x, p.z - q.z), Math.abs(p.s - q.s));
    });
  };
  for (let i = 0; i < 9000; i++) {
    near.x += Math.sin(i / 700) * 0.5;
    if (i === 3000) near.x += 1500;
    if (i === 5000) near.x -= 1500;
    if (i === 4000) for (const f of [all, waits]) for (const p of f.slots) p.held = p.k % 3 === 0;
    if (i === 6000) for (const f of [all, waits]) for (const p of f.slots) p.held = false;
    if (i === 8000) for (const f of [all, waits]) f.restart();
    // after the clock steps back, a car that did not wait stands still until its time has come again
    const steppedBack = i % 1000 >= 500 && i % 1000 < 805;
    same(T0 + i / 30 - 10 * Math.floor((i + 500) / 1000) + (i > 7000 ? 45 : 0) - (i >= 8000 ? 20 : 0), !steppedBack);
  }
  check(seen > 10000 && slept > 100000, `cars near the player ${seen}, cars left waiting ${slept}`);
  check(off < 1e-6, `every car within reach of the player is where it would be without the waiting: ${off} m`);
}

const full = make();
full.tick(T0 + 1000, { level: () => 1, speed: () => 1 }, none);
const near = full.slots.filter((s) => s.on && Math.hypot(s.x + 1450, s.z + 2200) < 500).length;
check(near >= 12 && near <= 36, `cars within 500 m of the village centre: ${near}`);

{
  const straight = new m.RoadNet(
    [
      {
        kind: "main",
        width: 8,
        points: [
          [0, 0],
          [1000, 0],
        ],
      },
    ],
    ["main"],
  );
  const end = straight.nearest(20, 10, 40);
  check(end?.t === 20, `the end of a 1 km straight is found from 10 m away (${end?.t})`);
  check(straight.nearest(20, 60, 40) === null, "a road past the radius is not");
  const net = new m.RoadNet(roads, ["main", "street"]);
  let missed = 0,
    points = 0;
  for (const r of net.roads)
    for (let i = 0; i < r.n - 1; i++) {
      const [x, z] = [r.pts[i * 2] * 0.98 + r.pts[i * 2 + 2] * 0.02, r.pts[i * 2 + 1] * 0.98 + r.pts[i * 2 + 3] * 0.02];
      points++;
      if (!net.nearest(x, z, 5)) missed++;
    }
  check(missed === 0, `every road is found from its own start (${missed} of ${points} missed)`);
}

if (fails) process.exit(1);
console.log(`traffic-fleet: all passed (${a.slots.length} slots, ${on} running, ${near} near the village)`);

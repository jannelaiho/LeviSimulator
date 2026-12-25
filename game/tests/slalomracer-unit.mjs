import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { readVillage } from "./helpers/village.mjs";

installBrowserStubs();
installStorageStub();
const out = await build({
  stdin: {
    contents: `
      import "./src/render/flagSim.ts";
      export { slalomField } from "./src/events/schedule.ts";
      export { SLALOM_EVERY, SLALOM_OUT, slalomLine, SlalomRacer } from "./src/events/slalomRacer.ts";
      export { settleWatchers } from "./src/events/watchers.ts";
      export { touchesSolid } from "./src/world/standingRoom.ts";
      export { turnAt } from "./src/events/turns.ts";
    `,
    resolveDir: new URL("..", import.meta.url).pathname,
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

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { places, world } = await readVillage();
const { slalom } = places;
const solid = (x, z, r) => M.touchesSolid(world, x, z, r);
const racer = new M.SlalomRacer(M.slalomLine(slalom), slalom.office);
const STEP = 1 / 60;
const CONTEST_S = 240;
const [fx, fz] = slalom.finish;

const days = Array.from({ length: 40 }, (_, i) => M.slalomField({ kind: "slalom", start: i * 1440 + 780, end: i * 1440 + 900 }, slalom.path.total));
const runs = [days.flat().sort((a, b) => a.t - b.t)[0], days.flat().sort((a, b) => b.t - a.t)[0]].map(({ t }) => t);
/** Game minutes that the shared clock moves on in a real second. */
const CLOCK_RATE = 0.5;
const START = 780;
/** Seconds since racer `k` started, once the contest is `t` seconds past that start. */
const age = (t, k) => {
  const turn = M.turnAt(START + (k * M.SLALOM_EVERY + t) * CLOCK_RATE, START, M.SLALOM_EVERY, {});
  return turn.t + (turn.n - k) * M.SLALOM_EVERY;
};
const ride = (time, k = 0) => {
  const all = [];
  for (let t = 0; ; t += STEP) {
    const p = {};
    if (!racer.at(k, age(t + 1e-7, k), time, p)) return all;
    all.push({ t, ...p });
  }
};
const turn = (a, b) => Math.abs(Math.atan2(Math.sin(b.yaw - a.yaw), Math.cos(b.yaw - a.yaw)));

for (const time of runs) {
  const all = ride(time);
  const pairs = all.slice(1).map((b, i) => [all[i], b]);
  const over = all.find((p) => Math.hypot(p.x - fx, p.z - fz) < 0.2);
  ok(over && Math.abs(over.t - time) < 0.1, `a racer with ${time.toFixed(2)} s in the results crosses the finish after ${over?.t.toFixed(2)} s`);
  const off = (a, b, speed) => Math.abs(Math.hypot(b.x - a.x, b.z - a.z) / STEP - speed) > 0.6;
  const wrong = pairs.filter(([a, b]) => off(a, b, a.speed) && off(a, b, b.speed));
  ok(wrong.length === 0, `moves as fast as they look to (${wrong.length} wrong frames, first at ${wrong[0]?.[1].t.toFixed(2)})`);
  const swing = Math.max(...pairs.map(([a, b]) => turn(a, b)));
  ok(swing < 0.06, `never turns at once (${((swing * 180) / Math.PI).toFixed(1)} degrees in a frame at most)`);
  const hit = all.filter((p) => p.act === "ski" && world.collide({ x: p.x, y: world.heightAt(p.x, p.z), z: p.z }, 0.3));
  ok(hit.length === 0, "and runs into nothing");
  const poles = slalom.gates.map((g) => Math.min(...all.map((p) => Math.hypot(p.x - g.x, p.z - g.z))));
  ok(
    Math.min(...poles) > 0.8 && Math.max(...poles) < 5.5,
    `past every gate (${Math.min(...poles).toFixed(2)} to ${Math.max(...poles).toFixed(2)} m from its pole)`,
  );
}

const COURSE_HALF_M = 7;
const { kicker, derby } = places;
for (const [what, path, from, to] of [
  ["slalom", slalom.path, 0, slalom.path.total],
  ["Big Air", kicker.path, kicker.s - 50, kicker.s + 80],
  ["reindeer derby", derby.loop, 0, derby.loop.total],
]) {
  const inWay = new Set();
  for (let s = from; s <= to; s += 0.5) {
    const [x, z, dx, dz] = path.at(s);
    for (let side = -COURSE_HALF_M; side <= COURSE_HALF_M; side += 0.5)
      if (solid(x - dz * side, z + dx * side, 0.1)) inWay.add(`${Math.round(x - dz * side)}, ${Math.round(z + dx * side)}`);
  }
  ok(inWay.size === 0, `nothing solid stands on the course of the ${what} (${[...inWay].join("; ") || "clear"})`);
}

const crossed = [];
for (let day = 0; day < 40; day++) {
  const fans = Array.from({ length: 12 }, (_, i) => ({ seed: (day * 12 + i) * 1.37 }));
  const offCourse = (x, z, r) => racer.inWay(x, z) || solid(x, z, r);
  for (const market of [undefined, []]) M.settleWatchers(fans, 12, 12, fx, fz, 12, 30, market, offCourse);
  crossed.push(...fans.map(({ watching }) => watching.place));
}
const ways = [0, 1, 2].flatMap((k) => ride(runs[0], k).filter((_, i) => i % 6 === 0));
let nearest = Infinity;
for (const f of crossed) for (const p of ways) nearest = Math.min(nearest, Math.hypot(p.x - f.x, p.z - f.z));
ok(nearest > 1, `no spectator stands in their way (${nearest.toFixed(2)} m)`);

let close = Infinity;
let late = 0;
let long = 0;
for (const field of days) {
  const rides = [0, 1, 2, 3, 4, 5].map((k) => ride(field[k].t, k));
  if (5 * M.SLALOM_EVERY + field[5].t > CONTEST_S) late++;
  if (rides.some((all) => all.length * STEP > M.SLALOM_EVERY * M.SLALOM_OUT)) long++;
  for (let k = 1; k < 6; k++)
    for (const back of [1, 2]) {
      const before = rides[k - back];
      const lag = Math.round((back * M.SLALOM_EVERY) / STEP);
      for (let i = 0; before && i < rides[k].length && before[i + lag]; i += 6)
        close = Math.min(close, Math.hypot(rides[k][i].x - before[i + lag].x, rides[k][i].z - before[i + lag].z));
    }
}
ok(close > 1, `racers keep apart, on the slope and beside the finish (${close.toFixed(2)} m)`);
ok(late === 0, `all six finish before the contest ends (${late} days without)`);
ok(long === 0, "and are at the office before they are left out of the picture");

process.exit(bad ? 1 : 0);

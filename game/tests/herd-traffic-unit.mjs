import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "esbuild";

installBrowserStubs();
const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { Vehicles } from "./src/npc/vehicles.ts";
export { HerdWalk, herdAt } from "./src/events/herd.ts";
export { HERD_SIZE } from "./src/events/schedule.ts";
export { Path } from "./src/events/path.ts";
`,
    resolveDir: ROOT,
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

const TIME_SCALE = 0.5;
const DT = 1 / 30;
const road = { id: "r1", kind: "main", width: 7.5, points: Array.from({ length: 41 }, (_, i) => [0, -i * 20]) };
const world = { features: { roads: [road], lifts: [], pistes: [], venues: [], buildings: [] }, heightAt: () => 0, isOnRoad: () => true };
const places = { bus: { path: new M.Path(road.points), stop: 300, wid: [] } };
const h = { id: "h", kind: "herd", start: 720, end: 765 };

const scene = () => {
  const traffic = new M.Vehicles(world, 1);
  const walk = new M.HerdWalk();
  const deer = Array.from({ length: M.HERD_SIZE }, () => [0, 0, 0, 0]);
  const c = { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [] };
  const car = (z, dir) => {
    const v = traffic.list.find((q) => !q.active);
    const back = dir < 0;
    const i = back ? Math.ceil(-z / 20) : Math.floor(-z / 20);
    Object.assign(v, { active: true, type: 0, style: 0, wreck: null, slot: -1, v: 11, vmax: 11, x: 0, z, yaw: back ? Math.PI : 0, honkT: 0, stopT: 0 });
    v.x = back ? -1.875 : 1.875;
    v.cur = { r: 0, i, dir, t: Math.abs(-z - i * 20) };
    return v;
  };
  let now = h.start;
  let fresh = true;
  const step = (herd = true) => {
    traffic.herd.length = 0;
    if (herd)
      for (let i = 0; i < deer.length; i++) {
        walk.place(places, h, now, i, deer[i], DT, fresh, traffic);
        walk.block(i, traffic.herd);
      }
    fresh = false;
    for (const v of traffic.list) if (v.active) traffic.drive(v, c, 1e6, v.vmax);
    now += DT * TIME_SCALE;
  };
  const inside = (v, room = 0.25) => {
    const [hw, nose, tail] = traffic.footprint(v);
    const f = v.yaw === 0 ? -1 : 1;
    return deer.some((d) => {
      const along = (d[1] - v.z) * f;
      return Math.abs(d[0] - v.x) < hw + room && along < nose + room && along > -tail - room;
    });
  };
  return { traffic, deer, car, step, inside, now: () => now };
};

{
  const S = scene();
  const a = S.car(-200, 1),
    b = S.car(-185, 1);
  let hit = 0;
  while (S.now() < h.end) {
    S.step();
    if (S.inside(a) || S.inside(b)) hit++;
  }
  const tail = S.deer.at(-1)[1];
  ok(hit === 0, `no car drives into the herd from behind (${hit} frames)`);
  ok(a.v > 0.7 && a.v < 1.4, `the first car follows at the herd's pace (${a.v.toFixed(2)} m/s)`);
  ok(a.z > tail && b.z > a.z + 4, "the second car queues behind the first");
  for (let t = 0; t < 8; t += DT) S.step(false);
  ok(a.v > 9 && b.v > 7, `both drive on once the herd is gone (${a.v.toFixed(1)}, ${b.v.toFixed(1)} m/s)`);
}

{
  const S = scene();
  const v = S.car(-420, -1);
  let hit = 0,
    slowest = 99;
  for (let t = 0; t < 40; t += DT) {
    S.step();
    if (S.inside(v)) hit++;
    slowest = Math.min(slowest, v.v);
  }
  ok(hit === 0 && slowest > 8, `an oncoming car passes in its own lane (slowest ${slowest.toFixed(1)} m/s)`);
}

{
  const S = scene();
  const coach = { active: true, type: 2, x: 1.475, y: 0, z: -300, yaw: 0, v: 0, box: [1.28, 6.5, 6.1], fixed: true, honkT: 0 };
  S.traffic.props.push(coach);
  let hit = 0,
    fastest = 0,
    last = null;
  while (S.now() < h.end) {
    S.step();
    for (const [i, d] of S.deer.entries()) {
      if (Math.abs(d[0] - coach.x) < 1.28 + 0.25 && d[1] - coach.z < 6.35 && d[1] - coach.z > -6.75) hit++;
      if (last) fastest = Math.max(fastest, Math.abs(d[0] - last[i]) / DT);
    }
    last = S.deer.map((d) => d[0]);
  }
  ok(hit === 0, `the herd walks around a coach standing at the stop (${hit} hits)`);
  ok(fastest < 3, `without jumping sideways (${fastest.toFixed(1)} m/s)`);
  ok(S.deer[0][0] > -0.2, "and is back in its lane afterwards");
}

{
  const S = scene();
  S.traffic.props.push({ active: true, type: 2, x: 1.475, y: 0, z: -300, yaw: 0, v: 0, box: [1.28, 6.5, 6.1], fixed: true, honkT: 0 });
  while (S.deer[0][1] > -298) S.step();
  const v = S.car(-345, -1);
  let hit = 0,
    slowest = 99;
  while (v.z < -200) {
    S.step();
    if (S.inside(v, 0.1)) hit++;
    slowest = Math.min(slowest, v.v);
  }
  ok(slowest < 3, `an oncoming car waits while the herd is over the middle (slowest ${slowest.toFixed(1)} m/s)`);
  ok(hit === 0, `and is not walked through (${hit} frames)`);
  ok(S.now() < h.end, "and gets past before the herd is gone");
}

{
  const S = scene();
  S.traffic.fixed.push(1.875, -260);
  const v = S.car(-200, 1);
  for (let t = 0; t < 20; t += DT) S.step(false);
  ok(v.v < 0.1 && v.z > -260, "a fallen tree still stops the car");
}

process.exit(bad ? 1 : 0);

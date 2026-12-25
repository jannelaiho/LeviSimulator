// Cars whose ways cross let each other by: none drives through another, and all get across.
import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Vehicles } from "./src/npc/vehicles.ts";
export { Crossings, WAY_STEPS, WAY_STEP_M } from "./src/npc/crossings.ts";
export { obbContact, bodyFills } from "./src/sim/carPhysics.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 20;
const line = (from, to, n = 21) => Array.from({ length: n }, (_, i) => [0, 1].map((k) => from[k] + ((to[k] - from[k]) * i) / (n - 1)));
const main = (id, points, width = 7.5) => ({ id, kind: "main", width, points });
const worldOf = (roads) => ({ features: { roads, buildings: [] }, heightAt: () => 0, isOnRoad: () => true, collide: () => false });
const start = (roads) => {
  const traffic = new M.Vehicles(worldOf(roads), 1);
  const c = { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [] };
  const cars = [];
  // `r` is the road, `i` the point it has passed and `t` the metres since
  const add = (r, i, t, dir = 1, v = 9) => {
    const car = Object.assign(traffic.list[cars.length], { active: true, type: 0, style: 0, slot: -1, v, vmax: 9, cur: { r, i, dir, t } });
    const at = [0, 0, 0, 0];
    traffic.net.sample(car.cur, at);
    const lane = traffic.lane(car);
    Object.assign(car, { x: at[0] - at[3] * lane, z: at[1] + at[2] * lane, yaw: Math.atan2(-at[2], -at[3]) });
    cars.push(car);
    return car;
  };
  const inside = (a, b, fb = traffic.footprint(b)) => {
    const fills = (o, f) => M.bodyFills({ x: 0, z: 0, yaw: o.yaw, vx: 0, vz: 0, w: 0, m: 1, len: 1, wid: 1 }, o.x, o.z, f);
    return M.obbContact(fills(a, traffic.footprint(a)), fills(b, fb))?.depth ?? 0;
  };
  const run = (secs, each) => {
    let deepest = 0;
    for (let t = 0; t < secs; t += DT) {
      traffic.lookAcross(DT);
      for (const v of cars) traffic.drive(v, c, 1e6, v.vmax);
      each?.(t);
      for (const [i, a] of cars.entries()) for (const b of [...cars.slice(i + 1), ...traffic.props]) deepest = Math.max(deepest, inside(a, b));
    }
    return deepest;
  };
  return { traffic, cars, add, run };
};
// two roads that cross without a junction, so that every car goes straight on
const cross = [main("a", line([0, 200], [0, -200], 20)), main("b", line([-200, 0.7], [200, 0.7], 20))];
const SEG = 400 / 19;
const before = (m) => [Math.floor((200 - m) / SEG), (200 - m) % SEG];

for (const [ma, mb] of [
  [60, 54],
  [60, 57],
  [70, 60],
]) {
  const { cars, add, run } = start(cross);
  add(0, ...before(ma));
  add(1, ...before(mb));
  const deepest = run(20);
  ok(deepest === 0, `cars ${ma} and ${mb} m before a crossing do not touch (${deepest.toFixed(2)} m)`);
  ok(cars[0].z < -30 && cars[1].x > 30, "and both get across");
}

{
  const { cars, add, run, traffic } = start(cross);
  add(1, ...before(60));
  const bus = { active: true, type: 2, x: 1.875, y: 0, z: 75, yaw: 0, v: 10, box: [1.28, 6.5, 6.1], honkT: 0 };
  bus.wayAt = (m, out) => Object.assign(out, { x: bus.x, z: bus.z - m, yaw: 0 });
  traffic.props.push(bus);
  const deepest = run(20, () => (bus.z -= bus.v * DT));
  ok(deepest === 0, `a car lets the village bus by (${deepest.toFixed(2)} m)`);
  ok(cars[0].x > 30, "and drives on behind it");
}

{
  const { cars, add, run } = start(cross);
  for (let k = 0; k < 12; k++) add(0, ...before(20 + k * 14));
  const waiting = add(1, ...before(12), 1, 0);
  let behind = 0;
  run(40, () => {
    if (waiting.x < 8) behind = cars.filter((v) => v !== waiting && v.z > 5).length;
  });
  ok(behind > 1, `a car gets across a stream of others (${behind} of them wait for it)`);
  ok(
    cars.slice(0, 12).every((v) => v.z < 0),
    "which all drive on too",
  );
}

{
  // four cars round a square, each across the way of the one before it
  const { cars, add, run } = start([
    main("n", line([-200, -6], [200, -6], 20)),
    main("e", line([6, -200], [6, 200], 20)),
    main("s", line([200, 6], [-200, 6], 20)),
    main("w", line([-6, 200], [-6, -200], 20)),
  ]);
  for (let r = 0; r < 4; r++) add(r, ...before(3), 1, 0);
  run(40);
  ok(
    cars.every((v) => Math.hypot(v.x, v.z) > 40),
    `four cars that block each other in a ring get going (${cars.map((v) => Math.hypot(v.x, v.z).toFixed(0)).join(", ")} m away)`,
  );
}

for (const gap of [6, 4.6]) {
  const { add, run } = start([main("a", line([0, 200], [0, -200], 20), 9), main("b", line([gap, 200], [gap, -200], 20), 9)]);
  add(0, ...before(60));
  add(0, ...before(60), 1).cur = { r: 0, i: 19 - before(60)[0], dir: -1, t: before(60)[1] };
  add(1, ...before(60));
  add(1, ...before(60), 1).cur = { r: 1, i: 19 - before(60)[0], dir: -1, t: before(60)[1] };
  const deepest = run(20);
  ok(deepest === 0, `cars on two roads ${gap} m apart meet without touching (${deepest.toFixed(2)} m)`);
}

{
  // two short cars on a cross: one drives north from `south` metres, one east from `west` metres
  const FOOT = [0.9, 2.2, 2.2];
  const meet = () => {
    const crossings = new M.Crossings(2);
    const way = (k, metres, { v = 0, stood = 0, room = 40 }) => {
      crossings.enter(k, FOOT, v, stood, room, false);
      for (let i = 0; i < M.WAY_STEPS; i++) {
        const at = i * M.WAY_STEP_M - metres;
        crossings.mark(k, i, k ? at : 0, k ? 0 : -at, k ? -Math.PI / 2 : 0, FOOT);
      }
    };
    return (south, west) => {
      way(0, ...south);
      way(1, ...west);
      crossings.settle();
      return crossings.free[1] < Infinity ? "south" : crossings.free[0] < Infinity ? "west" : "both";
    };
  };
  ok(meet()([8, { v: 6 }], [14, { v: 6 }]) === "south", "who is there first goes first");
  ok(meet()([8, { v: 6, room: 9 }], [14, { v: 6 }]) === "west", "but not where it would have to stop in the other one's way");
  ok(meet()([8, { stood: 20, room: 9 }], [14, { v: 6 }]) === "west", "nor when it has only stood and is slower");
  ok(meet()([8, { stood: 20, room: 9 }], [14, { stood: 5 }]) === "south", "unless it has waited long for that");
  ok(meet()([6, { v: 3.4 }], [13, { v: 11 }]) === "west", "who cannot stop any more goes first");
  const late = meet();
  late([8, { v: 6 }], [12, { v: 4 }]);
  ok(late([8, { v: 1 }], [12, { v: 9 }]) === "south", "whose turn it is keeps it");
  ok(late([8, { stood: 5 }], [6, { stood: 0.5 }]) === "south", "also while the other one has only just stopped");
  ok(late([8, { stood: 5 }], [6, { stood: 2 }]) === "west", "but loses it by standing there");
  const early = meet();
  early([20, { v: 9 }], [20, { v: 5 }]);
  ok(early([24, { v: 3 }], [4, { stood: 0.5 }]) === "south", "a car that has just stopped waits on");
  ok(early([24, { v: 3 }], [4, { stood: 2 }]) === "west", "until it fits in before the other one");
}

process.exit(bad ? 1 : 0);

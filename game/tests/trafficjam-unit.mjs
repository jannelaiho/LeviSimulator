// Cars that have come to stand in each other's way get going again, and who stands nose to nose with a bus backs off.
import { bodiesNear } from "./helpers/bodiesNear.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Vehicles } from "./src/npc/vehicles.ts";
export { BusLine } from "./src/bus/line.ts";
export { Trail } from "./src/npc/trail.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 20;

{
  const trail = new M.Trail();
  for (let z = 0; z >= -30; z -= 0.3) trail.add({ x: 0, z, yaw: 0 });
  const at = { x: 0, z: 0, yaw: 0 };
  trail.at(5, at);
  ok(trail.long > 10 && Math.abs(at.z + 25) < 0.6, `a car knows where it was 5 m ago (${at.z.toFixed(1)})`);
  trail.add({ x: 200, z: 0, yaw: 0 });
  ok(trail.long === 0, "but not once it has been put somewhere else");
}

{
  const road = { id: "r1", kind: "main", width: 7.5, points: Array.from({ length: 21 }, (_, i) => [0, -i * 20]) };
  const world = { features: { roads: [road], buildings: [] }, heightAt: (_x, z) => -z / 10, isOnRoad: () => true, collide: () => false };
  const meet = (behind = [], friends = [], busBehind = false) => {
    const traffic = new M.Vehicles(world, 1);
    const c = { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [] };
    const cars = [-60, -45].map((z, i) => {
      const cur = { r: 0, i: z === -60 ? 3 : 2, dir: 1, t: -z % 20 };
      return Object.assign(traffic.list[i], { active: true, type: 0, style: 0, slot: -1, v: 9, vmax: 9, x: 1.875, z, yaw: 0, cur });
    });
    const bus = { active: true, type: 2, x: 1.875, y: 0, z: -120, yaw: Math.PI, v: 0, box: [1.28, 6.5, 6.1], honkT: 0, heldBy: { x: 0, z: 0, for: 0 } };
    traffic.props.push(bus);
    if (busBehind) Object.assign(bus, { z: -30, yaw: 0 });
    const [first, second] = cars;
    const [, nose, tail] = traffic.footprint(first);
    const run = (secs) => {
      for (let t = 0; t < secs; t += DT) {
        for (const v of cars) traffic.drive(v, c, 1e6, v.vmax);
        const by = busBehind ? second : first;
        const near = busBehind || first.z - nose - bus.z - bus.box[1] < 6;
        Object.assign(bus.heldBy, { x: by.x, z: by.z - (nose - tail) / 2, for: waits && near ? 10 : 0 });
      }
    };
    let waits = false;
    if (busBehind) traffic.solids = [{ x: 1.875, z: -120, yaw: 0, kind: "car", color: "" }];
    run(60);
    if (busBehind) bus.z = second.z + tail + 9;
    const stood = cars.map((v) => ({ z: v.z, cur: { ...v.cur } }));
    c.obstacles.push(...behind.flatMap(([x, z]) => [x, second.z + z]));
    traffic.others.push(...friends.flatMap(([x, z]) => [x, second.z + tail + z]));
    waits = true;
    run(5);
    return { traffic, cars, stood, run, room: first.z - stood[0].z, gap: second.z - first.z - nose - tail };
  };
  const { traffic, cars, stood, run, room, gap } = meet();
  ok(room > 3, `a car nose to nose with a bus backs off (${room.toFixed(1)} m)`);
  ok(gap > 0.3, `the one behind it makes room (${gap.toFixed(1)} m between them)`);
  ok(Math.abs(cars[0].y - cars[0].z / -10) < 0.1, "it stays on the ground");
  ok(
    cars.every((v, i) => v.cur.i === stood[i].cur.i && v.cur.t === stood[i].cur.t),
    "their places in the timetable stay the same",
  );
  traffic.props.length = 0;
  run(20);
  ok(
    cars.every((v, i) => v.z < stood[i].z - 40 && v.v > 5),
    "both drive on when the bus is by",
  );
  const stubborn = meet();
  let still = 0;
  for (let t = 0; t < 40; t += DT) {
    stubborn.run(DT);
    still = Math.max(still, stubborn.cars[0].stopT);
  }
  ok(still > 15, `a car that cannot make enough room stands still long enough for the bus to go round it (${still.toFixed(0)} s)`);
  const watched = meet([[1.875, 4.5]]);
  ok(watched.cars[1].z - watched.stood[1].z < 1.5, `nobody is backed into (${(watched.cars[1].z - watched.stood[1].z).toFixed(1)} m)`);
  const followed = meet([], [[1.875, 2.4 + 2]]);
  const [, , back] = followed.traffic.footprint(followed.cars[1]);
  const left = followed.traffic.others[1] - 2.4 - followed.cars[1].z - back;
  ok(left > 0, `nor is a friend's car right behind (${left.toFixed(1)} m left)`);
  const overtaken = meet([], [], true);
  const moved = Math.max(...overtaken.cars.map((v, i) => v.z - overtaken.stood[i].z));
  ok(moved < 0.1 && overtaken.cars[1].stopT > 4, `a bus behind a queue is not backed towards (${moved.toFixed(1)} m)`);
}

{
  // a bend of 90 degrees with a radius of 11 m, and a parked car just after it
  const R = 11;
  const bend = Array.from({ length: 19 }, (_, i) => [R - R * Math.cos((i * Math.PI) / 36), -60 - R * Math.sin((i * Math.PI) / 36)]);
  const points = [[0, 0], [0, -20], [0, -40], ...bend, [40, -60 - R], [80, -60 - R]];
  const world = {
    features: { roads: [{ id: "b", kind: "main", width: 7.5, points }], buildings: [] },
    heightAt: () => 0,
    isOnRoad: () => true,
    collide: () => false,
  };
  const wait = (side) => {
    const traffic = new M.Vehicles(world, 1);
    const c = { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [] };
    const car = Object.assign(traffic.list[0], {
      active: true,
      type: 0,
      style: 0,
      slot: -1,
      v: 9,
      vmax: 9,
      x: 1.875,
      z: -10,
      yaw: 0,
      cur: { r: 0, i: 0, dir: 1, t: 10 },
    });
    traffic.solids = [{ x: 17, z: -60 - R + 1.875, yaw: -Math.PI / 2, kind: "car", color: "" }];
    const path = [];
    const drive = (secs) => {
      for (let t = 0; t < secs; t += DT) {
        traffic.drive(car, c, 1e6, car.vmax);
        path.push({ x: car.x, z: car.z, yaw: car.yaw });
      }
    };
    drive(60);
    const stood = { x: car.x, z: car.z, yaw: car.yaw };
    const behind = (m) => path.findLast((p) => Math.hypot(p.x - stood.x, p.z - stood.z) > m);
    const [, nose, tail] = traffic.footprint(car);
    const heldBy = { x: car.x - (Math.sin(car.yaw) * (nose - tail)) / 2, z: car.z - (Math.cos(car.yaw) * (nose - tail)) / 2, for: 10 };
    const at = behind(8);
    const end = behind(17);
    const yaw = Math.atan2(end.x - at.x, end.z - at.z);
    traffic.props.push({
      active: true,
      type: 2,
      x: at.x + Math.sin(yaw) * 6.5 + Math.cos(yaw) * side,
      y: 0,
      z: at.z + Math.cos(yaw) * 6.5 - Math.sin(yaw) * side,
      yaw,
      v: 0,
      box: [1.28, 6.5, 6.1],
      honkT: 0,
      heldBy,
    });
    drive(5);
    return {
      turned: Math.abs(yaw - stood.yaw),
      moved: Math.hypot(car.x - stood.x, car.z - stood.z),
    };
  };
  for (const [side, where] of [
    [0, "in its lane"],
    [2.7, "with its nose to the right"],
    [-2.7, "with its nose to the left"],
  ]) {
    const bus = wait(side);
    ok(bus.turned > 1 && bus.moved < 0.1, `nor is a bus behind it in a bend, ${where} (turned ${bus.turned.toFixed(2)}, ${bus.moved.toFixed(1)} m)`);
  }
}

{
  const { places, f } = buildWorld(M);
  const { path, stop } = places.bus;
  const at = path.at(stop, [0, 0, 0, 0]);
  const world = { features: f, heightAt: () => 0, isOnRoad: () => true, collide: () => false, isOnPath: () => false };
  const cam = { x: at[0] - at[3] * 14, y: 2, z: at[1] + at[2] * 14 };
  const longest = (start) => {
    const traffic = new M.Vehicles(world, 1);
    let now = 1_000_000 + start * 7.3;
    traffic.clock = () => now;
    traffic.gameAt = () => 720;
    const bodies = [];
    const c = { dt: DT, hour: 12, budget: 1, fill: true, px: at[0] + at[3] * 60, pz: at[1] - at[2] * 60, pmode: "drive", cam, bodies, obstacles: [] };
    c.frustum = { intersectsSphere: () => true };
    const s = { player: { x: 1e6, y: 0, z: 1e6, yaw: 0, speed: 0, mode: "walk" }, stats: {}, time: 720 };
    const npcs = { traffic, bodies, bodiesNear: bodiesNear(bodies), bubbles: { say: noop }, rideDeer: { anyNear: () => false, makeWay: () => false } };
    const line = new M.BusLine({ world, npcs, net: null, getState: () => s, toast: noop, tour: null });
    line.clock = () => now;
    line.update(DT, s);
    const stood = new Map();
    let most = 0;
    for (let t = 0; t < 300; t += DT) {
      now += DT;
      bodies.length = 0;
      traffic.update(c);
      c.fill = false;
      line.update(DT, s);
      for (const v of traffic.list) {
        const secs = v.active && v.v < 0.5 ? (stood.get(v) ?? 0) + DT : 0;
        stood.set(v, secs);
        most = Math.max(most, secs);
      }
    }
    return most;
  };
  for (const [start, what] of [
    [1168, "cars that block each other at the roundabout"],
    [320, "cars that block each other at a junction"],
    [424, "cars and the village bus"],
    [592, "cars that all wait for each other at the roundabout"],
  ]) {
    const secs = longest(start);
    ok(secs < 60, `${what} get going again (${secs.toFixed(0)} s at most)`);
  }
}

process.exit(bad ? 1 : 0);

import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export * from "./src/roadride/route.ts"; export { Vehicles } from "./src/npc/vehicles.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const road = [
  [0, 600],
  [0, 300],
  [0, 0],
  [400, 0],
];
const a = m.approach(road, [100, 5], 250);
const t = new m.Track(a);
check(Math.abs(t.total - 250) < 1e-6, "the approach is as long as asked");
check(Math.abs(a[a.length - 1][0] - 100) < 1e-6 && Math.abs(a[a.length - 1][1]) < 1e-6, "it ends at the road point nearest the stop");
const o = { x: 0, z: 0, yaw: 0 };
t.at(0, o);
check(
  Math.abs(o.x) < 1e-6 && Math.abs(o.z - 150) < 1e-6 && Math.abs(Math.sin(o.yaw)) < 1e-6 && Math.cos(o.yaw) > 0,
  "it starts on the road heading north (-z)",
);
t.at(t.total, o);
check(Math.sin(o.yaw) < -0.99, "it ends heading east (+x)");
t.at(1e9, o);
check(Math.abs(o.x - 100) < 1e-6, "past the end stays at the end");
check(
  m.approach(road, [100, 5], 5000).length === 4 && new m.Track(m.approach(road, [100, 5], 5000)).total === 700,
  "a short road gives all of it up to the stop, no more",
);
check(m.approach([[1, 2]], [0, 0], 50).length === 1, "a one-point road does not crash");

check(m.along(0, 300) === 0 && Math.abs(m.along(1, 300) - 300) < 1e-9, "the vehicle starts at the start and stops at the end");
let mono = true;
let last = -1;
for (let u = 0; u <= 1; u += 0.02) {
  const s = m.along(u, 300);
  if (s < last) mono = false;
  last = s;
}
check(mono && m.along(0.9, 300) < m.along(1, 300), "it never rolls backwards and brakes towards the stop");

const bend = [[0, 0]];
for (let i = 1; i <= 9; i++) {
  const a = (i * 18 * Math.PI) / 180;
  bend.push([Math.sin(a) * 12, -Math.cos(a) * 12 + 12]);
}
const out9 = (9 * 18 - 83) * (Math.PI / 180);
const last9 = bend[bend.length - 1];
bend.push([last9[0] + Math.cos(out9) * 60, last9[1] + Math.sin(out9) * 60]);
const maxTurn = (track) => {
  const p = { x: 0, z: 0, yaw: 0 };
  let prev = null;
  let worst = 0;
  for (let s = 0; s <= track.total; s += 0.25) {
    track.at(s, p);
    if (prev !== null) worst = Math.max(worst, Math.abs(Math.atan2(Math.sin(p.yaw - prev), Math.cos(p.yaw - prev))));
    prev = p.yaw;
  }
  return (worst * 180) / Math.PI;
};
const sharp = new m.Track(bend);
check(maxTurn(sharp) < 8, "the heading turns across a corner, not in one jolt at it");
const round = m.rounded(bend, 6);
const rt = new m.Track(round);
check(maxTurn(rt) < 3, "a rounded road turns gently everywhere");
check(
  round[0][0] === bend[0][0] && round[0][1] === bend[0][1] && round[round.length - 1][0] === bend[10][0] && round[round.length - 1][1] === bend[10][1],
  "rounding keeps both ends of the road",
);
check(rt.total < sharp.total && rt.total > sharp.total * 0.9, "rounding only cuts the corners");
check(
  m.rounded(
    [
      [0, 0],
      [5, 5],
    ],
    6,
  ).length === 2,
  "a single straight piece is left alone",
);

const eye = { x: 0, y: 0, z: 0 };
const look = { x: 0, y: 0, z: 0 };
m.watch("bus", 0.2, { x: 0, z: 0, yaw: 0 }, { x: 9, z: 0 }, eye, look);
check(eye.z > 0 && look.z < 0, "the chase camera is behind the vehicle looking ahead (forward is -z)");
m.watch("taxi", 0.8, { x: 5, z: -50, yaw: 0 }, { x: 9, z: 0 }, eye, look);
check(eye.x === 9 && eye.z === 0 && look.x === 5 && look.z === -50, "after the cut the camera stays at the roadside and looks at the vehicle");
check(m.FILM.bus.seconds > m.FILM.taxi.seconds, "the bus takes longer than the taxi");

const ride = (lead, dt = 1 / 30) => {
  const g = { m: 0, v: 25 };
  let least = Infinity;
  let t = 0;
  for (; t < 60; t += dt) {
    const room = lead ? lead(t) - g.m : 40;
    least = Math.min(least, room);
    if (m.advance(g, 210, 16, Math.min(40, room), dt) >= 1) break;
  }
  return { t, m: g.m, least };
};
const free = ride(null);
check(Math.abs(free.t - 16) < 0.3 && Math.abs(free.m - 210) < 0.1, "on an empty road the ride keeps its planned length");
const behind = ride((t) => 32 + 9 * t);
check(behind.least > 1 && behind.m > 209, `behind a slower car the ride keeps back (${behind.least.toFixed(1)} m) and still arrives`);
const stuck = ride(() => 60);
check(stuck.least > 1 && stuck.m < 60, "behind a car that stands still the ride stops");

const CAR = [0.93, 2.38, 2.35];
const BUS = [1.28, 6.51, 6.13];
const north = new m.Track([
  [0, 0],
  [0, -200],
]);
// how close the ride's box comes to a car parked square to the road, 0 or less when they touch
const closest = (lanes, foot, cars) => {
  let least = Infinity;
  for (let s = 0; s <= 200; s += 0.25)
    for (const c of cars) {
      const ahead = Math.abs(-c.z - s) - c.foot[1] - foot[1];
      least = Math.min(least, Math.max(ahead, Math.abs(c.x - lanes.at(s)) - c.foot[0] - foot[0]));
    }
  return least;
};
const parkedAt = (x, s, yaw = 0) => ({ x, z: -s, yaw, foot: CAR });
const plain = new m.Lanes(north, CAR, [parkedAt(-1.8, 60), parkedAt(30, 90)]);
check(
  [0, 60, 90, 200].every((s) => plain.at(s) === m.LANE_M),
  "a car parked on the other side, or off the road, moves nobody over",
);
for (const [name, foot] of [
  ["taxi", CAR],
  ["bus", BUS],
])
  for (const x of [0.4, 1.6, 2.6]) {
    const cars = [parkedAt(x, 100)];
    const lanes = new m.Lanes(north, foot, cars);
    const gap = closest(lanes, foot, cars);
    check(
      gap > 0.2 && lanes.at(45) === m.LANE_M && lanes.at(150) === m.LANE_M,
      `the ${name} goes round a car parked ${x} m right of the middle (${gap.toFixed(1)} m of air) and back`,
    );
  }
const row = [parkedAt(1.6, 80), parkedAt(2.2, 100), parkedAt(1.2, 125)];
check(closest(new m.Lanes(north, BUS, row), BUS, row) > 0.2, "a row of parked cars is passed in one go");
for (const [name, foot] of [
  ["taxi", CAR],
  ["bus", BUS],
]) {
  const sides = [parkedAt(1.8, 100), parkedAt(-2.4, 140)];
  const weave = new m.Lanes(north, foot, sides);
  const gap = closest(weave, foot, sides);
  check(gap > 0.2 && !weave.straight, `the ${name} weaves between cars on both sides of the road (${gap.toFixed(1)} m of air)`);
}
check(plain.straight, "a clear lane is driven straight");
const shut = new m.Lanes(north, BUS, [parkedAt(-1.4, 100), parkedAt(1.4, 100)]);
check(shut.at(100) === m.LANE_M, "with no way past the ride keeps its lane");
let jolt = 0;
const swerving = new m.Lanes(north, BUS, [parkedAt(1.6, 100)]);
for (let s = 0; s < 200; s += 0.25) jolt = Math.max(jolt, Math.abs(swerving.at(s + 0.25) - swerving.at(s)) / 0.25);
check(jolt < 0.2, `it moves over gently (${jolt.toFixed(2)} m sideways per metre)`);

const V = m.Vehicles.prototype;
const npc = (z, yaw = 0, v = 8, x = 0) => ({ active: true, type: 1, slot: -1, wreck: null, x, z, yaw, v });
const road2 = [npc(-20), npc(-20, Math.PI, 8, -2), npc(-90)];
V.clearAround.call({ list: road2 }, 0, 0, 30, 0);
check(road2.map((c) => c.active).join() === "false,true,true", "the road is cleared of what would lead the ride, not of what comes towards it or is far off");
V.clearAround.call({ list: road2 }, 0, 0, 30);
check(road2.map((c) => c.active).join() === "false,false,true", "where the ride appears nothing stays");
const me = { ...npc(0), box: CAR };
const room = (list) => V.roomAhead.call({ list, groomers: [], police: null, props: [me], roomTo: V.roomTo }, me, 40);
check(room([]) === 40, "an empty road has room as far as one looks");
const lead = room([npc(-20)]);
check(lead > 14 && lead < 16, `a car 20 m ahead leaves ${lead.toFixed(1)} m`);
check(room([npc(-20, 0, 8, 4)]) === 40 && room([npc(20)]) === 40, "one beside the lane or behind takes no room");

process.exit(failures ? 1 : 0);

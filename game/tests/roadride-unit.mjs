import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/roadride/route.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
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

process.exit(failures ? 1 : 0);

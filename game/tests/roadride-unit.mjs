// Node unit checks for the airport ride films (src/roadride): the road track, the approach cut and the cameras.
import { build } from "esbuild";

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

// a road coming from the south (+z) and turning east: (0,600) -> (0,0) -> (400,0)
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

const eye = { x: 0, y: 0, z: 0 };
const look = { x: 0, y: 0, z: 0 };
m.watch("bus", 0.2, { x: 0, z: 0, yaw: 0 }, { x: 9, z: 0 }, eye, look);
check(eye.z > 0 && look.z < 0, "the chase camera is behind the vehicle looking ahead (forward is -z)");
m.watch("taxi", 0.8, { x: 5, z: -50, yaw: 0 }, { x: 9, z: 0 }, eye, look);
check(eye.x === 9 && eye.z === 0 && look.x === 5 && look.z === -50, "after the cut the camera stays at the roadside and looks at the vehicle");
check(m.FILM.bus.seconds > m.FILM.taxi.seconds, "the bus takes longer than the taxi");

process.exit(failures ? 1 : 0);

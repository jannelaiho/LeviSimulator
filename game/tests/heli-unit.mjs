// Node unit checks for the helicopter rides (src/heli): the flight maths, the helipad site search and the model.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/heli/flight.ts"; export * from "./src/heli/site.ts"; export { buildHelicopter } from "./src/heli/model.ts";`,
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

// a ridge between the pad (y 100) and the summit (y 400): ground rises with x, with a 500 m bump halfway
const ground = (x) => 100 + Math.max(0, x) * 0.3 + (Math.abs(x - 1000) < 150 ? 200 : 0);
const a = { x: 0, y: 100, z: 0 };
const b = { x: 2000, y: 700, z: 0 };
const p = { x: 0, y: 0, z: 0, yaw: 0 };
m.heliAt(a, b, 1, 2, 0, ground, p);
check(p.x === 0 && p.y === 100 && Math.abs(Math.sin(p.yaw - 1)) < 1e-9, "it starts on the pad, pointing as it stood");
m.heliAt(a, b, 1, 2, 1, ground, p);
check(Math.abs(p.x - 2000) < 1e-6 && Math.abs(p.y - 700) < 1e-6 && Math.abs(Math.sin(p.yaw - 2)) < 1e-9, "it ends on the landing spot, pointing as told");
let low = Infinity;
let up = true;
let last = -Infinity;
for (let u = 0; u <= 1; u += 0.01) {
  m.heliAt(a, b, 0, 0, u, ground, p);
  low = Math.min(low, p.y - ground(p.x));
  if (u > 0.2 && u < 0.8 && p.x < last) up = false;
  last = p.x;
}
check(low >= -1e-6, "it never goes below the ground");
check(up, "it never flies backwards over the ridge");
m.heliAt(a, b, 0, 0, 0.05, ground, p);
check(p.x === 0, "it lifts straight up first");
m.heliAt(a, b, 0, 0, 0.95, ground, p);
check(p.x === 2000, "it settles straight down at the end");
check(m.flightSeconds(10) === 14 && m.flightSeconds(1e6) === 34, "the film is never shorter than 14 s or longer than 34 s");

const eye = { x: 0, y: 0, z: 0 };
const look = { x: 0, y: 0, z: 0 };
m.chaseCamera({ x: 100, y: 50, z: 100, yaw: 0 }, 0, eye, look);
check(eye.z > 100 && eye.y > 50 && look.z < 100, "the camera is behind and above, looking ahead (forward is -z)");

const flat = { heightAt: () => 5, clear: (x) => x > 50 };
const site = m.findSite([0, 0], flat);
check(site && site.x > 50 && site.top === 5, "the pad goes on the nearest clear, level ground");
const hill = m.findSite([0, 0], { heightAt: (x) => x * 0.07, clear: () => true });
check(hill && hill.top - hill.low > 0.5 && hill.top - hill.low <= 1.1, "a gentle slope gets a pad whose base reaches the low side");
check(m.findSite([0, 0], { heightAt: (x) => x, clear: () => true }) === null, "a slope gets no pad");
check(m.findSite([0, 0], { heightAt: () => 0, clear: () => false }) === null, "nowhere clear gets no pad");

const heli = m.buildHelicopter();
let tris = 0;
heli.group.traverse((o) => {
  const g = o.geometry;
  if (g) tris += (g.index ? g.index.count : g.attributes.position.count) / 3;
});
check(tris < 1500, `the model stays small (${Math.round(tris)} triangles)`);
heli.spin(0.1, 1);
process.exit(failures ? 1 : 0);

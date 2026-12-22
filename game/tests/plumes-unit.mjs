import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/world/plumes.ts"; export { weather } from "./src/render/weather.ts"; export * as THREE from "three";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [`${root}node_modules`],
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { Plumes, weather, THREE } = M;
const blow = (x, z) => {
  weather.windX = x;
  weather.windZ = z;
};
const make = () => {
  const p = new Plumes([0, 10, 0, 40, 12, 5], [0, 2, 0, 1, 0]);
  const [smoke, spray] = p.group.children;
  return { p, smoke, spray, su: smoke.material.uniforms, pu: spray.material.uniforms };
};
const run = (p, seconds) => {
  for (let t = 0; t < seconds; t += 1 / 60) p.update(1 / 60, 720);
};

blow(0, 0);
let a = make();
run(a.p, 1);
ok(a.su.uDrift.value.length() === 0 && a.pu.uDrift.value.length() === 0, "calm air leaves smoke and spray undrifted");
const calmRise = a.su.uRise.value;

blow(0, -6);
a = make();
a.p.update(1 / 60, 720);
ok(a.su.uDrift.value.y < -5 && Math.abs(a.su.uDrift.value.x) < 1e-6, "smoke leans the way the wind blows from the first frame");
ok(a.pu.uDrift.value.y < -3, "the cannon spray leans with the same wind");
ok(a.su.uRise.value < calmRise * 0.7, "wind keeps the smoke low");

blow(0, 6);
let last = a.su.uDrift.value.y,
  jump = 0;
for (let i = 0; i < 60; i++) {
  a.p.update(1 / 60, 720);
  jump = Math.max(jump, Math.abs(a.su.uDrift.value.y - last));
  last = a.su.uDrift.value.y;
}
ok(jump < 0.2, `a reversed wind never jumps the plume (${jump.toFixed(3)} m a frame)`);
ok(a.su.uDriftAloft.value.y < a.su.uDrift.value.y, "the top of the plume turns after its base");
run(a.p, 40);
ok(a.su.uDrift.value.y > 5 && a.su.uDriftAloft.value.y > 5, "the whole plume ends up downwind");

blow(60, 60);
run(a.p, 60);
ok(a.su.uDriftAloft.value.length() + 5 < 30 && 16 + 3 + a.pu.uDrift.value.length() < 30, "the strongest wind stays inside the culling margin");

const sky = { hemi: new THREE.HemisphereLight(), dir: new THREE.DirectionalLight() };
sky.dir.position.set(300, 400, 0);
weather.tempC = -3;
a.p.setLight(sky, 0, 0);
const mild = a.su.uAmount.value;
ok(Math.abs(a.su.uSunDir.value.length() - 1) < 1e-6 && a.su.uLamp.value.r === 0, "daylight comes from the sun and the lamps are off");
weather.tempC = -30;
a.p.setLight(sky, 0, 0);
ok(a.su.uAmount.value > mild * 1.5, "hard frost thickens the smoke");
a.p.setLight(sky, 1, 1);
ok(a.su.uLamp.value.r > 0, "lamps warm the smoke at night");
a.p.setLight(sky, 1, 0);
ok(a.su.uLamp.value.r === 0, "a power cut takes the lamp glow off the smoke");

ok(a.smoke.geometry.attributes.position.count === 18 && a.spray.geometry.attributes.position.count === 46, "nine points a chimney and 46 a cannon");

process.exit(bad ? 1 : 0);

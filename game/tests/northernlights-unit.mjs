import { build } from "./helpers/build.mjs";

globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const out = await build({
  stdin: {
    contents: `export { CALM_LIGHTS, eventStrength, NorthernLights } from "./src/art/northernLights.ts"; export { setPrefs } from "./src/ui/prefs.ts";`,
    resolveDir: ".",
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  define: { "import.meta.env": '{"DEV":false}' },
  loader: { ".css": "empty" },
  write: false,
});
const { CALM_LIGHTS, eventStrength, NorthernLights, setPrefs } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (good, what) => {
  console.log(good ? "PASS" : "FAIL", what);
  if (!good) failed++;
};
const DT = 1 / 30;
const run = (lights, strength, seconds, { event = 0, outdoor = true } = {}) => {
  for (let i = 0; i < seconds / DT; i++) lights.update(DT, strength, event, outdoor);
  return lights.uniforms.uLights.value.clone();
};

const lights = new NorthernLights();
ok(run(lights, 0, 1).x === 0, "a night without northern lights has none");
const weak = run(lights, 0.36, 40);
ok(weak.x > 0.95 && weak.y < 0.01, "a weak night shows the low arc and no folded band");
const middling = run(lights, 0.65, 40);
ok(middling.y > 0.2 && middling.y < 0.8, "a middling night shows part of the band");
ok(run(lights, 1, 40).y > 0.95, "a strong night shows all of it");

const steady = Array.from({ length: 60 }, (_, i) => eventStrength(0.8 + 0.2 * Math.sin(i * 0.3)));
ok(Math.min(...steady) > 0.99, "an event keeps the band out the whole time");
ok(run(lights, 0.3, 40, { event: 1 }).y > 0.95, "an event brings all of the band out on a weak night too");

const fresh = new NorthernLights();
run(fresh, 0, 1);
ok(run(fresh, 1, DT).x < 0.05, "the lights rise slowly");
const through = (before, after) => {
  const door = new NorthernLights();
  run(door, before.weather, 40, before);
  run(door, 0, 60, { outdoor: false });
  return run(door, after.weather, DT, after);
};
ok(through({ weather: 0 }, { weather: 1 }).y > 0.95, "coming out of a door they are simply there");
ok(through({ weather: 0.3, event: 1 }, { weather: 0.3, event: 0 }).y > 0.9, "an event's band still stands after a visit indoors, while the event starts again");
ok(through({ weather: 1 }, { weather: 0 }).x < 0.01, "they are gone if the night ended meanwhile");

let most = 0;
let tightest = 9;
let last = run(lights, 1, 1);
for (let i = 0; i < 1200; i++) {
  const next = run(lights, 1, 1);
  most = Math.max(most, Math.abs(next.z - last.z), Math.abs(next.w - last.w));
  tightest = Math.min(tightest, next.z);
  last = next;
}
ok(most > 0.005 && most < 0.03, `the band moves, and slowly: ${most.toFixed(4)} a second at most`);
ok(tightest > 0.2, `the band always has a fold to draw: ${tightest.toFixed(2)}`);

const drifted = () => {
  const before = lights.uniforms.uDrift.value;
  run(lights, 1, 10);
  return lights.uniforms.uDrift.value - before;
};
const usual = drifted();
setPrefs({ calm: "on" });
ok(Math.abs(drifted() / usual - CALM_LIGHTS) < 0.01, "calmer motion slows them");

console.log(failed ? `northern lights: ${failed} failed` : "northern lights: ok");
process.exit(failed ? 1 : 0);

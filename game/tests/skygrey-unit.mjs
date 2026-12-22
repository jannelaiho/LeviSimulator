import { build } from "esbuild";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/world/sky.ts"; export { weather } from "./src/render/weather.ts"; export { Scene } from "three";`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const FEB_20 = { sunNoon: 12.6, sunHalf: 4.6, sunElev: 0.2 };
const sky = new M.Sky(new M.Scene());
const look = (hour, cloud, snow = 0) => {
  Object.assign(M.weather, FEB_20, { cloud, snow, visibility: 1 - 0.9 * snow ** 1.2, daylight: 1 - 0.55 * cloud });
  sky.setTimeOfDay(hour);
  const u = sky.group.children.find((o) => o.material?.uniforms?.uZenith).material.uniforms;
  const blue = (c) => (c.b - c.r) / c.b;
  return {
    zenith: blue(u.uZenith.value),
    mid: blue(u.uMid.value),
    horizon: Math.abs(blue(u.uHorizon.value)),
    raw: [u.uZenith, u.uMid, u.uHorizon].flatMap((c) => c.value.toArray()),
    sun: sky.dir.intensity,
    ambient: sky.hemi.intensity,
  };
};

for (const hour of [9, 12, 16]) {
  const clear = look(hour, 0);
  const snowing = look(hour, 0.9, 0.55);
  ok(clear.zenith > 0.6, `clear sky is blue at ${hour}:00 (${clear.zenith.toFixed(2)})`);
  ok(
    Math.max(snowing.zenith, snowing.mid, snowing.horizon) < 0.35,
    `snowfall sky is grey at ${hour}:00 (${snowing.zenith.toFixed(2)}, ${snowing.mid.toFixed(2)}, ${snowing.horizon.toFixed(2)})`,
  );
  ok(snowing.sun / snowing.ambient < 0.5 * (clear.sun / clear.ambient), `shadows are paler in snowfall at ${hour}:00`);
}

const steps = [0.25, 0.45, 0.65, 0.9].map((c) => look(12, c).zenith);
ok(
  steps.every((z, i) => i === 0 || z <= steps[i - 1] + 1e-6),
  `the blue fades steadily as cloud thickens (${steps.map((z) => z.toFixed(2)).join(", ")})`,
);

const night = look(0, 0.9, 0.55);
ok(Math.max(...night.raw) < 0.08, `a snowy night stays dark (${Math.max(...night.raw).toFixed(3)})`);

process.exit(bad ? 1 : 0);

import { build } from "esbuild";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/world/sky.ts"; export { weather } from "./src/render/weather.ts"; export { seasonAt } from "./src/season/calendar.ts"; export { Scene } from "three";`,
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

const sky = new M.Sky(new M.Scene());
const look = (date, hour, cloud, snow = 0) => {
  const { sun, daylight } = M.seasonAt(Date.parse(`${date}T10:00:00Z`));
  Object.assign(M.weather, {
    sunNoon: sun.noon,
    sunHalf: sun.half,
    sunElev: sun.maxElev,
    cloud,
    snow,
    visibility: 1 - 0.9 * snow ** 1.2,
    daylight: Math.min(1, daylight * 1.6) * (1 - 0.55 * cloud),
  });
  sky.setTimeOfDay(hour);
  const u = sky.group.children.find((o) => o.material?.uniforms?.uZenith).material.uniforms;
  const blue = (c) => (c.b - c.r) / c.b;
  return {
    zenith: blue(u.uZenith.value),
    mid: blue(u.uMid.value),
    horizon: Math.abs(blue(u.uHorizon.value)),
    raw: [u.uZenith, u.uMid, u.uHorizon].flatMap((c) => c.value.toArray()),
    contrast: sky.dir.intensity / sky.hemi.intensity,
  };
};

const FEB = "2027-02-20";
for (const [date, hour] of [
  ["2027-01-25", 12],
  ["2027-02-05", 12],
  [FEB, 9],
  [FEB, 12],
  [FEB, 16],
  ["2027-04-05", 12],
]) {
  const clear = look(date, hour, 0);
  const snowing = look(date, hour, 0.9, 0.55);
  const blues = [snowing.zenith, snowing.mid, snowing.horizon];
  ok(clear.zenith > 0.6, `clear sky is blue on ${date} at ${hour}:00 (${clear.zenith.toFixed(2)})`);
  ok(Math.max(...blues) < 0.35, `snowfall sky is grey on ${date} at ${hour}:00 (${blues.map((b) => b.toFixed(2)).join(", ")})`);
  ok(snowing.contrast < 0.3 * clear.contrast, `shadows are paler in snowfall on ${date} at ${hour}:00 (${(snowing.contrast / clear.contrast).toFixed(2)})`);
}

const steps = [0.25, 0.45, 0.65, 0.9].map((c) => look(FEB, 12, c).zenith);
ok(
  steps.every((z, i) => i === 0 || z <= steps[i - 1] + 1e-6),
  `the blue fades steadily as cloud thickens (${steps.map((z) => z.toFixed(2)).join(", ")})`,
);

const night = look(FEB, 0, 0.9, 0.55);
ok(Math.max(...night.raw) < 0.08, `a snowy night stays dark (${Math.max(...night.raw).toFixed(3)})`);

process.exit(bad ? 1 : 0);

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
const groundLight = (sun) => {
  const k = sun * sky.dir.intensity * sky.dir.position.clone().normalize().y;
  return ["r", "g", "b"].map((c) => sky.hemi.color[c] * sky.hemi.intensity + sky.dir.color[c] * k);
};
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
    midday: u.uMid.value.clone(),
    horizonColor: u.uHorizon.value.clone(),
    sunUp: sky.sunUp,
    lit: groundLight(1),
    shade: groundLight(0),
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

for (const date of [FEB, "2027-04-05"]) {
  const noon = look(date, 12, 0);
  const [r, g, b] = noon.lit;
  ok(b / r < 1.5, `noon light on snow is near neutral on ${date} (${noon.lit.map((v) => v.toFixed(2)).join(", ")})`);
  ok(Math.min(r, g, b) > 1.8, `noon snow gets enough light to look white on ${date}`);
  ok(noon.shade[2] / noon.shade[0] > 1.15 * (b / r), `shadows are bluer than sunlit snow on ${date}`);
  ok(noon.midday.g > 1.5 * noon.midday.r, `the noon sky has no pink band on ${date} (${(noon.midday.g / noon.midday.r).toFixed(2)})`);
}
const polar = look("2026-12-22", 12, 0);
ok(polar.lit[2] / polar.lit[0] < 1.5 && polar.sunUp > 0.6, `polar-night noon snow is pale, not mauve (${polar.lit.map((v) => v.toFixed(2)).join(", ")})`);
ok(look("2026-12-22", 15, 0).sunUp < 0.05, "polar-night afternoons stay blue");
const evening = look(FEB, 16, 0).horizonColor;
ok(evening.r > 1.5 * evening.b, "the horizon stays warm near sunset");
ok(look(FEB, 12, 0).sunUp > 0.7 && look(FEB, 19, 0).sunUp < 0.05, "snow brightens with the sun and not in the dusk");

const dark = look(FEB, 0, 0);
ok(dark.sunUp === 0 && sky.hemi.intensity === 1.25 && sky.dir.intensity === 1.5, "the night light is unchanged by the daylight look");

const night = look(FEB, 0, 0.9, 0.55);
ok(Math.max(...night.raw) < 0.08, `a snowy night stays dark (${Math.max(...night.raw).toFixed(3)})`);

process.exit(bad ? 1 : 0);

import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/weather/liveData.ts"; export { setLive, liveWx } from "./src/weather/live.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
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

const now = 1_800_000_000_000;
const base = { tempC: -14, windMs: 5, windFromDeg: 270, snowCm: 0, cloud: 20, code: 1, at: now };

ok(M.parseLive(base)?.tempC === -14, "a complete reading parses");
ok(M.parseLive(null) === null && M.parseLive("x") === null && M.parseLive({}) === null, "junk is refused");
ok(
  M.parseLive({ ...base, tempC: NaN }) === null && M.parseLive({ ...base, windMs: 400 }) === null && M.parseLive({ ...base, cloud: "9" }) === null,
  "out-of-range and non-numeric fields are refused",
);

ok(M.liveFresh(base, now + 60_000) && !M.liveFresh(base, now + M.LIVE_MAX_AGE_MS + 1) && !M.liveFresh(null, now), "a reading goes stale after 90 minutes");

const clear = M.liveAmbient(base);
ok(clear.snow === 0 && Math.abs(clear.cloud - 0.2) < 1e-9, "a clear sky has no snow and its own cloud cover");
const snowy = M.liveAmbient({ ...base, snowCm: 3, cloud: 100, code: 75 });
ok(snowy.snow === 1 && snowy.cloud === 1, "heavy snowfall saturates");
ok(M.liveAmbient({ ...base, snowCm: 0, code: 71 }).snow >= 0.25, "a snow weather code shows flurries even at a trace");
ok(M.liveAmbient({ ...base, code: 45 }).cloud === 1, "fog closes the sky");

const west = M.liveAmbient({ ...base, windFromDeg: 270, windMs: 5 });
ok(west.windX > 2.9 && Math.abs(west.windZ) < 1e-9, "a west wind blows east (+x)");
const north = M.liveAmbient({ ...base, windFromDeg: 0, windMs: 5 });
ok(north.windZ > 2.9 && Math.abs(north.windX) < 1e-9, "a north wind blows south (+z)");
ok(Math.hypot(M.liveAmbient({ ...base, windMs: 60 }).windX, M.liveAmbient({ ...base, windMs: 60 }).windZ) <= 8.001, "a gale is capped for the particles");

M.setLive(base);
M.setLive({ ...base, tempC: "junk" });
M.setLive(null);
ok(M.liveWx.data?.tempC === -14 && M.liveWx.ambient !== null, "a bad response keeps the last good reading");

console.log(bad ? `${bad} liveweather checks failed` : "liveweather checks passed");
process.exit(bad ? 1 : 0);

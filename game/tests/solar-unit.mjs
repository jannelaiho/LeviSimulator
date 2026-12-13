// Node unit checks for the real sun times at Levi (src/season/solar.ts) and how the season calendar uses them.
import { build } from "esbuild";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/season/solar.ts"; export { place } from "./src/place/index.ts"; export { seasonAt } from "./src/season/calendar.ts"; export { mapNight } from "./src/maps/mapMath.ts";`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
let fails = 0;
const ok = (c, m) => {
  if (!c) fails++;
  console.log(`${c ? "ok  " : "FAIL"} ${m}`);
};
const on = (y, mo, d) => M.sunOn(y, mo, d, M.summerTime(y, mo, d));
const len = (s) => s.half * 2;

ok(len(on(2026, 12, 21)) === 0 && on(2026, 12, 21).maxElev < 0, "polar night at the winter solstice");
ok(len(on(2026, 6, 21)) === 24, "midnight sun at the summer solstice");
ok(Math.abs(len(on(2026, 3, 20)) - 12.2) < 0.4, `equinox day is about 12 h (${len(on(2026, 3, 20)).toFixed(2)})`);
ok(Math.abs(on(2026, 6, 21).maxElev / (Math.PI / 180) - 45.6) < 0.3, "June noon sun is about 45.6 degrees up");
ok(Math.abs(on(2027, 1, 20).half * 2 - 3.5) < 1.2, `Jan 20 day is short but real (${len(on(2027, 1, 20)).toFixed(2)} h)`);
ok(Math.abs(on(2026, 12, 21).noon - 12.3) < 0.2, "winter solar noon is about 12:20 local");
ok(Math.abs(on(2026, 7, 1).noon - 13.3) < 0.25, "summer solar noon is about 13:20 local (summer time)");
ok(
  M.summerTime(2026, 3, 28) === 0 && M.summerTime(2026, 3, 29) === 1 && M.summerTime(2026, 10, 24) === 1 && M.summerTime(2026, 10, 25) === 0,
  "EU summer time switch days 2026",
);
let prev = -1,
  grows = true;
for (let d = 1; d <= 31; d++) {
  const L = len(on(2027, 1, d));
  if (L < prev) grows = false;
  prev = L;
}
ok(grows, "days lengthen through January");
const dec = M.seasonAt(Date.UTC(2026, 11, 12, 10));
const apr = M.seasonAt(Date.UTC(2027, 3, 15, 10));
ok(dec.daylight === 0 && dec.sun.half === 0, "no sun in the middle of December");
ok(apr.daylight > 0.9 && apr.sun.half > 6, "April days are bright and long");
ok(M.seasonAt(Date.UTC(2026, 6, 15, 10)).sun.half === 0, "the off-season keeps winter");
ok(!M.mapNight(12, 0, 12) && M.mapNight(18, 0, 12), "maps stay dark outside the midwinter window");
ok(!M.mapNight(20, 9, 13.3), "maps stay light at 20:00 on a long day");
ok(!M.mapNight(0, 11, 13.3) && !M.mapNight(1, 11, 13.3), "the midnight sun holds across 00:00 on the map");
const pos = { alt: 0, az: 0 };
const jun = on(2026, 6, 21);
M.sunAltAz(M.place.latitude, jun.maxElev, 0, pos);
ok(Math.abs(pos.alt - jun.maxElev) < 1e-6 && Math.abs(pos.az) < 1e-6, "the curve puts the noon sun on the meridian at the day's top height");
const apr15 = on(2027, 4, 15);
M.sunAltAz(M.place.latitude, apr15.maxElev, apr15.half, pos);
ok(
  Math.abs(pos.alt / (Math.PI / 180) + 0.833) < 0.6,
  `the curve's sun reaches the horizon at the almanac sunset (${(pos.alt / (Math.PI / 180)).toFixed(2)} deg)`,
);
ok(pos.az > 0, "the afternoon sun is west of south");
M.sunAltAz(M.place.latitude, jun.maxElev, 12, pos);
ok(pos.alt > 0 && Math.abs(Math.abs(pos.az) - Math.PI) < 1e-6, "the midnight sun stands low in the north");
// A place further south has its own day length and noon height, not Levi's.
const south = M.sunOn(2026, 6, 21, 1, 60);
ok(Math.abs(south.maxElev / (Math.PI / 180) - 53.4) < 0.3, "June noon sun at 60 degrees north is about 53.4 degrees up");
ok(south.half < 12, "no midnight sun at 60 degrees north");
ok(typeof M.place.latitude === "number" && Number.isFinite(M.place.latitude), "the place always has a latitude");
process.exit(fails ? 1 : 0);

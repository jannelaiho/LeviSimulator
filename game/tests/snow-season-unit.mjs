import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export { meltCover, seasonAt } from "./src/season/calendar.ts";`, resolveDir: root, loader: "ts" },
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

ok(M.meltCover(1, 15) === 1 && M.meltCover(2, 20) === 1 && M.meltCover(3, 20) === 1, "midwinter is fully covered");
ok(M.meltCover(4, 25) > 0.5 && M.meltCover(4, 25) < 0.7, `late April is partly melted (${M.meltCover(4, 25).toFixed(2)})`);
ok(M.meltCover(5, 31) < 0.15, "end of May is nearly bare");
let prev = 1;
let mono = true;
for (const [mo, days] of [
  [3, 31],
  [4, 30],
  [5, 31],
])
  for (let d = 1; d <= days; d++) {
    const c = M.meltCover(mo, d);
    if (c > prev + 1e-9) mono = false;
    prev = c;
  }
ok(mono, "cover only falls from March to May");
ok(M.meltCover(11, 10) === 1 && M.meltCover(12, 1) === 1, "outside the melt window the curve is 1");
ok(Math.abs(M.meltCover(6, 1) - M.meltCover(5, 31)) < 0.05, "1 June does not jump back to winter");
ok(M.meltCover(7, 15) < 0.15 && Math.abs(M.meltCover(9, 30) - 0.3) < 0.03, "summer stays bare and regrows to the early-season cover by October");
const at = (y, mo, d) => M.seasonAt(Date.UTC(y, mo - 1, d, 10));
ok(at(2027, 11, 10).snowCover === at(2026, 11, 10).snowCover && Math.abs(at(2026, 11, 10).snowCover - 0.5) < 0.1, "early season keeps its own thin cover");
ok(at(2027, 7, 1).snowCover < 0.15 && at(2027, 7, 1).offSeason, "off-season keeps the bare melted ground");
const ids = [
  [2027, 1, 3, "nye"],
  [2026, 12, 10, "advent"],
  [2026, 12, 20, "xmas"],
  [2026, 12, 30, "nye"],
  [2027, 1, 20, "kaamos"],
  [2027, 2, 20, "skiweek"],
  [2027, 4, 10, "spring"],
  [2027, 4, 28, "vappu"],
  [2026, 11, 5, "early"],
];
ok(
  ids.every(([y, mo, d, id]) => at(y, mo, d).id === id && !at(y, mo, d).offSeason),
  "season windows come from the place pack",
);
ok(at(2027, 7, 1).id === "kaamos" && at(2027, 2, 20).crowd === 1.4, "off-season fallback and crowd table come from the place pack");

process.exit(fails ? 1 : 0);

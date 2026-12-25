import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export { onSeasonChange, seasonFrame } from "./src/season/index.ts";`, resolveDir: root, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  define: { "import.meta.env.DEV": "false" },
  write: false,
  logLevel: "silent",
});
globalThis.location = { search: "?debug&season=off" };
globalThis.window = globalThis;
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
let fails = 0;
const ok = (c, m) => {
  if (!c) fails++;
  console.log(`${c ? "ok  " : "FAIL"} ${m}`);
};

const eve = Date.parse("2026-12-24T10:00:00Z");
const told = [];
M.onSeasonChange((now) => told.push(now.christmasEve));
M.seasonFrame(eve, 1);
ok(told.length === 0, "a neutral season tells nothing");
window.__leviSeason.setDate("2026-12-24");
M.seasonFrame(eve, 1);
ok(told.length === 1 && told[0] === true, "asking for the page's own day after season=off tells the listeners, so the plans are made anew");
M.seasonFrame(eve, 1);
ok(told.length === 1, "and tells them once");
window.__leviSeason.neutral = true;
M.seasonFrame(eve, 1);
window.__leviSeason.setDate("2027-01-20");
M.seasonFrame(eve, 1);
ok(told.length === 3, "leaving the neutral season tells them also on the date it is made of");
process.exit(fails ? 1 : 0);

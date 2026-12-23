import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/menu/todayLines.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { onTodayLines, addTodayLine, todayTexts, goalsLine, goalsNow } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const run = (n, over = {}) => ({ n, kept: false, forgiven: false, ...over });
check(goalsLine({ known: false, done: 0, of: 3, streak: run(0) }) === null, "a first visit has no goals line");
check(goalsLine({ known: true, done: 0, of: 3, streak: run(0) }) === "Three new goals today", "a new day offers three goals");
check(goalsLine({ known: true, done: 0, of: 3, streak: run(4) }) === "Three new goals today · keep your 4-day streak", "a running streak is worth keeping");
check(
  goalsLine({ known: true, done: 0, of: 3, streak: run(4, { forgiven: true }) }) === "Three new goals today · yesterday is forgiven, keep your 4-day streak",
  "a forgiven day is told",
);
check(
  goalsLine({ known: true, done: 1, of: 3, streak: run(5, { kept: true }) }) === "1 of 3 goals done today · 5-day streak",
  "a streak kept by the run is not begged for",
);
check(goalsLine({ known: true, done: 1, of: 3, streak: run(0) }) === "1 of 3 goals done today", "progress is counted");
check(goalsLine({ known: true, done: 3, of: 3, streak: run(5, { kept: true }) }) === "Today's goals done · 5-day streak", "a finished day says so");

check(
  goalsLine({ known: true, done: 3, of: 3, streak: run(5) }) === "Today's goals done · play today to keep your 5-day streak",
  "another character still has to play",
);

const day = (n, done) => ({ top: 50, cur: { day: n, done } });
const said = (data, streak = 0) => goalsLine(goalsNow(data, 100, run(streak)));
check(said(day(100, [true, false, true])) === "2 of 3 goals done today", "today's record is counted");
check(said(day(99, [true, true, true]), 4) === "Three new goals today · keep your 4-day streak", "yesterday's finished goals are not today's");
check(said({ top: 50, cur: null }) === "Three new goals today", "a returning player with no record gets new goals");
check(said({ top: 0, cur: null }) === null, "a player who never played has no line");

let redraws = 0;
onTodayLines(() => redraws++);
const off = addTodayLine({ id: "b", order: 20, text: () => "second" });
addTodayLine({ id: "a", order: 10, text: () => "first" });
addTodayLine({ id: "none", order: 5, text: () => null });
check(todayTexts().join() === "first,second", "lines come in order and empty ones are left out");
const warn = console.warn;
console.warn = () => {};
addTodayLine({
  id: "bad",
  order: 1,
  text: () => {
    throw new Error("x");
  },
});
check(todayTexts().join() === "first,second", "a line that throws does not take the others with it");
console.warn = warn;
check(todayTexts(1).join() === "first", "the menu shows no more than it has room for");
const before = redraws;
off();
check(before === 4 && redraws === 5, "the menu redraws when a line is added or removed");
check(todayTexts().join() === "first", "a removed line is gone");
process.exit(failures ? 1 : 0);

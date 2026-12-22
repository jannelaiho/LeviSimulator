import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/menu/todayLines.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { onTodayLines, addTodayLine, todayTexts, goalsLine } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

check(goalsLine({ known: false, done: 0, of: 3, streak: 0 }) === null, "a first visit has no goals line");
check(goalsLine({ known: true, done: 0, of: 3, streak: 0 }) === "Three new goals today", "a new day offers three goals");
check(goalsLine({ known: true, done: 0, of: 3, streak: 4 }) === "Three new goals today · keep your 4 day streak", "a running streak is worth keeping");
check(goalsLine({ known: true, done: 1, of: 3, streak: 0 }) === "1 of 3 goals done today", "progress is counted");
check(goalsLine({ known: true, done: 3, of: 3, streak: 5 }) === "Today's goals done · 5 day streak", "a finished day says so");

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

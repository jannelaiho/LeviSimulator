import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/quests/stepMark.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { StepMark } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) failed++;
};

const text = { ".qt-t": "", ".qt-s": "" };
let marked = false;
let since = "";
let ended;
const el = {
  addEventListener: (_, f) => (ended = f),
  querySelector: (part) => (text[part] ? { textContent: text[part] } : null),
  classList: { add: () => (marked = true), remove: () => (marked = false) },
  style: { setProperty: (_, v) => (since = v) },
};
const mark = new StepMark(el);
const show = (title, step, now) => {
  text[".qt-t"] = title;
  text[".qt-s"] = step;
  mark.check(now);
  return marked;
};

ok(show("Wood run", "Carry 3 logs", 5000) && since === "0ms", "a new task is written in");
ok(show("Wood run", "Carry 2 logs", 5250) && since === "-250ms", "a counter on the way goes on from there, not from the start");
ok(!show("Wood run", "Carry 1 logs", 6400), "and the line is an ordinary one once its time is up, however often it is made anew");
ok(show("Wood run", "Back to Veikko", 9000) && since === "0ms", "the next step is written in");
ended();
ok(!show("Wood run", "Back to Veikko", 9300), "a line that has ended stays an ordinary one");
ok(!show("", "", 12000), "no task, nothing to write");
ok(!show("Wood run", "Back to Veikko", 15000), "the same step after a look at the map is not news");

process.exit(failed ? 1 : 0);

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
let ended;
const el = {
  addEventListener: (_, f) => (ended = f),
  querySelector: (part) => (text[part] ? { textContent: text[part] } : null),
  classList: { toggle: (_, on) => (marked = on), remove: () => (marked = false) },
};
const mark = new StepMark(el);
const show = (title, step) => {
  text[".qt-t"] = title;
  text[".qt-s"] = step;
  mark.check();
  return marked;
};

ok(show("Wood run", "Carry 3 logs"), "a new task is written in");
ended();
ok(!marked, "and is an ordinary line afterwards");
ok(!show("Wood run", "Carry 2 logs"), "a counter in the step does not write it again");
ok(show("Wood run", "Back to Veikko"), "the next step is written in");
ok(!show("", ""), "no task, nothing to write");

process.exit(failed ? 1 : 0);

import fs from "node:fs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/ui/hudQuiet.ts"; export * from "./src/ui/toastQueue.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { isMoving, TaskFold, TASK_OPEN_MS, nextAt } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (good, what) => {
  console.log(`${good ? "PASS" : "FAIL"} ${what}`);
  if (!good) failed++;
};

ok(!isMoving(false, 0) && !isMoving(false, 2) && isMoving(false, 3), "a vehicle counts as moving from a brisk walk up");
ok(isMoving(true, 2) && !isMoving(true, 0.5), "once moving it stays so until it nearly stands, so buttons do not blink");
ok(isMoving(false, -3), "reversing is moving too");

const fold = new TaskFold();
const after = (task, now) => {
  fold.read(task, now);
  return fold.isOpen(now);
};
ok(!after("", 0), "no task, nothing opens");
ok(after("Skis|Rent skis, 120 m|", 1000), "a new task opens in full");
ok(!after("Skis|Rent skis, 90 m|", 1000 + TASK_OPEN_MS), "it folds after a while, and a distance counting down does not open it");
ok(after("Skis|Buy a pass, 90 m|", 20_000), "it opens again when the task moves on");
ok(!after("Skis|Buy a pass, 90 m|", 40_000), "and folds again");
fold.open(50_000);
ok(after("Skis|Buy a pass, 90 m|", 50_100), "a tap opens it");
ok(!after("", 60_000), "a finished task opens nothing");

const queue = [{ after: true }, { life: 2000 }];
ok(nextAt(queue, true) === 1, "while driving an achievement waits and other messages pass it");
ok(nextAt([{ after: true }], true) === -1 && nextAt([{ after: true }], false) === 0, "it shows once the vehicle is slow");

const asks = (css) => {
  const found = [];
  for (let at = css.indexOf(":has("); at >= 0; at = css.indexOf(":has(", at + 1)) {
    let depth = 0;
    let end = at + 4;
    do {
      if (css[end] === "(") depth++;
      else if (css[end] === ")") depth--;
      end++;
    } while (depth && end < css.length);
    found.push(css.slice(at, end));
  }
  return found;
};
const withConstants = (text) => {
  const known = new Map([...text.matchAll(/^(?:export )?const (\w+)(?:: string)? = (["'`])(.*?)\2;/gms)].map((m) => [m[1], m[3]]));
  return text.replace(/\$\{(\w+)\}/g, (all, name) => known.get(name) ?? all);
};
const askStyle = (css) => asks(withConstants(css)).filter((rule) => rule.includes("[style"));
ok(
  askStyle(['const W = `:is(.a,.b):not([style*="none"])`;', "const CSS = S`.p:not(:has($", "{W})){} .q:has(.r){}`;"].join("\n").replace("$\n", "$")).length ===
    1,
  "a style in :has() is found, also behind a constant",
);
const sheets = fs.globSync("src/**/*.{css,ts}");
const slow = sheets.filter((file) => askStyle(fs.readFileSync(file, "utf8")).length);
ok(sheets.length > 100 && !slow.length, `no rule asks :has() about a style, which is checked again at every style change (${slow.join(", ") || "none"})`);

if (failed) process.exit(1);
console.log("ALL OK");

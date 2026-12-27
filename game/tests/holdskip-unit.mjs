import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/cutscene/holdSkip.ts";`, resolveDir: process.cwd(), loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { HoldSkip, HOLD_SKIP_S } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const el = () => ({ style: {}, classList: { toggle() {} }, querySelector: () => ({ style: {} }), remove() {} });
globalThis.document = { getElementById: () => ({}), createElement: el };
let now = 5000;
performance.now = () => now;

const STEP_MAX_S = 0.1;
/** Holds from the start at one picture every `gap` seconds; the seconds until the film is skipped. */
const heldFor = (gap, paused = false) => {
  let skipped = false;
  const hold = new HoldSkip({ append() {} }, () => (skipped = true));
  hold.down();
  let s = 0;
  while (!skipped && s < 20) {
    s += gap;
    now += gap * 1000;
    hold.frame(paused ? 0 : Math.min(STEP_MAX_S, gap));
  }
  return s;
};

const smooth = heldFor(1 / 60);
ok(Math.abs(smooth - HOLD_SKIP_S) < 0.03, `at 60 pictures a second a hold takes ${HOLD_SKIP_S} s (${smooth.toFixed(2)})`);
const slow = heldFor(0.25);
ok(slow <= HOLD_SKIP_S + 0.25, `at 4 pictures a second it takes at most one picture longer (${slow.toFixed(2)})`);
const crawl = heldFor(0.6);
ok(crawl < 1.9, `at 0.6 s a picture a film can still be skipped in a few seconds (${crawl.toFixed(2)})`);
ok(heldFor(0.25, true) >= 20, "a hold does not count while the film is paused");

{
  let skipped = false;
  const hold = new HoldSkip({ append() {} }, () => (skipped = true));
  hold.down();
  now += 4000;
  hold.frame(STEP_MAX_S);
  hold.up();
  ok(!skipped, "a tap during a stutter of 4 s does not skip");
  now += 4000;
  hold.down();
  for (let i = 0; i < 8; i++, now += 100) hold.frame(STEP_MAX_S);
  ok(!skipped, "the time between two presses does not count");
}
{
  let skipped = false;
  const hold = new HoldSkip({ append() {} }, () => (skipped = true));
  hold.down();
  now += 4000;
  hold.frame(0);
  for (let i = 0; i < 8; i++) {
    now += 100;
    hold.frame(STEP_MAX_S);
  }
  ok(!skipped, "a pause does not count once the film goes on");
}

if (failed) process.exit(1);
console.log("holdskip-unit: ok");

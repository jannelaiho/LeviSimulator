import { build } from "./helpers/build.mjs";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `export * from "./src/render/adaptiveQuiet.ts"; export * from "./src/render/frameCap.ts";`,
    resolveDir: ROOT,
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

const run = (q, seconds, workMsPerFrame) => {
  for (let t = 0; t < seconds * 1000; t += 1000 / 60) q.sample(1000 / 60, workMsPerFrame);
};

let q = new M.AdaptiveQuiet();
run(q, 25, 6);
ok(q.step === 0, "no step in the first half minute of heavy load");
run(q, 10, 6);
ok(q.step === 1, "the light early step comes after about half a minute");
run(q, 55, 6);
ok(q.step === 1, "the render scale step waits another minute");
run(q, 10, 6);
ok(q.step === 2, "second step after about a minute and a half in all");
run(q, 500, 6);
ok(q.step === M.QUIET_STEPS, "it stops at the last step");

q = new M.AdaptiveQuiet();
run(q, 1200, 2);
ok(q.step === 0, "light load never steps down");

q = new M.AdaptiveQuiet();
for (let i = 0; i < 20; i++) {
  run(q, 20, 6);
  run(q, 60, 2);
}
ok(q.step === 0, "heavy load that keeps easing does not step down");

q = new M.AdaptiveQuiet();
for (let i = 0; i < 40; i++) {
  run(q, 8, 6);
  q.pause();
}
ok(q.step === 0 && q.windowMs === 0, "pausing drops a partial window");

q = new M.AdaptiveQuiet();
q.setEnabled(false);
run(q, 600, 8);
ok(q.step === 0 && new M.AdaptiveQuiet().enabled === false, "off stays off and is saved");
q.setEnabled(true);

q = new M.AdaptiveQuiet();
const seen = [];
q.onChange((s) => seen.push(s));
run(q, 35, 6);
q.reset();
ok(seen.join() === "1,0" && q.step === 0, "reset restores and tells listeners");

ok(
  M.quietDpr(1.5, 1) === 1.5 && Math.abs(M.quietDpr(1.5, 2) - 1.15) < 1e-9 && Math.abs(M.quietDpr(1.5, 3) - 1.15) < 1e-9,
  "the early step leaves the render scale; step 2 trims it",
);
ok(M.quietDpr(1.5, 4) === 1 && M.quietDpr(1, 2) === 1, "the last step is a render scale of 1, never below");
ok(M.quietFps(60, 1) === 40 && M.quietFps(0, 2) === 40 && M.quietFps(30, 1) === 30, "early steps cap at 40 fps");
ok(M.quietFps(60, 1, false) === 60, "a 60 Hz display is left alone by the early steps");
ok(M.capFastFps(60, 8.3, true) === 40 && M.capFastFps(0, 8.3, true) === 40, "a fast screen is held at 40 fps from the start");
ok(M.capFastFps(30, 8.3, true) === 30 && M.capFastFps(60, 16.7, true) === 60, "30 fps and 60 Hz screens are untouched");
ok(M.capFastFps(60, 8.3, false) === 60, "turning the cap off restores the old rate");
const fc = new M.FrameCap();
fc.due(1000, 40);
ok(fc.timesWork, "the frame-time probe still runs under the 40 fps cap");
fc.due(2000, 30);
ok(!fc.timesWork, "the probe stays off at 30 fps");
ok(M.quietFps(60, 3) === 30 && M.quietFps(0, 3) === 30 && M.quietFps(60, 0) === 60, "step 3 drops to 30 fps");

const cap = new M.FrameCap();
ok(cap.limit(false) === 60, "no step leaves the limit alone");

process.exit(bad ? 1 : 0);

import { build } from "esbuild";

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
run(q, 55, 6);
ok(q.step === 0, "no step before a minute of heavy load");
run(q, 10, 6);
ok(q.step === 1, "a step after a minute of heavy load");
run(q, 85, 6);
ok(q.step === 1, "the 30 fps step waits another minute and a half");
run(q, 10, 6);
ok(q.step === 2, "second step at about two and a half minutes in all");
run(q, 400, 6);
ok(q.step === M.QUIET_STEPS, "it stops at the last step");

q = new M.AdaptiveQuiet();
run(q, 1200, 2);
ok(q.step === 0, "light load never steps down");

q = new M.AdaptiveQuiet();
for (let i = 0; i < 20; i++) {
  run(q, 40, 6);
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
run(q, 70, 6);
q.reset();
ok(seen.join() === "1,0" && q.step === 0, "reset restores and tells listeners");

ok(M.quietDpr(1.5, 0) === 1.5 && Math.abs(M.quietDpr(1.5, 1) - 1.15) < 1e-9 && Math.abs(M.quietDpr(1.5, 2) - 1.15) < 1e-9, "step 1 trims the render scale");
ok(M.quietDpr(1.5, 3) === 1 && M.quietDpr(1, 1) === 1, "the last step is a render scale of 1, never below");
ok(M.quietFps(60, 1) === 60 && M.quietFps(60, 2) === 30 && M.quietFps(0, 2) === 60 && M.quietFps(30, 3) === 30, "step 2 lowers the frame rate one notch");

const cap = new M.FrameCap();
ok(cap.limit(false) === 60, "no step leaves the limit alone");

process.exit(bad ? 1 : 0);

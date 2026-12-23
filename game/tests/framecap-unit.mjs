import { build } from "./helpers/build.mjs";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export * from "./src/render/frameCap.ts";`, resolveDir: ROOT, loader: "ts" },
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

const drawsPerSecond = (hz, limit, jitter = 0.3) => {
  const cap = new M.FrameCap();
  let n = 0;
  let seed = 1;
  for (let i = 0; i < hz * 10; i++) {
    seed = (seed * 16807) % 2147483647;
    const t = (i * 1000) / hz + (seed / 2147483647 - 0.5) * 2 * jitter;
    if (cap.due(t, limit)) n++;
  }
  return n / 10;
};
const near = (v, want, m) => ok(Math.abs(v - want) <= 1, `${m}: ${v} a second`);

ok(M.readFpsSetting() === 60, "the default limit is 60 fps");
near(drawsPerSecond(120, 60), 60, "60 fps on a 120 Hz display");
near(drawsPerSecond(144, 60), 60, "60 fps on a 144 Hz display");
near(drawsPerSecond(60, 60), 60, "60 fps on a 60 Hz display");
near(drawsPerSecond(60.3, 60), 60.3, "a 60.3 Hz display draws every frame at a 60 fps limit");
near(drawsPerSecond(120, 30), 30, "30 fps on a 120 Hz display");
near(drawsPerSecond(60, 30), 30, "30 fps on a 60 Hz display");
near(drawsPerSecond(120, 0), 120, "no limit draws every display frame");

const cap = new M.FrameCap();
ok(cap.limit(false) === 60 && cap.limit(true) === 30, "a menu or the title screen draws at the quiet rate");
cap.set(0);
ok(cap.limit(false) === 0 && cap.limit(true) === 30, "screen rate still drops to the quiet rate in menus");
ok(new M.FrameCap().fps === 0, "the choice is saved");
cap.set(30);
ok(cap.limit(false) === 30, "30 fps applies while playing");
store.set("levisim.fps", "999");
ok(M.readFpsSetting() === 60, "an unknown saved value falls back to 60");

// a stall (a long frame) must not be followed by a burst of catch-up draws
const s = new M.FrameCap();
let t = 0;
s.due(t, 60);
t += 500;
s.due(t, 60);
let burst = 0;
for (let i = 1; i <= 6; i++) if (s.due(t + i * (1000 / 120), 60)) burst++;
ok(burst === 3, `after a stall it keeps the rate (${burst} draws in 6 frames at 120 Hz)`);

const c = new M.FrameCap();
let drawn = 0;
for (let i = 0; i < 600; i++) if (c.coveredDue(1000 + i * (1000 / 60))) drawn++;
ok(drawn === 20, `behind the map the world draws twice a second (${drawn} draws in 10 s)`);
ok(c.coveredDue(500) === true, "a clock that jumps back draws again");

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);

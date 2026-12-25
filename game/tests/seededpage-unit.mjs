import { installSeed, separateIds } from "./e2e/helpers/seededPage.mjs";
import { build } from "./helpers/build.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const STEP = 1000 / 60;
let real = 5;
function page(seed, options) {
  let native = [];
  const clicks = [];
  const waiting = new Map();
  let set = 0;
  const nativeTimer = (fn, ms) => {
    waiting.set(++set, { fn, ms });
    return set;
  };
  const win = {
    Math: Object.create(Math),
    Date,
    performance: { now: () => real },
    requestAnimationFrame: (fn) => native.push(fn),
    setTimeout: nativeTimer,
    setInterval: nativeTimer,
    clearTimeout: (n) => waiting.delete(n),
    addEventListener: (type, fn) => type === "click" && clicks.push(fn),
    reportError: (e) => win.errors.push(e.message),
    errors: [],
    AudioContext: class {},
    CompressionStream: class {},
  };
  installSeed(win, { seed, stepMs: STEP, date: "2026-01-15T12:00:00+02:00", ...options });
  return {
    win,
    waiting,
    click: () => clicks.forEach((f) => f()),
    tick(n = 1) {
      for (let i = 0; i < n; i++) {
        const due = native;
        native = [];
        for (const fn of due) fn(0);
      }
    },
  };
}
const rolls = (win, n = 5) => Array.from({ length: n }, () => win.Math.random()).join();

const a = page(1);
const b = page(1);
const first = rolls(a.win);
ok(first === rolls(b.win), "the same seed gives the same random numbers");
ok(first !== rolls(page(2).win), "another seed gives others");
ok(a.win.__seed.skiers === 1 && page(2).win.__seed.skiers === 2, "the piste skiers have a seed of their own, whatever was drawn before them");
rolls(a.win, 3);
a.click();
ok(rolls(a.win) === first, "a click starts the random numbers again");

const seen = [];
const loop = (t) => {
  seen.push(t);
  a.win.requestAnimationFrame(loop);
};
a.win.requestAnimationFrame(loop);
a.tick(3);
ok(seen.length === 3, "frames run while the game loads");
a.win.__levi = {};
a.tick(5);
ok(seen.length === 3, "and stop once it has loaded");

ok(a.win.__seed.standsStill(), "a loaded page says that it stands still");
let done = false;
const run = a.win.__seed.run(4).then(() => (done = true));
ok(!a.win.__seed.standsStill(), "and that it runs while frames are asked for");
a.tick(10);
await run;
ok(a.win.__seed.standsStill(), "and that it stands again after them");
ok(done && seen.length === 7, `run(4) gives four frames however many the browser draws (${seen.length - 3})`);
ok(
  seen.every((t, i) => Math.abs(t - (i + 1) * STEP) < 1e-6),
  "each frame is one fixed step later",
);

const day = a.win.Date.now();
ok(day === new Date("2026-01-15T12:00:00+02:00").getTime() && new a.win.Date().getTime() === day, "the date stands still until the restart");
a.win.__seed.restart(600_000);
ok(a.win.performance.now() === 600_000 && rolls(a.win) === first, "the restart sets the clock and the random numbers");
void a.win.__seed.run(60);
a.tick(61);
ok(Math.abs(a.win.Date.now() - day - 1000) < 1, "after it the date follows the frames");
let threw = false;
try {
  a.win.__seed.restart(1);
} catch {
  threw = true;
}
ok(threw, "the clock cannot be set back");

const fired = [];
const now = a.win.performance.now();
a.win.setTimeout((x) => fired.push(x), 50, "late");
a.win.setTimeout((x) => fired.push(x), 20, "early");
a.win.clearTimeout(a.win.setTimeout(() => fired.push("cancelled"), 20));
const every = a.win.setInterval(() => fired.push("tick"), 100);
ok(fired.length === 0, "timers wait while the frames are held");
void a.win.__seed.run(14);
a.tick(15);
ok(fired.join() === "early,late,tick,tick", `they fire in order on the page clock (${fired.join()} after ${Math.round(a.win.performance.now() - now)} ms)`);
a.win.clearInterval(every);

let frames = 0;
const count = () => {
  frames++;
  a.win.requestAnimationFrame(count);
};
a.win.requestAnimationFrame(count);
const waited = a.win.__seed.during(new Promise((res) => a.win.setTimeout(() => res("in"), 60)));
for (let i = 0; i < 20; i++) {
  a.tick();
  await new Promise((res) => setImmediate(res));
}
ok((await waited) === "in" && frames === 4, `frames run only while a promise is pending (${frames})`);

const c = page(1);
let ran = 0;
const second = { id: 0 };
c.win.requestAnimationFrame(() => {
  c.win.cancelAnimationFrame(second.id);
  throw new Error("boom");
});
second.id = c.win.requestAnimationFrame(() => ran++);
c.win.requestAnimationFrame(() => (ran += 10));
c.tick();
ok(ran === 10 && c.win.errors.join() === "boom", "a cancelled frame is skipped, and one that throws is reported and does not stop the rest");

for (const minify of [false, true]) {
  const bundle = await build({
    stdin: { contents: 'export { MeshBasicMaterial } from "three";', resolveDir: import.meta.dirname },
    bundle: true,
    write: false,
    format: "iife",
    globalName: "three",
    minify,
  });
  const make = new Function("Math", `${separateIds(bundle.outputFiles[0].text)};return () => new three.MeshBasicMaterial().uuid`);
  const kind = minify ? "minified" : "readable";
  const d = page(1);
  const makeOne = make(d.win.Math);
  const uuids = Array.from({ length: 100 }, makeOne);
  ok(rolls(d.win) === first && d.win.__seed.idsDrawn(), `objects made by ${kind} three.js leave the other random numbers alone`);
  d.win.__seed.reseed();
  uuids.push(makeOne());
  ok(new Set(uuids).size === uuids.length, `their ids stay apart after the random numbers start again (${kind})`);
  ok(make(Object.create(Math))().length === 36, `ids work without the seed, as in a worker (${kind})`);
}
const e = page(1);
const rang = [];
const ring = (name) => () => rang.push(name);
e.win.setTimeout(ring("over"), 10);
[...e.waiting.values()].find((t) => t.ms === 10).fn();
e.win.setTimeout(ring("toast"), 100);
const beat = e.win.setInterval(ring("beat"), 60);
e.win.clearTimeout(e.win.setTimeout(ring("cancelled"), 20));
ok(rang.join() === "over" && e.waiting.size === 3, "before the trip timers keep the browser's clock");
e.win.__seed.restart(1000);
ok(e.waiting.size === 1, "the trip takes over the timers that still wait");
void e.win.__seed.run(8);
e.tick(9);
ok(rang.join() === "over,beat,toast,beat", `and each waits its whole time again on the page clock (${rang.join()})`);
e.win.clearInterval(beat);
void e.win.__seed.run(8);
e.tick(9);
ok(rang.length === 4, "one of them can still be stopped");

const starts = ({ win }) => {
  try {
    return !!new win.AudioContext();
  } catch {
    return false;
  }
};
ok(starts(page(1)) && !starts(page(1, { silent: true })), "sound starts, but not in a page for pictures");
ok(page(1).win.CompressionStream === undefined, "the game makes no backup, which would end in real time");
ok(!page(1).win.__seed.idsDrawn(), "a page that made no ids says so");

const timed = page(1);
timed.win.requestAnimationFrame(() => (real += 7));
timed.tick();
real += 100;
timed.tick(3);
ok(timed.win.__seed.busyMs === 7, `the script time counts what the frames took, not the time between them (${timed.win.__seed.busyMs})`);

process.exit(bad ? 1 : 0);

import { installSeed } from "./e2e/helpers/seededPage.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const STEP = 1000 / 60;
function page(seed) {
  let native = [];
  const clicks = [];
  const win = {
    Math: Object.create(Math),
    Date,
    performance: { now: () => 5 },
    requestAnimationFrame: (fn) => native.push(fn),
    addEventListener: (type, fn) => type === "click" && clicks.push(fn),
    reportError: (e) => win.errors.push(e.message),
    errors: [],
  };
  installSeed(win, { seed, stepMs: STEP, date: "2026-01-15T12:00:00+02:00" });
  return {
    win,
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

let done = false;
const run = a.win.__seed.run(4).then(() => (done = true));
a.tick(10);
await run;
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

process.exit(bad ? 1 : 0);

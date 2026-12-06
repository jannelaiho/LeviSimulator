// Shared world clock: two online clients agree on the time of day, skips (dance, sauna, nap, blackout, taxi)
// are no-ops online, the day counter follows the world; an offline client still skips.
import { chromium } from "playwright";
import { GPU_ARGS, SLACK, sleep, check, finish, needRealTime, shot, watchErrors, checkNoErrors, boot, sharedClock } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });

async function player(offline) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  const page = watchErrors(await ctx.newPage());
  if (offline) await page.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(page);
  if (!offline) await sharedClock(page);
  // in-page poll: resolves with pred()'s truthy value, or its last (falsy) value after `ms`
  await page.evaluate((slack) => {
    window.__w = (pred, ms = 8000) =>
      new Promise((res) => {
        const t0 = performance.now();
        const f = () => {
          const v = pred();
          if (v || performance.now() - t0 > ms * slack) res(v);
          else setTimeout(f, 15);
        };
        f();
      });
  }, SLACK);
  return page;
}
const info = (P) =>
  P.evaluate(() => {
    const s = window.__levi.state;
    const hud = document.querySelector(".hud-clock")?.textContent ?? "";
    return { t: s.time, tod: s.time % 1440, day: Math.floor(s.time / 1440) + 1, shared: !!s.clockShared, hud, st: { ...s.stats } };
  });
const todDiff = (a, b) => {
  const d = Math.abs(a - b) % 1440;
  return Math.min(d, 1440 - d);
};

// ---- two clients, joined at different moments (B's socket opens >= 3 s after A's); the offline client C
//      boots alongside and is used at the end
const Cp = player(true);
Cp.catch(() => {});
const Ap = player(false);
Ap.catch(() => {});
await sleep(3000);
const B = await player(false);
const A = await Ap;
await needRealTime(browser, [A, B], "clock");
const a0 = await info(A);
console.log("A after join", a0.hud, a0.shared);
const [a1, b1] = await Promise.all([info(A), info(B)]);
console.log("A", a1.hud, "B", b1.hud);
check(a1.shared && b1.shared, "both clients shared clock");
check(todDiff(a1.tod, b1.tod) < 1, `same time of day (diff ${todDiff(a1.tod, b1.tod).toFixed(2)} min)`);
await sleep(1000); // sky blend after the join jump (screenshots only)
const sky = await Promise.all(
  [A, B].map((P) => P.evaluate(() => window.__levi.scene.background?.getHexString?.() ?? window.__levi.scene.fog?.color?.getHexString?.())),
);
console.log("sky colours", sky);
await Promise.all([shot(A, "A_sky"), shot(B, "B_sky")]);

// ---- A dances, karaokes, saunas, avanto, sleeps (as if inside): no jumps
const r = await A.evaluate(async () => {
  const L = window.__levi,
    s = L.state;
  const t0 = s.time,
    r0 = performance.now();
  const mode = s.player.mode;
  s.stats.intox = 40;
  s.stats.energy = 30;
  s.stats.warmth = 40;
  const fun0 = s.stats.fun;
  s.player.mode = "inside";
  for (const a of ["dance", "karaoke", "sauna", "avanto"]) L.commands.push({ type: "act", action: a });
  const done = await window.__w(() => L.commands.length === 0 && s.stats.fun > fun0); // all four are handled in one sim step
  const mid = { done: !!done, dt: s.time - t0, real: (performance.now() - r0) / 1000, fun: s.stats.fun - fun0 };
  const e0 = s.stats.energy,
    t1 = s.time,
    r1 = performance.now();
  L.commands.push({ type: "act", action: "sleep" });
  const slept = await window.__w(() => L.commands.length === 0 && s.stats.warmth === 100);
  const after = {
    done: !!slept,
    dt: s.time - t1,
    real: (performance.now() - r1) / 1000,
    intox: s.stats.intox,
    hangover: s.stats.hangover,
    energy: s.stats.energy,
    e0,
    warmth: s.stats.warmth,
    line: s.venueLine,
  };
  s.player.mode = mode;
  return { mid, after, toasts: [...document.querySelectorAll(".toast, .toasts > *")].map((e) => e.textContent).slice(-3) };
});
console.log("acts", JSON.stringify(r));
// online the world moves 1 game minute per real second: "no jump" = no more than the real time that passed (+1)
check(
  r.mid.done && r.mid.dt < r.mid.real + 1 && r.mid.fun > 0,
  `dance/karaoke/sauna/avanto: +${r.mid.dt.toFixed(2)} min in ${r.mid.real.toFixed(2)} s, fun +${r.mid.fun.toFixed(1)}`,
);
check(
  r.after.done && r.after.dt < r.after.real + 1 && r.after.intox < 40 && r.after.warmth === 100,
  `nap: +${r.after.dt.toFixed(2)} min in ${r.after.real.toFixed(2)} s, intox ${r.after.intox.toFixed(1)}, hangover ${r.after.hangover.toFixed(1)}`,
);
const [a2, b2] = await Promise.all([info(A), info(B)]);
check(todDiff(a2.tod, b2.tod) < 1, `still in sync after acts (A ${a2.hud} B ${b2.hud})`);

// ---- blackout on A: runs its whole sequence (fade, wake somewhere, fade in) without skipping hours
const bo = await A.evaluate(async () => {
  const s = window.__levi.state;
  const t0 = s.time,
    r0 = performance.now(),
    x0 = s.player.x;
  s.stats.intox = 95;
  const started = await window.__w(() => !!s.blackout, 5000);
  const over = await window.__w(() => !s.blackout && s.stats.intox <= 70, 20000);
  return { started: !!started, over: !!over, dt: s.time - t0, real: (performance.now() - r0) / 1000, moved: Math.abs(s.player.x - x0), intox: s.stats.intox };
});
console.log("blackout", bo);
check(
  bo.started && bo.over && bo.dt < bo.real + 2 && bo.intox <= 70,
  `blackout: +${bo.dt.toFixed(1)} min over ${bo.real.toFixed(1)} s real, intox ${bo.intox.toFixed(0)}`,
);

// ---- taxi on A (straight to drop-off: the skip path)
const tx = await A.evaluate(async () => {
  const L = window.__levi,
    s = L.state,
    p = s.player;
  const t0 = s.time,
    r0 = performance.now(),
    x0 = p.x;
  s.drive = s.drive ?? {};
  // let the sim create its drive state, then fake a ride mid-way (fully faded)
  L.commands.push({ type: "drive", cmd: { a: "callTaxi", name: "Test", x: p.x + 800, z: p.z } });
  await window.__w(() => !!s.drive?.taxi, 5000);
  const d = s.drive;
  if (!d?.taxi) return { err: "no taxi", mode: p.mode, toasts: [...document.querySelectorAll(".toast")].map((e) => e.textContent).slice(-2) };
  d.taxi.phase = "riding";
  d.taxi.arrive = false;
  d.taxi.t = 2.1;
  d.taxi.x = p.x;
  d.taxi.z = p.z;
  p.mode = "drive";
  d.current = -1;
  const out = await window.__w(() => p.mode === "walk", 10000); // dropped off at the destination
  return { out: !!out, dt: s.time - t0, real: (performance.now() - r0) / 1000, mode: p.mode, dx: p.x - x0 };
});
console.log("taxi", tx);
check(
  !tx.err && tx.out && tx.dx > 500 && tx.dt < tx.real + 2,
  `taxi: dropped off ${Math.round(tx.dx ?? 0)} m away, +${(tx.dt ?? -1).toFixed?.(2)} min in ${(tx.real ?? -1).toFixed?.(2)} s`,
);

// ---- day rollover: fast-forward the world on A to 23:58, then let it pass midnight
// (fix3) the lead before midnight scales with the suite's slack (2 s x SLACK: 8 s here, 32 s on CI): on a busy or
// software-rendered machine the jump can take longer than a fixed 2 s to show, and then midnight was missed (1 → 0 → 1)
const dd = await A.evaluate(async (slack) => {
  const s = window.__levi.state,
    c = window.__leviClock;
  const day = () => Math.floor(s.time / 1440) + 1;
  const lead = Math.max(2, Math.round(2 * slack)); // real seconds (= world minutes) before midnight
  // world minutes forward to 23:58 (or earlier); online the clock reads a jump of more than 23 h forward as a small
  // step back (src/net/worldClock.ts, MAX_BACK): from just after midnight the jump went back to the day before, and
  // the day counter fell to 0. Half a day forward first, and the rest from there.
  const ahead = () => (((1440 - lead - (s.time % 1440)) % 1440) + 1440) % 1440;
  const hop = ahead() > 1440 - 120;
  if (hop) {
    c.debugOffsetMs += 720 * 1000;
    await window.__w(() => ahead() <= 1440 - 120, 5000);
  }
  const d0 = day();
  c.debugOffsetMs += ahead() * 1000; // world → 23:58 or earlier
  const d1 = await window.__w(() => (s.time % 1440 >= 1440 - lead - 3 ? day() : 0), 5000); // the jump arrived, still before midnight
  const d2 = await window.__w(() => (day() > d1 && s.lastDay === day() ? day() : 0), 10000 + (lead * 1000) / slack);
  return { d0, d1, d2, lead, hop, lastDay: s.lastDay, hud: document.querySelector(".hud-clock")?.textContent };
}, SLACK);
console.log("day", dd);
check(dd.d1 > 0 && dd.d2 === dd.d1 + 1 && dd.lastDay === dd.d2, `day counter advanced when the world passed midnight (${dd.d0} → ${dd.d1} → ${dd.d2})`);

// ---- offline client: skips as before
const C = await Cp;
const off = await C.evaluate(async () => {
  const L = window.__levi,
    s = L.state;
  const t0 = s.time;
  s.player.mode = "inside";
  L.commands.push({ type: "act", action: "dance" });
  await window.__w(() => L.commands.length === 0 && s.time - t0 >= 14.9, 8000);
  const dance = s.time - t0;
  L.commands.push({ type: "act", action: "sleep" });
  await window.__w(() => L.commands.length === 0 && Math.abs((s.time % 1440) - 540) < 1, 8000);
  const tod = s.time % 1440; // sampled the moment the nap landed (the offline clock keeps running after)
  s.player.mode = "walk";
  return { shared: !!s.clockShared, status: window.__leviNet?.client.status, dance, tod };
});
console.log("offline", off);
check(
  !off.shared && off.dance >= 14.9 && Math.abs(off.tod - 540) < 1,
  `offline: dance +${off.dance.toFixed(1)} min, sleep → 09:00 (time of day ${Math.floor(off.tod / 60)}:${String(Math.floor(off.tod % 60)).padStart(2, "0")})`,
);

for (const [n, P] of [
  ["A", A],
  ["B", B],
  ["C", C],
])
  checkNoErrors(n, P, /Failed to load resource/);
await finish(browser);

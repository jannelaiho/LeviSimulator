// Shared happenings: two clients on different trip days get the same plan / weather / live events while
// online; offline the plan is seeded by the trip day again.
import { chromium } from "playwright";
import { GPU_ARGS, SLACK, check, finish, until, untilNode, watchErrors, checkNoErrors, boot, sharedClock, worldTo } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });

// (fix3) E2E_WORLD_AT=<minutes past midnight>: start the shared world there (one fixed debug offset for every client),
// e.g. 20 = just after world midnight, where a fresh trip-day-1 character must still see yesterday's late happenings
const AT = process.env.E2E_WORLD_AT;
const OFFSET_MS = AT ? ((((Number(AT) - (Date.now() / 1000 + 11 * 60)) % 1440) + 1440) % 1440) * 1000 : 0; // worldClock.ts: 1 min/s + WORLD_EPOCH_MIN
async function player(gate) {
  const ctx = await browser.newContext({ viewport: { width: 960, height: 540 } });
  if (AT)
    await ctx.addInitScript((ms) => {
      const t = setInterval(() => {
        if (window.__leviClock) {
          window.__leviClock.debugOffsetMs = ms;
          clearInterval(t);
        }
      }, 5);
    }, OFFSET_MS);
  const page = watchErrors(await ctx.newPage());
  if (gate)
    await page.routeWebSocket(/.*/, (ws) => {
      if (gate.blocked) ws.close();
      else ws.connectToServer();
    });
  await boot(page);
  return page;
}
const snap = (P) =>
  P.evaluate(() => {
    const L = window.__levi,
      s = L.state,
      R = L.events.rules;
    const d = Math.floor(s.time / 1440) + 1;
    const plan = R.plan(d);
    const tod = (m) => Math.round(((m % 1440) + 1440) % 1440);
    const race = plan.find((h) => h.kind === "reindeer");
    return {
      tripDay: d,
      shift: R.shift,
      shared: !!s.clockShared,
      status: window.__leviNet?.client.status,
      plan: plan.map((h) => `${h.id}@${tod(h.start)}-${tod(h.end)}`),
      // results from the shared seeds (via the same Rules API the game uses)
      weather: { snow: +window.__leviWeather?.snow.toFixed(3), cloud: +window.__leviWeather?.cloud.toFixed(3) },
      hud: document.querySelector(".hud-clock")?.textContent,
      race: race ? race.id : null,
      panel: document.querySelector(".ev-panel h3, .panel h3")?.textContent ?? null,
    };
  });
// fields / winners: evaluate the exported pure helpers through the happening objects
const results = (P) =>
  P.evaluate(() => {
    const L = window.__levi,
      s = L.state,
      R = L.events.rules;
    const plan = R.plan(Math.floor(s.time / 1440) + 1);
    // seedT is what every field/winner hashes; equal seedT => equal fields/winners/celebs
    return plan.map((h) => `${h.kind}:${h.start + (h.wofs ?? 0)}`);
  });

// ---- B: offline first, fast-forward two days by sleeping, then go online. A (always online) boots meanwhile.
const gate = { blocked: true };
const Ap = player(null);
Ap.catch(() => {});
const B = await player(gate);
const b0 = await B.evaluate(async (slack) => {
  const L = window.__levi,
    s = L.state;
  const day = () => Math.floor(s.time / 1440) + 1;
  const W = (pred, ms = 8000) =>
    new Promise((res) => {
      const t0 = performance.now();
      const f = () => {
        const v = pred();
        if (v || performance.now() - t0 > ms * slack) res(v);
        else setTimeout(f, 15);
      };
      f();
    });
  const mode = s.player.mode;
  s.player.mode = "inside";
  for (let n = 0; n < 2; n++) {
    // each sleep goes to the next 09:00 (sleep from ≥ 04:00 = next morning)
    const d = day();
    L.commands.push({ type: "act", action: "sleep" });
    await W(() => L.commands.length === 0 && day() > d);
  }
  s.player.mode = mode;
  return { day: day(), shared: !!s.clockShared, status: window.__leviNet?.client.status };
}, SLACK);
console.log("B offline after sleeping", b0);
const bOff = await snap(B);
check(
  b0.day >= 3 && !b0.shared && bOff.shift === 0 && bOff.plan[0].startsWith(`${b0.day}:`),
  `offline B: trip day ${b0.day}, plan seeded by trip day (${bOff.plan[0]})`,
);

const A = await Ap;
await sharedClock(A);
gate.blocked = false;
await B.evaluate(() => {
  const c = window.__leviNet.client;
  if (c.status !== "online") c.open?.();
});
await sharedClock(B, 90000);
// B's happenings move to the world day one frame after the clock is shared; the weather eases towards the shared one
const same = await untilNode(
  async () => {
    const [a, b] = await Promise.all([snap(A), snap(B)]);
    return a.shift !== 0 && b.shift !== 0 && Math.abs(a.weather.snow - b.weather.snow) < 0.02 && Math.abs(a.weather.cloud - b.weather.cloud) < 0.02;
  },
  15000,
  150,
);
console.log("shared state settled:", !!same);
const [a, b] = await Promise.all([snap(A), snap(B)]);
console.log("A", a.tripDay, a.shift, a.hud, "\nB", b.tripDay, b.shift, b.hud);
console.log("A plan", a.plan.join(" "));
console.log("B plan", b.plan.join(" "));
check(a.tripDay !== b.tripDay, `different trip days (A ${a.tripDay}, B ${b.tripDay})`);
check(a.tripDay + a.shift === b.tripDay + b.shift, `same world day (${a.tripDay + a.shift})`);
check(JSON.stringify(a.plan) === JSON.stringify(b.plan), "identical happenings (ids + times)");
const [ra, rb] = await Promise.all([results(A), results(B)]);
check(JSON.stringify(ra) === JSON.stringify(rb), "identical seeds (fields, winners, celeb, routes)");
// concrete results computed by each client
const res = (P) =>
  P.evaluate(() => {
    const L = window.__levi,
      s = L.state,
      R = L.events.rules;
    const now = s.time;
    return {
      storm: !!R.active(now, "storm"),
      active: R.around(now)
        .filter((h) => now >= h.start && now < h.end)
        .map((h) => h.id),
    };
  });
const [xa, xb] = await Promise.all([res(A), res(B)]);
console.log("active A", xa, "B", xb, "world", a.hud);
check(JSON.stringify(xa) === JSON.stringify(xb), "same events live right now");
check(
  Math.abs(a.weather.snow - b.weather.snow) < 0.02 && Math.abs(a.weather.cloud - b.weather.cloud) < 0.02,
  `same weather A ${JSON.stringify(a.weather)} B ${JSON.stringify(b.weather)}`,
);
for (const [n, P] of [
  ["A", A],
  ["B", B],
])
  checkNoErrors(n, P, /Failed to load resource/);
// ---- fast-forward both worlds to 14:25 (reindeer race + slalom live): same live events
await Promise.all([worldTo(A, 14 * 60 + 25), worldTo(B, 14 * 60 + 25)]);
const live = (P) =>
  P.evaluate(() => {
    const L = window.__levi,
      s = L.state,
      R = L.events.rules;
    return {
      hud: document.querySelector(".hud-clock")?.textContent,
      tod: Math.round(s.time % 1440),
      active: R.around(s.time)
        .filter((h) => s.time >= h.start && s.time < h.end)
        .map((h) => h.id),
      toasts: [...document.querySelectorAll(".toast")]
        .map((e) => e.textContent)
        .filter((x) => x.includes("📣") || x.includes("🦌"))
        .slice(-2),
    };
  });
await untilNode(
  async () => {
    const [x, y] = await Promise.all([live(A), live(B)]);
    return x.active.length > 0 && JSON.stringify(x.active) === JSON.stringify(y.active);
  },
  10000,
  150,
);
const [la, lb] = await Promise.all([live(A), live(B)]);
console.log("live A", la, "\nlive B", lb);
check(la.tod >= 865 && la.tod < 895 && lb.tod >= 865 && lb.tod < 895, `both worlds at 14:25+ (A ${la.tod} B ${lb.tod} min)`);
check(la.active.length > 0 && JSON.stringify(la.active) === JSON.stringify(lb.active), `same live events at 14:25 (${la.active.join(", ")})`);
// ---- going offline again: B's plan falls back to its trip day
gate.blocked = true;
await B.evaluate(() => window.__leviNet.client.ws?.close());
await until(B, () => window.__leviNet?.client.status !== "online" && !window.__levi.state.clockShared && window.__levi.events.rules.shift === 0, null, 30000);
const b2 = await snap(B);
check(
  b2.status !== "online" && b2.shift === 0 && b2.plan[0].startsWith(`${b2.tripDay}:`),
  `B offline again: plan back on trip day ${b2.tripDay} (${b2.plan[0]})`,
);
await finish(browser);

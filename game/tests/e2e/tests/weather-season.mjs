// (wx) (season) Two online clients agree on the weather event and the season period at the same instant:
// the live state now, then both fast-forwarded (same debug clock offset) into the next blizzard, and the
// season from the real date (no override) and from a ?date= override (New Year window).
import { chromium } from "playwright";
import { GPU_ARGS, sleep, check, finish, watchErrors, checkNoErrors, boot, sharedClock } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });

async function player(q = "") {
  const ctx = await browser.newContext({ viewport: { width: 800, height: 450 } });
  const page = watchErrors(await ctx.newPage());
  await boot(page, { query: "&lowgfx=1&season=live&wx=live" + q });
  await sharedClock(page);
  return page;
}
const snap = (P) =>
  P.evaluate(() => {
    const w = window.__leviWx.wx,
      s = window.__leviSeason.season;
    return {
      day: Math.floor(w.now / 1440) + 1,
      kind: w.kind,
      phase: w.phase,
      k: +w.k.toFixed(1),
      temp: Math.round(w.tempC),
      upper: w.upperClosed,
      today: w.today,
      tomorrow: w.tomorrow,
      season: s.id,
      date: s.dateKey,
    };
  });
const same = (a, b, keys) => keys.every((k) => a[k] === b[k]);

let A, B;
try {
  [A, B] = await Promise.all([player(), player()]);
  // 1) now, no overrides: the real date and the shared world clock
  const [a, b] = await Promise.all([snap(A), snap(B)]);
  console.log("A", JSON.stringify(a));
  console.log("B", JSON.stringify(b));
  check(
    same(a, b, ["day", "kind", "phase", "today", "tomorrow", "season", "date", "upper"]),
    `same weather + season now (day ${a.day}, ${a.kind ?? "no event"}, ${a.season} ${a.date})`,
  );
  // 2) both jump to 60 game minutes into the next blizzard (same offset on both clocks)
  const ev = await A.evaluate(() => window.__leviWx.next("blizzard"));
  check(!!ev, "a blizzard is scheduled within 400 world days");
  if (ev) {
    const shift = await A.evaluate((ev) => (ev.start + 60 - window.__leviWx.wx.now) * 1000, ev);
    await Promise.all(
      [A, B].map((P) =>
        P.evaluate((ms) => {
          window.__leviClock.debugOffsetMs += ms;
        }, shift),
      ),
    );
    await sleep(2500);
    const [a2, b2] = await Promise.all([snap(A), snap(B)]);
    console.log("A", JSON.stringify(a2));
    console.log("B", JSON.stringify(b2));
    check(
      a2.kind === "blizzard" && same(a2, b2, ["day", "kind", "phase", "upper", "today"]),
      `both in the same blizzard (day ${a2.day}, upper lifts closed: ${a2.upper})`,
    );
  }
  // 3) the same ?date= on a fresh pair: the New Year window on both
  await Promise.all([A, B].map((P) => P.evaluate(() => window.__leviSeason.setDate("2026-12-31T22:00"))));
  await sleep(1200);
  const [a3, b3] = await Promise.all([snap(A), snap(B)]);
  check(a3.season === "nye" && b3.season === "nye" && a3.date === b3.date, `date override: both ${a3.season} on ${a3.date}`);
  checkNoErrors("weather A", A);
  checkNoErrors("weather B", B);
} catch (e) {
  check(false, "weather-season threw: " + e.message);
}
await finish(browser);

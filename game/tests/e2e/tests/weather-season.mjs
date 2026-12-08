// (wx) (season) Two online clients agree on the weather event and the season period at the same instant:
// the live state now, then both fast-forwarded (same debug clock offset) into the next blizzard, and the
// season from the real date (no override) and from a ?date= override (New Year window).
import { chromium } from "playwright";
import { GPU_ARGS, sleep, check, exception, finish, watchErrors, checkNoErrors, boot, sharedClock, until } from "../lib.mjs";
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
  // the seasonal field is the only rocket quantity: the normal Gear inventory reads it and spends it through the
  // same action as E
  await A.evaluate(() => {
    window.__levi.state.seasonRockets = 2;
    window.__levi.state.player.mode = "walk";
    window.__levi.state.player.speed = 0;
    window.__levi.state.player.grounded = true;
    window.__levi.state.interior = null;
  });
  await A.keyboard.down("KeyI");
  const open = await until(A, () => window.__levi.wheels.info.open === "tabs" && window.__levi.wheels.info.focus === "gear");
  const info = await A.evaluate(() => window.__levi.wheels.info);
  const rockets = info.stacks.findIndex((s) => s.labels.includes("Light a rocket"));
  check(open && rockets >= 0, `rockets appear in Gear (${info.stacks[rockets]?.labels.join(" · ") ?? "missing"})`);
  if (rockets >= 0) await A.keyboard.press(`Digit${rockets + 1}`);
  await A.keyboard.up("KeyI");
  const spent = await until(A, () => window.__levi.state.seasonRockets === 1);
  check(!!spent, "using the rocket inventory slot spends exactly one rocket");
  const local = await A.evaluate(() => {
    const act = window.__levi.hands.cur();
    return { kind: act?.kind, vessel: act?.vessel, pocket: act?.pocket };
  });
  check(local.kind === "light" && local.vessel === 17 && local.pocket === false, "lighting queues the rocket hand action with the correct vessel");
  const held = await until(A, () => window.__levi.avatar.pose.held === 17 && window.__levi.avatar.pose.shR > 0.5);
  check(!!held, "the local avatar visibly holds the rocket in the lighting pose");
  const idA = await A.evaluate(() => window.__leviNet.selfId);
  const remote = await until(B, (id) => window.__levi.hands.remote.current(id) === "light:17", idA);
  check(!!remote, "the other player receives the rocket-light hand animation");
  checkNoErrors("weather A", A);
  checkNoErrors("weather B", B);
} catch (e) {
  await exception(e);
}
await finish(browser);

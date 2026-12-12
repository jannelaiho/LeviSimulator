// Shared road traffic (src/trafficshare, src/npc/trafficFleet.ts): two players in one room see the same cars, of the
// same type and paint, at the same places, also after one of them walks off with the real keys; and each client's
// traffic counts the other player as someone on the road to brake for.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, shot, skipFlagOff, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const fresh = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  const [P, Q] = await Promise.all([boot(await fresh(), { online: true }), boot(await fresh(), { online: true })]);
  if (!(await P.evaluate(() => !!window.__levi.trafficShare))) await skipFlagOff(browser, "traffic_share");
  check(await until(P, () => window.__leviNet.remotes.map.size > 0, null, 30000), "the two players see each other online");
  check(await until(Q, () => window.__leviNet.remotes.map.size > 0, null, 30000), "both ways");
  check(await until(P, () => window.__leviNet.remotes.clockKnown(), null, 10000), "the first player has the server clock");
  check(await until(Q, () => window.__leviNet.remotes.clockKnown(), null, 10000), "the second player has the server clock");

  // the same midday on both (traffic is thin at night): one world-clock jump for both, from the first player's clock
  const jump = await P.evaluate(() => {
    const now = window.__leviNet.remotes.serverNow() / 1000 + 11 * 60;
    return Math.round(((((12 * 60 - now) % 1440) + 1440) % 1440) * 1000);
  });
  await Promise.all([P, Q].map((page) => page.evaluate((ms) => (window.__leviClock.debugOffsetMs = ms), jump)));
  check(await until(P, () => Math.abs((window.__levi.state.time % 1440) - 720) < 30, null, 10000), "the world is at midday for the first player");

  const snap = (page) =>
    page.evaluate(() => {
      const h = window.__levi.trafficShare;
      return { t: h.clock(), cars: h.cars() };
    });
  // every car both clients draw is the same car at the same place (allowing for the moment between the two reads)
  const compare = async (what) => {
    check(await until(P, () => window.__levi.trafficShare.cars().length >= 3, null, 20000), `${what}: the first player has traffic around`);
    const [a, b] = await Promise.all([snap(P), snap(Q)]);
    const bySlot = new Map(b.cars.map((c) => [c.slot, c]));
    let both = 0,
      timed = 0,
      worst = 0,
      far = 0,
      same = true;
    for (const c of a.cars) {
      const d = bySlot.get(c.slot);
      if (!d || d.trip !== c.trip) continue;
      both++;
      if (d.type !== c.type || d.color !== c.color) same = false;
      // a car the other client is holding up may lag; judge the ones driving freely on both
      const gap = Math.hypot(c.x - d.x, c.z - d.z) - Math.abs(a.t - b.t) * 16;
      far = Math.max(far, gap);
      if (gap > 6)
        console.log(
          `  slot ${c.slot}: ${gap.toFixed(1)} m apart, speed ${c.v.toFixed(1)}/${d.v.toFixed(1)}, behind timetable ${c.lag.toFixed(1)}/${d.lag.toFixed(1)} m, clocks ${(a.t - b.t).toFixed(2)} s`,
        );
      // a car held up on one screen (by a villager only that client has) is behind its timetable there and catches
      // up; the cars on their timetable on both screens must be at the same place
      if (Math.abs(c.lag) > 4 || Math.abs(d.lag) > 4) continue;
      timed++;
      worst = Math.max(worst, gap);
    }
    check(both >= 3, `${what}: both players draw the same cars (${both} in common of ${a.cars.length} and ${b.cars.length})`);
    check(same, `${what}: each shared car has the same type and paint on both screens`);
    check(timed >= 2, `${what}: some shared cars are on their timetable on both screens (${timed} of ${both})`);
    check(far < 60, `${what}: no shared car is on another road on the other screen (worst ${far.toFixed(1)} m apart)`);
    check(worst < 6, `${what}: each car on its timetable is at the same place on both screens (worst ${worst.toFixed(1)} m apart)`);
  };
  await compare("at the start");

  // the first player walks off for a few seconds with the real key; the traffic still matches
  await P.bringToFront();
  await P.keyboard.down("w");
  await P.waitForTimeout(4000);
  await P.keyboard.up("w");
  await compare("after walking");

  check(
    await until(P, () => window.__levi.npcs.traffic.others.length >= 2, null, 10000),
    "the first player's traffic counts the second player as someone on the road",
  );
  await shot(P, "trafficshare-first");
  await shot(Q, "trafficshare-second");
  checkNoErrors("first player", P);
  checkNoErrors("second player", Q);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

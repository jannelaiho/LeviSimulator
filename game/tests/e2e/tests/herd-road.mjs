// The reindeer herd that walks down the village main road on some days: it is not announced, it shows on the Today
// card while it runs, and its reindeer are drawn on the road.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, boot, watchErrors, checkNoErrors, shot, worldTo } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 960, height: 540 } })).newPage());
  await page.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(page, { query: "&lowgfx=1" });
  await worldTo(page, 720);

  const plan = await page.evaluate(() => {
    const L = window.__levi,
      R = L.events.rules;
    const d0 = Math.floor(L.state.time / 1440) + 1;
    for (let d = d0; d <= d0 + 60; d++) {
      const h = R.plan(d).find((q) => q.kind === "herd");
      if (h) return { id: h.id, start: h.start, end: h.end, surprise: h.surprise, announce: h.announce, at: R.at(h, (h.start + h.end) / 2) };
    }
    return null;
  });
  check(!!plan, `a day with a herd (${plan?.id})`);
  check(plan?.surprise === true && plan.announce < 0, "the herd is a surprise: no announcement");
  if (plan) {
    await page.evaluate((P) => {
      const L = window.__levi,
        p = L.state.player;
      L.state.time = (P.start + P.end) / 2;
      p.x = P.at[0] + 14;
      p.z = P.at[1];
      p.y = L.world.heightAt(p.x, p.z);
      p.vx = p.vz = 0;
      L.rig.yaw = Math.atan2(-(P.at[0] - p.x), -(P.at[1] - p.z));
    }, plan);
    await page.waitForTimeout(1500);
    const drawn = await page.evaluate((id) => {
      const E = window.__levi.events;
      return E.drawn.has(id) || E.drawnPrev.has(id);
    }, plan.id);
    check(drawn, "the herd is drawn while the player is near");
    await shot(page, "herd-road");
  }
  checkNoErrors("herd-road", page);
} catch (e) {
  await exception(e);
}
await finish(browser);

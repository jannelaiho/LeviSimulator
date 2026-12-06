// (ride) Shared setup of the ride-* parts (was one script, tests/ride.mjs): one player offline, SKIP without
// RIDE_ENABLED, noon / sober / calm reindeer, a grown roadside reindeer around, plus the helpers the parts share.
import { chromium } from "playwright";
import { GPU_ARGS, check, skipFlagOff, until, watchErrors, boot } from "../lib.mjs";
import { need } from "./part.mjs";

/**
 * Boot offline and wait for a grown reindeer. `counted`: the part that carries the old "a grown reindeer is around"
 * check prints it as PASS / FAIL; the others only FAIL when it is missing.
 */
export async function openRide({ counted = false } = {}) {
  const browser = await chromium.launch({ args: GPU_ARGS });
  const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
  await page.routeWebSocket(/.*/, (ws) => ws.close()); // offline
  await boot(page);
  const ev = (fn, a) => page.evaluate(fn, a);
  if (!(await ev(() => !!window.__levi.ride))) await skipFlagOff(browser, "ride");
  await ev(() => {
    const s = window.__levi.state;
    s.time = 12 * 60;
    s.stats.intox = 0;
    window.__levi.ride.calm = true;
  });
  const grown = await until(page, () => window.__levi.npcs.rideDeer.deer.some((d) => d.active && d.scale >= 0.8 && !d.crash), null, 30000);
  (counted ? check : need)(grown, "a grown reindeer is around");
  return { browser, page, ev };
}

/** The middle of a big lake near the village (flat, open; reindeer walk on lake ice), or null. */
export const findLake = (page) =>
  page.evaluate(() => {
    const L = window.__levi,
      ls = (L.world.features.lakes ?? []).filter((l) => l.outline?.length > 3);
    const area = (l) => {
      let a = 0;
      const o = l.outline;
      for (let i = 0, j = o.length - 1; i < o.length; j = i++) a += (o[j][0] + o[i][0]) * (o[j][1] - o[i][1]);
      return Math.abs(a / 2);
    };
    const inside = (o, x, z) => {
      let c = false;
      for (let i = 0, j = o.length - 1; i < o.length; j = i++)
        if (o[i][1] > z !== o[j][1] > z && x < ((o[j][0] - o[i][0]) * (z - o[i][1])) / (o[j][1] - o[i][1]) + o[i][0]) c = !c;
      return c;
    };
    const p = L.state.player;
    const c = ls
      .map((l) => {
        const o = l.outline;
        let x = 0,
          z = 0;
        for (const q of o) (x += q[0]), (z += q[1]);
        return { l, x: x / o.length, z: z / o.length, a: area(l) };
      })
      .filter(
        (c) =>
          c.a > 15000 &&
          [
            [0, 0],
            [70, 0],
            [-70, 0],
            [0, 70],
            [0, -70],
          ].every(([dx, dz]) => inside(c.l.outline, c.x + dx, c.z + dz)) &&
          Math.hypot(c.x - p.x, c.z - p.z) < 4000,
      )
      .sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z))[0];
    return c ? { x: c.x, z: c.z } : null;
  });

/** Teleport and wait until the player is there. */
export async function goTo(page, x, z) {
  await page.evaluate((a) => window.__levi.commands.push({ type: "teleport", ...a }), { x, z });
  return until(
    page,
    (a) => {
      const p = window.__levi.state.player;
      return Math.hypot(p.x - a.x, p.z - a.z) < 2;
    },
    { x, z },
    5000,
  );
}

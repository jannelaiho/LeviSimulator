// NPC cross-country skiers step round a player standing on the trail, even when the player is not on XC skis,
// and a snowmobile driven into one knocks it over instead of passing through it.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, until, untilSim, watchErrors, worldTo } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = watchErrors(await ctx.newPage());
  await boot(page, { query: "&lowgfx=1" });
  await worldTo(page, 12 * 60);
  await page.evaluate(() => {
    const L = window.__levi;
    L.state.stats.hasSkis = false;
    L.state.stats.xcSkis = undefined;
  });

  const point = await page.evaluate(() => window.__levi.xc.skiers.testPassPoint(false));
  check(!!point, "found a straight narrow XC trail for the pass");
  if (point) {
    await page.evaluate((p) => {
      const L = window.__levi;
      L.commands.push({ type: "teleport", x: p.x, z: p.z, yaw: p.yaw });
      L.rig.yaw = p.yaw;
    }, point);
    await until(
      page,
      (p) => window.__levi.state.player.mode === "walk" && Math.hypot(window.__levi.state.player.x - p.x, window.__levi.state.player.z - p.z) < 0.3,
      point,
      5000,
    );
    const id = await page.evaluate((p) => window.__levi.xc.skiers.spawnBehind(p.trail, p.s, p.dir, 8), point);
    await page.evaluate(() => {
      window.__xcClosest = Infinity;
    });
    const result = await untilSim(
      page,
      ({ id, point }) => {
        const skiers = window.__levi.xc.skiers;
        const sk = skiers.active.find((s) => s.id === id);
        if (!sk) return { passed: false, closest: window.__xcClosest };
        const dx = sk.x - point.x;
        const dz = sk.z - point.z;
        window.__xcClosest = Math.min(window.__xcClosest, Math.hypot(dx, dz));
        if (dx * Math.sin(point.yaw) + dz * Math.cos(point.yaw) < -2) return { passed: true, closest: window.__xcClosest };
        return false;
      },
      { id, point },
      8,
    );
    check(result.passed, `the skier passes the walking player (${result.closest.toFixed(2)} m closest)`);
    check(result.closest >= 0.85, `the skier stays out of the player's body (${result.closest.toFixed(2)} m closest)`);

    const hit = await page.evaluate((p) => {
      const L = window.__levi;
      L.commands.push({ type: "drive", cmd: { a: "enterNpc", kind: "snowmobile", x: p.x, z: p.z, yaw: p.yaw, color: "#c0392b" } });
      const skiers = L.xc.skiers;
      const id = skiers.spawnBehind(p.trail, p.s, -p.dir, 24);
      // the run-over is what is under test, not the coin flip that lets a pedestrian jump clear
      L.impacts.dodge.set(
        skiers.list.find((s) => s.id === id),
        { t: 1e9, ok: false },
      );
      return { id, runOver: L.impacts.stats.runOver };
    }, point);
    await until(page, () => window.__levi.state.player.mode === "drive", null, 5000);
    await page.keyboard.down("KeyW");
    const knocked = await untilSim(
      page,
      (id) => {
        const sk = window.__levi.xc.skiers.active.find((s) => s.id === id);
        return sk && (sk.fight === "air" || sk.fight === "down") ? sk.fight : false;
      },
      hit.id,
      8,
    );
    await page.keyboard.up("KeyW");
    check(!!knocked, `the snowmobile knocks the oncoming skier over (${knocked})`);
    const runOver = await page.evaluate(() => window.__levi.impacts.stats.runOver);
    check(runOver > hit.runOver, `it counts as running someone over (${hit.runOver} -> ${runOver})`);
  }
  checkNoErrors("xc-collision", page);
  finish();
} catch (e) {
  await exception(e);
} finally {
  await browser.close();
}

// The blackout dream, one player, offline (src/sim/dream.ts, src/dream): a dream started by the debug handle swaps the
// village for dark fog with nobody in it, shows its lines on the prompt line, walks the player, and ends at the light
// (wake on that doorstep, wallet intact) or when the thing catches the player (the usual blackout carries them off),
// after which the fog and the crowd come back.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const P = watchErrors(await ctx.newPage());
  await P.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(P, { query: "&lowgfx=1" });
  const prompt = () => P.evaluate(() => (document.querySelector(".hud-prompt")?.innerText ?? "").replace(/\s+/g, " "));
  const look = () =>
    P.evaluate(() => {
      const L = window.__levi;
      const b = L.state.blackout;
      return {
        fogFar: L.scene.fog.far,
        crowd: L.npcs.root.visible,
        dreaming: !!b?.dream && !b.dream.end,
        blackout: !!b,
        p: { x: L.state.player.x, z: L.state.player.z },
      };
    });
  const hotel = await P.evaluate(() => window.__levi.world.features.spawns.find((s) => s.id === "village"));
  await P.evaluate((h) => window.__levi.commands.push({ type: "teleport", x: h.x, z: h.z, yaw: 0 }), hotel);
  await until(P, (h) => Math.hypot(window.__levi.state.player.x - h.x, window.__levi.state.player.z - h.z) < 3, hotel, 10000);

  // into the dream
  const d = await P.evaluate(() => {
    window.__levi.state.stats.money = 80;
    return window.__levi.dream.start();
  });
  check(!!d && Math.hypot(d.lx - d.rx, d.lz - d.rz) > 60, `a dream starts with a light at ${d?.home} and the thing behind`);
  await until(P, () => window.__levi.state.blackout?.dream?.t > 1.5, null, 10000);
  const inDream = await look();
  check(inDream.dreaming && inDream.fogFar < 50, `the fog closes in (far ${inDream.fogFar.toFixed(0)} m)`);
  check(!inDream.crowd, "nobody else is drawn in the dream");
  check(/warm light/.test(await prompt()), `the prompt line opens the dream (${await prompt()})`);
  await shot(P, "dream");

  // walking works in the dream: hold W for a moment
  await P.keyboard.down("KeyW");
  // wait for the movement rather than a fixed hold: a loaded software-WebGL box runs few frames per second
  const walked = await until(P, (from) => Math.hypot(window.__levi.state.player.x - from.x, window.__levi.state.player.z - from.z) > 1, inDream.p, 15000);
  await P.keyboard.up("KeyW");
  check(!!walked, "the player walks in the dream");

  // reaching the light wakes them on that doorstep with the wallet intact
  await P.evaluate(() => {
    const s = window.__levi.state;
    const dr = s.blackout.dream;
    s.player.x = dr.lx;
    s.player.z = dr.lz;
  });
  check(await until(P, () => !window.__levi.state.blackout, null, 15000), "the dream ends and the blackout clears");
  const home = await P.evaluate((dr) => {
    const s = window.__levi.state;
    return { near: Math.hypot(s.player.x - dr.lx, s.player.z - dr.lz), money: s.stats.money };
  }, d);
  check(home.near < 6 && home.money === 80, `home: wakes at the light (${home.near.toFixed(1)} m) with €${home.money}`);
  await P.waitForTimeout(500);
  const after = await look();
  check(after.fogFar > 100 && after.crowd, `the village comes back (fog ${after.fogFar.toFixed(0)} m, crowd ${after.crowd})`);

  // caught: the thing at the player's heels ends it, and the usual blackout carries them off
  const start = await P.evaluate(() => {
    window.__levi.dream.start();
    return { x: window.__levi.state.player.x, z: window.__levi.state.player.z };
  });
  await P.evaluate(() => {
    const s = window.__levi.state;
    s.blackout.dream.rx = s.player.x + 0.5;
    s.blackout.dream.rz = s.player.z;
  });
  check(await until(P, () => !window.__levi.state.blackout, null, 15000), "caught: the blackout runs to its end");
  const caught = await P.evaluate((a) => Math.hypot(window.__levi.state.player.x - a.x, window.__levi.state.player.z - a.z), start);
  check(caught > 10, `caught: the player wakes somewhere else (${caught.toFixed(0)} m away)`);
  checkNoErrors("dream", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

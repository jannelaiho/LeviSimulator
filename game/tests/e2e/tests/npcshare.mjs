// Shared village NPCs (src/npcshare): two players stand together; a villager knocked down next to one of them and a
// moose near the area's keeper (the lower player id) show up on the other's screen, and the other player cedes the
// area's moose to the keeper.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, shot, skipFlagOff, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const fresh = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  const [P, Q] = await Promise.all([boot(await fresh(), { online: true }), boot(await fresh(), { online: true })]);
  if (!(await P.evaluate(() => !!window.__levi.npcShare))) await skipFlagOff(browser, "npc_share");
  check(await until(P, () => window.__leviNet.remotes.map.size > 0, null, 30000), "the two players see each other online");
  check(await until(Q, () => window.__leviNet.remotes.map.size > 0, null, 30000), "both ways");
  check(await until(P, () => window.__levi.npcShare.on, null, 10000), "the room relays NPC poses");

  // the keeper of the area's animals is the lower id
  const ids = await Promise.all([P, Q].map((p) => p.evaluate(() => window.__leviNet.selfId)));
  const [K, O] = ids[0] < ids[1] ? [P, Q] : [Q, P];

  // both stand still a few metres apart, facing each other, at the keeper's spot
  const spot = await K.evaluate(() => {
    const p = window.__levi.state.player;
    return { x: p.x, z: p.z };
  });
  const pin = (page, dx, yaw) =>
    page.evaluate(
      ({ x, z, yaw }) => {
        const L = window.__levi;
        window.__pin = true;
        const step = () => {
          if (!window.__pin) return;
          const p = L.state.player;
          p.x = x;
          p.z = z;
          p.y = L.world.heightAt(x, z);
          p.vx = p.vy = p.vz = 0;
          p.speed = 0;
          p.yaw = yaw;
          p.mode = "walk";
          p.grounded = true;
          requestAnimationFrame(step);
        };
        step();
      },
      { x: spot.x + dx, z: spot.z, yaw },
    );
  await pin(K, 0, -Math.PI / 2);
  await pin(O, 6, Math.PI / 2);
  check(
    await until(
      O,
      () =>
        [...window.__leviNet.remotes.map.values()].some(
          (r) => r.cur && Math.hypot(r.cur.x - window.__levi.state.player.x, r.cur.z - window.__levi.state.player.z) < 10,
        ),
      null,
      15000,
    ),
    "the other player sees the keeper next to them",
  );
  check(await until(O, (x) => window.__levi.npcShare.ceded(x.x, x.z), spot, 15000), "the other player cedes the area's animals to the keeper");
  check(!(await K.evaluate((x) => window.__levi.npcShare.ceded(x.x, x.z), spot)), "the keeper does not cede to a higher id");

  // a moose by the keeper shows on the other screen where the keeper has it
  const moose = await K.evaluate(({ x, z }) => {
    const m = window.__levi.npcs.moose.spawnAt(x + 2, z - 28, x + 40, z - 28, "bull", "walk");
    return m ? { x: m.x, z: m.z } : null;
  }, spot);
  check(!!moose, "a moose walks by the keeper");
  check(await until(O, () => window.__levi.npcShare.stats.moose > 0, null, 10000), "the other player sees a copy of it");
  const gap = await O.evaluate(() => {
    const k = window.__levi.npcs.moose.mirrors.find((m) => m.active);
    return k ? { x: k.x, z: k.z } : null;
  });
  const real = await K.evaluate(() => {
    const m = window.__levi.npcs.moose.list.find((q) => q.active);
    return m ? { x: m.x, z: m.z } : null;
  });
  const off = gap && real ? Math.hypot(gap.x - real.x, gap.z - real.z) : Infinity;
  check(off < 8, `the copy walks where the keeper's moose is (${off.toFixed(1)} m apart)`);

  // a villager knocked down next to the other player shows on the keeper's screen, lying down
  const hit = await O.evaluate(() => {
    const L = window.__levi;
    const p = L.state.player;
    const b = L.npcs.collisionBodies
      .filter((q) => q.look && (!q.kind || q.kind === "person") && q.role && q.role !== "driver" && !q.fight && !q.react)
      .sort((a, c) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(c.x - p.x, c.z - p.z))[0];
    if (!b) return null;
    b.x = p.x - 1.5;
    b.z = p.z + 0.5;
    b.y = L.world.heightAt(b.x, b.z);
    const r = L.npcs.hitBody(b, -1, 0, { range: 2, dmg: 9, push: 3, burst: "POW" });
    return { hit: r.hit, down: !!r.knockedDown };
  });
  check(!!hit?.hit, "a villager next to the other player is hit");
  check(await until(K, () => window.__levi.npcShare.stats.copies > 0, null, 10000), "the keeper sees a copy of the villager");
  check(
    await until(K, () => [...window.__levi.npcShare.copies.values()].some((c) => c.r.cur && c.r.cur.flags & 32768), null, 8000),
    "the copy lies down as the villager does",
  );
  await shot(K, "npcshare-keeper");
  await shot(O, "npcshare-other");
  const sent = await O.evaluate(() => window.__levi.npcShare.stats.sent);
  check(sent > 0, `the other player sent NPC poses (${sent} messages)`);
  checkNoErrors("first player", P);
  checkNoErrors("second player", Q);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

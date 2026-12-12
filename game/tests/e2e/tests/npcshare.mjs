// Shared village NPCs (src/npcshare): two players stand together; a villager knocked down next to one of them and a
// moose near the area's keeper (the lower player id) show up on the other's screen, and the other player cedes the
// area's moose and walkers to the keeper. The other player walks up to one of the keeper's walkers (it becomes
// theirs and the keeper's goes) and punches it with F: the keeper sees the fight. The keeper's police van and officers show on the other screen.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, shot, skipFlagOff, sleep, until, watchErrors, worldTo } from "../lib.mjs";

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
          p.yaw = yaw + (window.__pinYaw ?? 0);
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
  const sent = await O.evaluate(() => window.__levi.npcShare.stats.sent);
  check(sent > 0, `the other player sent NPC poses (${sent} messages)`);

  // the village crowd: at midday the keeper's walkers around them show on the other screen, where they walk
  await Promise.all([K, O].map((p) => worldTo(p, 720)));
  check(await until(O, (x) => window.__levi.npcShare.crowdCeded(x.x, x.z), spot, 10000), "the other player cedes the walkers by the keeper");
  check(!(await K.evaluate((x) => window.__levi.npcShare.crowdCeded(x.x, x.z), spot)), "the keeper keeps its own walkers");
  const walkerCopies = () => [...window.__levi.npcShare.copies.values()].filter((c) => c.kind === 4 && c.r.cur);
  // turn the other player around now and then: a walker copy only appears out of sight
  await O.evaluate(() => {
    window.__spin = setInterval(() => (window.__pinYaw = (window.__pinYaw ?? 0) + Math.PI / 2), 1500);
  });
  check(
    await until(O, `(${walkerCopies})().length >= 3`, null, 30000),
    `the other player sees the keeper's walkers (${await O.evaluate(`(${walkerCopies})().length`)} copies)`,
  );
  await O.evaluate(() => clearInterval(window.__spin));
  const copyAt = await O.evaluate(`(${walkerCopies})().map((c) => [c.r.cur.x, c.r.cur.z])`);
  const realAt = await K.evaluate(() => {
    const out = [];
    window.__levi.npcs.walkers.shareable((p) => out.push([p.x, p.z]));
    return out;
  });
  const offs = copyAt.map(([x, z]) => Math.min(...realAt.map(([a, b]) => Math.hypot(a - x, b - z))));
  const matched = offs.filter((d) => d < 3).length;
  check(matched >= Math.ceil(offs.length / 2), `the copies walk where the keeper's walkers are (${matched}/${offs.length} within 3 m)`);

  // the other player walks up to a copy (it becomes theirs, and the keeper's goes) and punches it with F
  const given0 = await K.evaluate(() => window.__levi.npcShare.stats.given);
  const hits0 = await O.evaluate(() => window.__levi.npcs.brawl.stats.hits);
  await O.evaluate(() => {
    window.__pin = false;
    const L = window.__levi;
    const near = [...L.npcShare.copies.values()]
      .filter((c) => c.kind === 4 && c.r.cur)
      .sort((a, b) => {
        const p = L.state.player;
        return Math.hypot(a.r.cur.x - p.x, a.r.cur.z - p.z) - Math.hypot(b.r.cur.x - p.x, b.r.cur.z - p.z);
      })[0];
    window.__target = near;
    const step = () => {
      const c = window.__target;
      if (!c || !c.r.cur) return;
      // once it is mine, keep facing my walker where it stands
      const mine = L.npcShare.stats.took > 0 ? L.npcs.walkers.nearestWalker(c.r.cur.x, c.r.cur.z) : null;
      const t = mine ?? c.r.cur;
      const p = L.state.player;
      const yaw = t.yaw;
      // stand in front of it, facing it: at the edge of the talk reach until it is mine, then within punching reach
      const gap = mine ? 0.85 : 2.8;
      p.x = t.x - Math.sin(yaw) * gap;
      p.z = t.z - Math.cos(yaw) * gap;
      p.y = L.world.heightAt(p.x, p.z);
      p.vx = p.vy = p.vz = 0;
      p.speed = 0;
      p.yaw = Math.atan2(-(t.x - p.x), -(t.z - p.z));
      p.mode = "walk";
      p.grounded = true;
      if (!window.__stopFollow) requestAnimationFrame(step);
    };
    step();
  });
  check(await until(O, () => window.__levi.npcShare.stats.took > 0, null, 5000), "walking up to a copy takes the walker over");
  check(await until(K, (g) => window.__levi.npcShare.stats.given > g, given0, 8000), "the keeper hands that walker over");
  check(
    await O.evaluate(() => {
      const L = window.__levi,
        p = L.state.player;
      const t = L.npcs.talkTarget(p.x, p.z, p.yaw);
      return !t || L.npcs.walkers.socialIsPed(t.body);
    }),
    "what the other player would talk to there is a real villager, not a copy",
  );
  let landed = false;
  for (let i = 0; i < 6 && !landed; i++) {
    await sleep(600);
    await O.evaluate(() => {
      window.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyF", key: "f" }));
      window.dispatchEvent(new KeyboardEvent("keyup", { code: "KeyF", key: "f" }));
    });
    landed = await until(O, (h) => window.__levi.npcs.brawl.stats.hits > h, hits0, 1500);
  }
  await O.evaluate(() => (window.__stopFollow = true));
  check(landed, "the other player's F punch lands on the walker");
  check(
    await until(
      K,
      (o) =>
        [...window.__levi.npcShare.copies.values()].some(
          (c) => c.kind === 0 && c.r.cur && c.r.cur.flags & ~1 && Math.hypot(c.r.cur.x - o.x, c.r.cur.z - o.z) < 4,
        ),
      await O.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z })),
      8000,
    ),
    "the keeper sees the other player's villager in its fight",
  );

  // the keeper's police: a van and its officers show on the other screen
  await K.evaluate(() => {
    const s = window.__levi.state;
    if (s.brawl) s.brawl.heat = 90;
  });
  check(await until(K, () => window.__levi.npcs.police.debug().vans.length > 0, null, 30000), "police come for the keeper");
  check(await until(O, () => window.__levi.npcShare.stats.vans > 0, null, 45000), "the other player sees the keeper's police van");
  const vanOff = await Promise.all([
    K.evaluate(() => window.__levi.npcs.police.debug().vans[0]),
    O.evaluate(() => [...window.__levi.npcShare.vans.values()][0]),
  ]).then(([a, b]) => (a && b ? Math.hypot(a.x - b.x, a.z - b.z) : Infinity));
  check(vanOff < 12, `the van copy drives where the keeper's van is (${vanOff.toFixed(1)} m apart)`);
  check(
    await until(O, () => [...window.__levi.npcShare.copies.values()].some((c) => c.kind === 1), null, 45000),
    "the other player sees the keeper's officers on foot",
  );
  await shot(K, "npcshare-keeper");
  await shot(O, "npcshare-other");
  checkNoErrors("first player", P);
  checkNoErrors("second player", Q);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

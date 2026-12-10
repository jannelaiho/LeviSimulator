// Village walkers keep to a walking pace: one knocked 15 m off the pavement (as a fight or a wall leaves them) and a
// friend left 10 m behind their group walk back instead of dashing, and no calm walker in the village moves at a run.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, simWait, untilSim, watchErrors, checkNoErrors, boot } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await boot(page);
  await page.evaluate(() => window.__levi.commands.push({ type: "teleport", x: -1610.8, z: -1709, yaw: 0.4 }));
  const crowd = await untilSim(
    page,
    () => {
      const P = window.__levi.npcs.pedestrians;
      const calm = (p) => p.active && !p.fight && !p.st && !p.soc && !p.conga && !p.guide;
      const lone = P.peds.find((p) => calm(p) && !p.leader && p.mode === 0);
      const friend = P.peds.find((p) => calm(p) && p.leader && p.leader.active);
      return lone && friend ? P.peds.filter((p) => p.active).length : 0;
    },
    null,
    20,
  );
  check(crowd > 0, `walkers in the village (${crowd})`);

  // How fast each calm walker covers ground, over a second of sim time at a time (a shove or a squeeze past
  // someone is a quick step, not a run). Fights, sitting and social scenes move people their own way.
  await page.evaluate(() => {
    const P = window.__levi.npcs.pedestrians;
    const busy = (p) => !p.active || !!(p.fight || p.st || p.soc);
    const probe = (window.__walkProbe = { steps: 0, top: 0, topAt: null, speeds: new Map(), span: new Map() });
    const span = probe.span;
    const update = P.update.bind(P);
    P.update = (c) => {
      update(c);
      if (c.dt <= 0) return;
      probe.steps++;
      for (const p of P.peds) {
        if (busy(p)) {
          span.delete(p);
          continue;
        }
        const w = span.get(p);
        if (!w) {
          span.set(p, { x: p.x, z: p.z, t: 0 });
          continue;
        }
        w.t += c.dt;
        if (w.t < 1) continue;
        const v = Math.hypot(p.x - w.x, p.z - w.z) / w.t;
        probe.speeds.set(p, Math.max(probe.speeds.get(p) ?? 0, v));
        if (v > probe.top) {
          probe.top = v;
          probe.topAt = { i: P.peds.indexOf(p), friend: !!p.leader, mode: p.mode };
        }
        w.x = p.x;
        w.z = p.z;
        w.t = 0;
      }
    };
  });

  // Knock a lone walker 15 m sideways off their spot, and leave a friend 10 m behind their group
  const moved = await page.evaluate(() => {
    const P = window.__levi.npcs.pedestrians;
    const calm = (p) => p.active && !p.fight && !p.st && !p.soc && !p.conga && !p.guide;
    const lone = P.peds.find((p) => calm(p) && !p.leader && p.mode === 0);
    const friend = P.peds.find((p) => calm(p) && p.leader && p.leader.active);
    // off the pavement on the lone walker's own side of the road, and the friend straight back
    const t = [0, 0, 0, 0];
    P.net.sample(lone.cur, t);
    lone.x -= t[3] * lone.edge * 15;
    lone.z += t[2] * lone.edge * 15;
    friend.x += Math.sin(friend.yaw) * 10;
    friend.z += Math.cos(friend.yaw) * 10;
    window.__walkProbe.span.clear();
    window.__walkProbe.speeds.clear();
    window.__walkProbe.top = 0;
    return { lone: P.peds.indexOf(lone), friend: P.peds.indexOf(friend) };
  });
  await simWait(page, 8);

  const r = await page.evaluate(({ lone, friend }) => {
    const P = window.__levi.npcs.pedestrians;
    const W = window.__walkProbe;
    const L = P.peds[lone],
      F = P.peds[friend];
    let pave = null;
    if (L.active && L.mode === 0) {
      const t = [0, 0, 0, 0];
      P.net.sample(L.cur, t);
      pave = Math.hypot(t[0] - L.x, t[1] - L.z) - P.net.roads[L.cur.r].width / 2;
    }
    const toLeader = F.active && F.leader ? Math.hypot(F.x - F.leader.x, F.z - F.leader.z) : null;
    return {
      steps: W.steps,
      top: W.top,
      topAt: W.topAt,
      lone: W.speeds.get(L) ?? null,
      friend: W.speeds.get(F) ?? null,
      pave,
      toLeader,
      friendBack: F.trailD + Math.abs(F.offLat) + Math.abs(F.offBack ?? 0),
    };
  }, moved);
  console.log("walkers:", JSON.stringify(r));
  check(r.steps > 50, `pedestrian steps measured (${r.steps})`);
  check(r.lone !== null && r.lone < 2.5, `the walker knocked off the pavement walks back (top ${r.lone?.toFixed(2)} m/s)`);
  check(r.pave === null || r.pave < 1.5, `and is on the pavement again (${r.pave === null ? "left it for a door" : `${r.pave.toFixed(2)} m past its edge`})`);
  check(r.friend !== null && r.friend < 2.5, `the friend left behind walks to the group (top ${r.friend?.toFixed(2)} m/s)`);
  check(r.toLeader === null || r.toLeader < r.friendBack + 3, `and is with them again (${r.toLeader?.toFixed(1)} m from the leader)`);
  check(r.top < 2.5, `no calm walker in the village moves at a run (top ${r.top.toFixed(2)} m/s, ${JSON.stringify(r.topAt)})`);
  checkNoErrors("walkers", page);
} catch (e) {
  await exception(e);
}
await finish(browser);

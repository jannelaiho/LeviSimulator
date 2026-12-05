// (snowball) Snowballs + Lumisota, two players in one room:
//  - A scoops with R (B sees the crouch), throws with R at B: B sees the ball in the air, the ball is at the same
//    place on both screens at the same shared-clock instants, B's client decides the hit and A hears about it;
//  - A snowballs a tourist (they laugh);
//  - A starts a Lumisota, B joins the other team, A's hit puts B out on both screens and the score agrees.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, untilNode, shot, watchErrors, checkNoErrors, boot, sharedClock, sleep } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const room = "snowball" + Math.floor(Math.random() * 1e6);
  const player = async () => watchErrors(await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage());
  const [A, B] = await Promise.all([player(), player()]);
  await Promise.all([A, B].map((p) => boot(p, { query: "&lowgfx=1&room=" + room, online: true })));
  await Promise.all([A, B].map((p) => sharedClock(p)));
  const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
  check(seen[0] && seen[1], "A and B see each other");
  const ids = await Promise.all([A, B].map((p) => p.evaluate(() => window.__leviNet.selfId)));
  const spots = await A.evaluate(() => window.__leviSnow.fight.spots.length);
  check(spots >= 2, `Lumisota spots found (${spots})`);
  // every frame, every ball: step -> position (both pages)
  for (const P of [A, B]) await P.evaluate(() => {
    window.__rec = new Map();
    const f = () => {
      for (const b of window.__leviSnow.balls.list) {
        const k = b.owner + ":" + b.t0;
        let m = window.__rec.get(k);
        if (!m) window.__rec.set(k, (m = {}));
        m[b.steps] = [b.x, b.y, b.z];
      }
      requestAnimationFrame(f);
    };
    requestAnimationFrame(f);
  });
  // B 10 m in front of A (A faces -z) at a fight spot (open snow)
  const at = await A.evaluate(() => { const s = window.__leviSnow.fight.spots[1]; return [s.x, s.z]; });
  await A.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z }), at);
  await B.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z: z - 10 }), at);
  const placed = await until(A, ([x, z]) => {
    const r = [...window.__leviNet.remotes.map.values()][0], p = window.__levi.state.player;
    return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - (z - 10)) < 0.4 && Math.hypot(p.x - x, p.z - z) < 0.4;
  }, at, 15000);
  check(!!placed, "B stands 10 m in front of A");
  await A.bringToFront();
  // R with empty hands on snow: scoop
  await A.keyboard.down("KeyR"); await sleep(100); await A.keyboard.up("KeyR");
  check(!!(await until(A, () => window.__levi.state.crime?.weapon?.id === "snowball", null, 3000)), "A scoops a snowball with R");
  check(!!(await until(B, (id) => (window.__leviSnow.remoteAnim?.get(id)?.scoop ?? 0) > 0, ids[0], 3000)), "B sees A scooping");
  // throw (R) until one lands on B
  let hit = false, tries = 0;
  for (; tries < 4 && !hit; tries++) {
    if (tries) {
      await A.evaluate(() => window.__leviSnow.startScoop(window.__levi.state, false, false));
      await until(A, () => window.__levi.state.crime?.weapon?.id === "snowball", null, 3000);
    }
    await A.evaluate(() => { const p = window.__levi.state.player; p.yaw = 0; p.vx = p.vz = 0; window.__levi.rig.yaw = 0; window.__levi.rig.pitch = 0.3; });
    const h0 = await B.evaluate(() => window.__leviSnow.stats.hitBy);
    await A.keyboard.down("KeyR"); await sleep(250); await A.keyboard.up("KeyR");
    const fly = await until(B, (id) => window.__leviSnow.balls.list.some((b) => b.owner === id), ids[0], 3000);
    if (!tries) check(!!fly, "B sees A's snowball in the air");
    hit = !!(await until(B, (h) => window.__leviSnow.stats.hitBy > h, h0, 3000));
  }
  check(hit, `A's snowball hits B (B's client decides; try ${tries})`);
  check(!!(await until(A, () => window.__leviSnow.stats.myHitsOnPlayers > 0, null, 4000)), "A gets B's hit report");
  await shot(B, "B_hit");
  const recs = await Promise.all([A, B].map((p) => p.evaluate((id) => { const o = {}; for (const [k, v] of window.__rec) if (k.startsWith(id + ":")) o[k] = v; return o; }, ids[0])));
  let common = 0, maxD = 0;
  for (const k of Object.keys(recs[0])) {
    const a = recs[0][k], b = recs[1][k];
    if (b) for (const s of Object.keys(a)) if (b[s]) { common++; maxD = Math.max(maxD, Math.hypot(a[s][0] - b[s][0], a[s][1] - b[s][1], a[s][2] - b[s][2])); }
  }
  check(common >= 5 && maxD < 0.01, `the ball is at the same place on both screens at the same instants (max ${(maxD * 100).toFixed(2)} cm over ${common} steps)`);
  // a tourist: laughs (and may throw back)
  const tour = await A.evaluate(async () => {
    const L = window.__levi, S = window.__leviSnow, V = L.camera.position.constructor;
    const p = L.state.player;
    let best = null, bd = 1e9;
    for (const b of L.npcs.bodies) if ((b.role === "tourist" || b.kind === "kid") && !b.fight) { const d = Math.hypot(b.x - p.x, b.z - p.z); if (d < bd) { bd = d; best = b; } }
    if (!best) return null;
    const a = Math.atan2(p.x - best.x, p.z - best.z);
    L.commands.push({ type: "teleport", x: best.x + Math.sin(a) * 6, z: best.z + Math.cos(a) * 6 });
    window.__sbT = best;
    return true;
  });
  if (tour) {
    let laughed = false;
    for (let t = 0; t < 4 && !laughed; t++) {
      await sleep(500);
      const r0 = await A.evaluate(() => window.__leviSnow.reactions.stats.playful ?? 0);
      await A.evaluate(async () => {
        const L = window.__levi, S = window.__leviSnow, V = L.camera.position.constructor, b = window.__sbT, p = L.state.player;
        L.commands.push({ type: "crime", cmd: { a: "take", w: "snowball", text: "." } });
        await new Promise((r) => setTimeout(r, 200));
        const x0 = b.x, z0 = b.z;
        await new Promise((r) => setTimeout(r, 100));
        const d = Math.hypot(b.x - p.x, b.z - p.z), tf = d / 11;
        const tx = b.x + (b.x - x0) * 10 * tf, tz = b.z + (b.z - z0) * 10 * tf, yaw = Math.atan2(-(tx - p.x), -(tz - p.z));
        p.yaw = yaw;
        const from = L.crime.view.handPos(new V(), yaw); from.y = Math.max(from.y, p.y + 1.5);
        L.commands.push({ type: "crime", cmd: { a: "toss" } });
        S.fire(L.state, from, S.velocity(L.state, 0.1, from, yaw, new V()));
      });
      laughed = !!(await until(A, (n) => (window.__leviSnow.reactions.stats.playful ?? 0) > n, r0, 3000));
    }
    check(laughed, "a tourist / kid laughs it off");
  } else console.log("(no tourist nearby)");
  // ---- Lumisota: A starts, B joins
  await A.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z }), at);
  await until(A, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 1, at, 5000);
  await A.evaluate(() => { window.__leviSnow.fight.debugRoundS = 40; if (window.__levi.state.crime) window.__levi.state.crime.weapon = null; });
  check(await A.evaluate(() => window.__leviSnow.fightRun(window.__levi.state)), "A starts a Lumisota");
  check(!!(await until(B, () => window.__leviSnow.fight.matches.size > 0, null, 4000)), "B's client has the match");
  await B.evaluate(() => window.__leviSnow.fightRun(window.__levi.state));
  const both = await untilNode(async () => {
    const r = await Promise.all([A, B].map((p) => p.evaluate(() => { const F = window.__leviSnow.fight, m = [...F.matches.values()][0]; return m ? { key: m.key, players: [...F.players(m)].sort() } : null; })));
    return r[0] && r[1] && r[0].players.length === 2 && JSON.stringify(r[0]) === JSON.stringify(r[1]) ? r : null;
  }, 6000);
  check(!!both && new Set(both[0].players.map((x) => x[1])).size === 2, `same match + roster on both screens, opposite teams ${JSON.stringify(both?.[0]?.players)}`);
  const hud = await until(B, () => { const e = document.querySelector(".sb-hud"); return e && e.style.display !== "none" ? e.textContent : null; }, null, 3000);
  check(!!hud && /LUMISOTA/.test(hud), `match HUD shows: "${hud}"`);
  await Promise.all([A, B].map((p) => p.evaluate(() => { window.__leviClock.debugOffsetMs += 19000; })));
  const rnd = await Promise.all([A, B].map((p) => until(p, () => window.__leviSnow.debug().match?.phase === "round", null, 5000)));
  check(rnd[0] && rnd[1], "round 1 on both screens");
  const pos = await A.evaluate(() => { const m = [...window.__leviSnow.fight.matches.values()][0], s = m.spot; return [s.x - s.az * 3, s.z + s.ax * 3]; });
  await A.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z }), pos);
  await B.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z: z - 10 }), pos);
  await until(A, ([x, z]) => { const r = [...window.__leviNet.remotes.map.values()][0], p = window.__levi.state.player; return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - (z - 10)) < 0.4 && Math.hypot(p.x - x, p.z - z) < 0.4; }, pos, 15000);
  let out = false;
  for (let t = 0; t < 4 && !out; t++) {
    await A.evaluate(() => window.__leviSnow.startScoop(window.__levi.state, false, false));
    await until(A, () => window.__levi.state.crime?.weapon?.id === "snowball", null, 3000);
    await A.evaluate(() => { const p = window.__levi.state.player; p.yaw = 0; p.vx = p.vz = 0; window.__levi.rig.yaw = 0; window.__levi.rig.pitch = 0.3; });
    await A.keyboard.down("KeyR"); await sleep(250); await A.keyboard.up("KeyR");
    out = !!(await until(B, () => window.__leviSnow.outNow() > 0, null, 3000));
  }
  check(out, "a hit puts B out of the round for a moment");
  check(!!(await until(A, (id) => { const F = window.__leviSnow.fight, m = [...F.matches.values()][0]; return F.playerOut(m, id) > 0; }, ids[1], 3000)), "A sees B out too");
  await shot(B, "B_out");
  await sleep(1500);
  const sc = await Promise.all([A, B].map((p) => p.evaluate(() => window.__leviSnow.debug().match.score)));
  check(JSON.stringify(sc[0]) === JSON.stringify(sc[1]) && sc[0][0] + sc[0][1] > 0, `the same score on both screens (${sc[0].join("–")} / ${sc[1].join("–")})`);
  checkNoErrors("A", A); checkNoErrors("B", B);
} finally {
  await finish(browser);
}

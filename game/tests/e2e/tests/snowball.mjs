// (snowball) Snowballs + Lumisota, two players in one room:
//  - A scoops with R (B sees the crouch), throws with R at B: B sees the ball in the air, the ball is at the same
//    place on both screens at the same shared-clock instants, B's client decides the hit and A hears about it;
//  - A snowballs a tourist (they laugh);
//  - A starts a Lumisota, B joins the other team, A's hit puts B out on both screens and the score agrees.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, untilNode, shot, watchErrors, checkNoErrors, boot, sharedClock, sleep, worldTo } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const room = "snowball" + Math.floor(Math.random() * 1e6);
  const player = async () => watchErrors(await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage());
  const [A, B] = await Promise.all([player(), player()]);
  await Promise.all([A, B].map((p) => boot(p, { query: "&lowgfx=1&room=" + room, online: true })));
  await Promise.all([A, B].map((p) => sharedClock(p)));
  // a fixed time of day (13:00) for both: the shared clock follows real time, and at night there are few
  // tourists about and the nearest one could be far off or on skis (the tourist step failed at some hours only)
  // (the same clock offset on both pages: the snowball and match timing run on the shared clock)
  const todA = await worldTo(A, 13 * 60);
  const off = await A.evaluate(() => window.__leviClock.debugOffsetMs);
  await B.evaluate((o) => {
    window.__leviClock.debugOffsetMs = o;
  }, off);
  const todB = await until(B, () => Math.abs((window.__levi.state.time % 1440) - 780) < 30, null, 10000);
  check(todA && todB, "both worlds at 13:00");
  const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
  check(seen[0] && seen[1], "A and B see each other");
  const ids = await Promise.all([A, B].map((p) => p.evaluate(() => window.__leviNet.selfId)));
  const spots = await A.evaluate(() => window.__leviSnow.fight.spots.length);
  check(spots >= 2, `Lumisota spots found (${spots})`);
  // every ball, every simulation step: step -> position (both pages)
  // Recorded on every step (the Balls.onStep debug hook), not once per animation frame: a frame runs several steps,
  // so a slow or background page sampled only a few of them and the two pages' samples rarely met.
  for (const P of [A, B])
    await P.evaluate(() => {
      window.__rec = new Map();
      window.__leviSnow.balls.onStep = (b) => {
        const k = b.owner + ":" + b.t0;
        let m = window.__rec.get(k);
        if (!m) window.__rec.set(k, (m = {}));
        m[b.steps] = [b.x, b.y, b.z];
      };
    });
  // B 10 m in front of A (A faces -z) at a fight spot (open snow)
  const at = await A.evaluate(() => {
    const s = window.__leviSnow.fight.spots[1];
    return [s.x, s.z];
  });
  await A.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z }), at);
  await B.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z: z - 10 }), at);
  const placed = await until(
    A,
    ([x, z]) => {
      const r = [...window.__leviNet.remotes.map.values()][0],
        p = window.__levi.state.player;
      return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - (z - 10)) < 0.4 && Math.hypot(p.x - x, p.z - z) < 0.4;
    },
    at,
    15000,
  );
  check(!!placed, "B stands 10 m in front of A");
  await A.bringToFront();
  // R with empty hands on snow: scoop
  await A.keyboard.down("KeyR");
  await sleep(100);
  await A.keyboard.up("KeyR");
  check(!!(await until(A, () => window.__levi.state.crime?.weapon?.id === "snowball", null, 3000)), "A scoops a snowball with R");
  check(!!(await until(B, (id) => (window.__leviSnow.remoteAnim?.get(id)?.scoop ?? 0) > 0, ids[0], 3000)), "B sees A scooping");
  // throw (R) until one lands on B
  let hit = false,
    tries = 0;
  for (; tries < 4 && !hit; tries++) {
    if (tries) {
      await A.keyboard.down("KeyR");
      await sleep(100);
      await A.keyboard.up("KeyR");
      await until(A, () => window.__levi.state.crime?.weapon?.id === "snowball", null, 3000);
    }
    await A.evaluate(() => {
      const p = window.__levi.state.player;
      p.yaw = 0;
      p.vx = p.vz = 0;
      window.__levi.rig.yaw = 0;
      window.__levi.rig.pitch = 0.3;
    });
    const h0 = await B.evaluate(() => window.__leviSnow.stats.hitBy);
    await A.keyboard.down("KeyR");
    await sleep(250);
    await A.keyboard.up("KeyR");
    const fly = await until(B, (id) => window.__leviSnow.balls.list.some((b) => b.owner === id), ids[0], 3000);
    if (!tries) check(!!fly, "B sees A's snowball in the air");
    hit = !!(await until(B, (h) => window.__leviSnow.stats.hitBy > h, h0, 3000));
  }
  check(hit, `A's snowball hits B (B's client decides; try ${tries})`);
  check(!!(await until(A, () => window.__leviSnow.stats.myHitsOnPlayers > 0, null, 4000)), "A gets B's hit report");
  await shot(B, "B_hit");
  const recs = await Promise.all(
    [A, B].map((p) =>
      p.evaluate((id) => {
        const o = {};
        for (const [k, v] of window.__rec) if (k.startsWith(id + ":")) o[k] = v;
        return o;
      }, ids[0]),
    ),
  );
  let common = 0,
    maxD = 0;
  for (const k of Object.keys(recs[0])) {
    const a = recs[0][k],
      b = recs[1][k];
    if (b)
      for (const s of Object.keys(a))
        if (b[s]) {
          common++;
          maxD = Math.max(maxD, Math.hypot(a[s][0] - b[s][0], a[s][1] - b[s][1], a[s][2] - b[s][2]));
        }
  }
  check(
    common >= 5 && maxD < 0.01,
    `the ball is at the same place on both screens at the same instants (max ${(maxD * 100).toFixed(2)} cm over ${common} steps)`,
  );
  // a tourist: laughs (and may throw back)
  // the target is asked to stand still first (onTalk: they stop and face you for a few seconds) and A waits
  // for the teleport and the snowball in hand on the game state: the old version led a walking target from a 100 ms
  // sample and threw after fixed sleeps, so on a busy machine all four balls could miss
  // (two misses on one person: the next try is at another one, e.g. a wall or a fence between us)
  const approach = () =>
    A.evaluate(() => {
      const L = window.__levi;
      const p = L.state.player,
        tried = (window.__sbTried ??= new Set());
      // not on skis (skiers carry their speed in v): a moving skier didn't stop for onTalk
      let best = null,
        bd = 1e9;
      for (const b of L.npcs.bodies)
        if ((b.role === "tourist" || b.kind === "kid") && !b.fight && b.onTalk && !tried.has(b) && typeof b.v !== "number") {
          const d = Math.hypot(b.x - p.x, b.z - p.z);
          if (d < bd) {
            bd = d;
            best = b;
          }
        }
      if (!best) return null;
      tried.add(best);
      best.onTalk(p.x, p.z);
      const a = Math.atan2(p.x - best.x, p.z - best.z);
      const to = [best.x + Math.sin(a) * 6, best.z + Math.cos(a) * 6];
      L.commands.push({ type: "teleport", x: to[0], z: to[1] });
      window.__sbT = best;
      return to;
    });
  const arrive = (to) => until(A, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 1, to, 5000);
  const tour = await approach();
  if (tour) {
    await arrive(tour);
    let laughed = false;
    for (let t = 0; t < 4 && !laughed; t++) {
      const far = await A.evaluate(() => {
        const b = window.__sbT,
          p = window.__levi.state.player;
        return Math.hypot(b.x - p.x, b.z - p.z) > 9;
      });
      // two misses, or the target walked off: the next one
      if (t === 2 || far) {
        const to = await approach();
        if (to) await arrive(to);
      }
      const r0 = await A.evaluate(() => {
        const L = window.__levi,
          b = window.__sbT,
          p = L.state.player;
        b.onTalk?.(p.x, p.z);
        L.commands.push({ type: "crime", cmd: { a: "take", w: "snowball", text: "." } });
        return window.__leviSnow.reactions.stats.playful ?? 0;
      });
      await until(A, () => window.__levi.state.crime?.weapon?.id === "snowball", null, 3000);
      await A.evaluate(() => {
        const L = window.__levi,
          S = window.__leviSnow,
          V = L.camera.position.constructor,
          b = window.__sbT,
          p = L.state.player;
        const yaw = Math.atan2(-(b.x - p.x), -(b.z - p.z));
        p.yaw = yaw;
        const from = L.crime.view.handPos(new V(), yaw);
        from.y = Math.max(from.y, p.y + 1.5);
        L.commands.push({ type: "crime", cmd: { a: "toss" } });
        S.fire(L.state, from, S.velocity(L.state, 0.1, from, yaw, new V()));
      });
      laughed = !!(await until(A, (n) => (window.__leviSnow.reactions.stats.playful ?? 0) > n, r0, 3000));
      if (!laughed)
        console.log(
          `  tourist try ${t + 1}: no laugh ${JSON.stringify(
            await A.evaluate(() => {
              const L = window.__levi,
                b = window.__sbT,
                p = L.state.player,
                S = window.__leviSnow;
              return {
                d: +Math.hypot(b.x - p.x, b.z - p.z).toFixed(2),
                role: b.role,
                kind: b.kind,
                fight: !!b.fight,
                inBodies: L.npcs.bodies.includes(b),
                weapon: L.state.crime?.weapon?.id ?? null,
                hits: S.balls.stats.hits,
                thrown: S.balls.stats.thrown,
                react: S.reactions.stats,
              };
            }),
          )}`,
        );
    }
    check(laughed, "a tourist / kid laughs it off");
  } else console.log("(no tourist nearby)");
  // ---- a tap of E where the prompt reads "E: Scoop a snowball · Hold E: Roll a snowball (snowman)" scoops one.
  // The snowman owns that prompt and hands the tap to the scoop; the R scoop above never went through it.
  const open = await A.evaluate(([ax, az]) => {
    const w = window.__levi.world,
      n = new window.__levi.camera.position.constructor();
    for (let r = 50; r < 400; r += 9)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2,
          x = ax + Math.sin(a) * r,
          z = az + Math.cos(a) * r;
        if (
          !w.isOnRoad(x, z) &&
          !w.pisteAt(x, z) &&
          w.normalAt(x, z, n).y > 0.985 &&
          !w.placement?.obstacleNear(x, z, 4) &&
          !w.placement?.nearBuilding(x, z, 6)
        )
          return [x, z];
      }
    return null;
  }, at);
  if (check(!!open, `open snow away from the arena (${open?.map((v) => v.toFixed(0))})`)) {
    await A.evaluate(([x, z]) => {
      if (window.__levi.state.crime) window.__levi.state.crime.weapon = null;
      window.__levi.commands.push({ type: "teleport", x, z });
    }, open);
    const pr = await until(
      A,
      () => {
        const t = document.querySelector(".hud-prompt")?.innerText ?? "";
        return /Scoop a snowball/.test(t) && /Roll a snowball/.test(t) ? t : null;
      },
      null,
      5000,
    );
    check(!!pr, `the prompt offers the scoop on E and the snowman on Hold E (${JSON.stringify(pr)})`);
    await A.keyboard.down("KeyE");
    await sleep(100);
    await A.keyboard.up("KeyE");
    check(!!(await until(A, () => window.__levi.state.crime?.weapon?.id === "snowball", null, 3000)), "a tap of E scoops a snowball");
  }
  // ---- Lumisota: A starts, B joins
  await A.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z }), at);
  await until(A, ([x, z]) => Math.hypot(window.__levi.state.player.x - x, window.__levi.state.player.z - z) < 1, at, 5000);
  await A.evaluate(() => {
    window.__leviSnow.fight.debugRoundS = 40;
    if (window.__levi.state.crime) window.__levi.state.crime.weapon = null;
  });
  check(await A.evaluate(() => window.__leviSnow.fightRun(window.__levi.state)), "A starts a Lumisota");
  // A's match by its key: during the daily "snowfight" happening a scheduled match runs at the square (spot
  // 0) too, and [...matches][0] was that one: the roster check and the teleport to the forts went to the wrong match
  const mkey = await A.evaluate(() => window.__leviSnow.debug().match?.key ?? 0);
  check(!!(await until(B, (k) => window.__leviSnow.fight.matches.has(k), mkey, 4000)), "B's client has the match");
  await B.evaluate(() => window.__leviSnow.fightRun(window.__levi.state));
  const both = await untilNode(async () => {
    const r = await Promise.all(
      [A, B].map((p) =>
        p.evaluate((k) => {
          const F = window.__leviSnow.fight,
            m = F.matches.get(k);
          return m ? { key: m.key, players: [...F.players(m)].sort() } : null;
        }, mkey),
      ),
    );
    return r[0] && r[1] && r[0].players.length === 2 && JSON.stringify(r[0]) === JSON.stringify(r[1]) ? r : null;
  }, 6000);
  check(
    !!both && new Set(both[0].players.map((x) => x[1])).size === 2,
    `same match + roster on both screens, opposite teams ${JSON.stringify(both?.[0]?.players)}`,
  );
  const hud = await until(
    B,
    () => {
      const e = document.querySelector(".sb-hud");
      return e && e.style.display !== "none" ? e.textContent : null;
    },
    null,
    3000,
  );
  check(!!hud && /LUMISOTA/.test(hud), `match HUD shows: "${hud}"`);
  await Promise.all(
    [A, B].map((p) =>
      p.evaluate(() => {
        window.__leviClock.debugOffsetMs += 19000;
      }),
    ),
  );
  const rnd = await Promise.all([A, B].map((p) => until(p, () => window.__leviSnow.debug().match?.phase === "round", null, 5000)));
  check(rnd[0] && rnd[1], "round 1 on both screens");
  const pos = await A.evaluate((k) => {
    const m = window.__leviSnow.fight.matches.get(k),
      s = m.spot;
    return [s.x - s.az * 3, s.z + s.ax * 3];
  }, mkey);
  await A.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z }), pos);
  await B.evaluate(([x, z]) => window.__levi.commands.push({ type: "teleport", x, z: z - 10 }), pos);
  await until(
    A,
    ([x, z]) => {
      const r = [...window.__leviNet.remotes.map.values()][0],
        p = window.__levi.state.player;
      return !!r?.cur && Math.hypot(r.cur.x - x, r.cur.z - (z - 10)) < 0.4 && Math.hypot(p.x - x, p.z - z) < 0.4;
    },
    pos,
    15000,
  );
  let out = false;
  for (let t = 0; t < 4 && !out; t++) {
    await A.keyboard.down("KeyR");
    await sleep(100);
    await A.keyboard.up("KeyR");
    await until(A, () => window.__levi.state.crime?.weapon?.id === "snowball", null, 3000);
    await A.evaluate(() => {
      const p = window.__levi.state.player;
      p.yaw = 0;
      p.vx = p.vz = 0;
      window.__levi.rig.yaw = 0;
      window.__levi.rig.pitch = 0.3;
    });
    await A.keyboard.down("KeyR");
    await sleep(250);
    await A.keyboard.up("KeyR");
    out = !!(await until(B, () => window.__leviSnow.outNow() > 0, null, 3000));
  }
  check(out, "a hit puts B out of the round for a moment");
  check(
    !!(await until(
      A,
      ([id, k]) => {
        const F = window.__leviSnow.fight,
          m = F.matches.get(k);
        return !!m && F.playerOut(m, id) > 0;
      },
      [ids[1], mkey],
      3000,
    )),
    "A sees B out too",
  );
  await shot(B, "B_out");
  await sleep(1500);
  const sc = await Promise.all([A, B].map((p) => p.evaluate(() => window.__leviSnow.debug().match.score)));
  check(JSON.stringify(sc[0]) === JSON.stringify(sc[1]) && sc[0][0] + sc[0][1] > 0, `the same score on both screens (${sc[0].join("–")} / ${sc[1].join("–")})`);
  checkNoErrors("A", A);
  checkNoErrors("B", B);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

// (sit)(solid2) Sitting and the newly solid props. A walks into the mölkky sign post (stopped, and its "E to play"
// works there), sits on a street bench (E), is seen seated by B, stands up (W and E); B takes the bench's other
// half; at a terrace chair E sits and Hold E picks the chair up.
// (npcsit) NPC sitters share the slots: an NPC's slot is never offered, the free half next to it is ("Sit down" beats
// "Talk to"), the other client (per-client pedestrians) does not see that NPC and may sit there (A's NPC gets up), a
// full bench offers nothing, a knocked-over bench tips its sitter, a gunshot scares sitters off, a picked-up chair
// gets its sitter up.
// (npcsit2) The scheduled sitters (src/npc/sitSchedule.ts) are the same on both clients: the same schedule, the same
// person seated on the same slot doing the same; scared off on one client, they leave on the other too.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, untilNode, shot, watchErrors, checkNoErrors, boot } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
async function player() {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const page = watchErrors(await ctx.newPage());
  return boot(page, { online: true });
}
const [A, B] = await Promise.all([player(), player()]);
const tp = (P, x, z, yaw) =>
  P.evaluate(
    (a) => {
      window.__levi.commands.push({ type: "teleport", ...a });
      window.__levi.rig.yaw = a.yaw;
    },
    { x, z, yaw },
  );
const prompt = (P) => P.evaluate(() => document.querySelector(".hud-prompt")?.innerText ?? "");
// (npcsit) no NPC sits down on its own during this test (planted ones only): the bench checks stay deterministic
for (const P of [A, B])
  await P.evaluate(() => {
    window.__npcsit.enabled = false;
    window.__npcsit.clear();
  });

// --- the mölkky sign post blocks a walker; its E still offers the game
const post = await A.evaluate(() => window.__thinSolids.tagged.find((q) => q.tag === "molkkySign") ?? null);
if (check(!!post, "mölkky sign post registered as a thin solid")) {
  const yaw = 0.3,
    fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  await tp(A, post.x - fx * 2.4, post.z - fz * 2.4, yaw);
  await A.waitForTimeout(500);
  await A.evaluate(
    ({ x, z, yaw }) => {
      window.__walkMin = 1e9;
      const f = () => {
        const p = window.__levi.state.player;
        window.__walkMin = Math.min(window.__walkMin, Math.hypot(p.x - x, p.z - z));
        window.__levi.rig.yaw = yaw;
        if (!window.__walkStop) requestAnimationFrame(f);
      };
      window.__walkStop = false;
      f();
    },
    { x: post.x, z: post.z, yaw },
  );
  await A.keyboard.down("KeyW");
  await A.waitForTimeout(1600);
  await A.keyboard.up("KeyW");
  const min = await A.evaluate(() => ((window.__walkStop = true), window.__walkMin));
  check(min > 0.25, `walking into the post stops at it (closest ${min.toFixed(2)} m)`);
  await A.waitForTimeout(400);
  check(/mölkky/i.test(await prompt(A)), `E at the sign offers mölkky (${JSON.stringify(await prompt(A))})`);
}

// --- a street bench: E sits, B sees it, W stands up
const seat = await A.evaluate(() => {
  const p = window.__levi.state.player;
  let b = null,
    bd = 1e9;
  for (const s of window.__seats.seatsNear(p.x, p.z, 900))
    if (/^b\d/.test(s.key)) {
      const d = Math.hypot(s.x - p.x, s.z - p.z);
      if (d < bd) {
        bd = d;
        b = { ...s };
      }
    }
  return b;
});
if (check(!!seat, "a street bench is a seat")) {
  const fx = -Math.sin(seat.yaw),
    fz = -Math.cos(seat.yaw);
  const s0 = await A.evaluate((s) => window.__seats.slotAt(s, 0), seat),
    s1 = await A.evaluate((s) => window.__seats.slotAt(s, 1), seat);
  await tp(A, s0.x + fx * 0.7, s0.z + fz * 0.7, seat.yaw + Math.PI);
  await A.waitForTimeout(800);
  check(/Sit down/.test(await prompt(A)), `prompt at the bench (${JSON.stringify(await prompt(A))})`);
  await A.keyboard.press("KeyE");
  const sat = await until(A, () => window.__levi.state.player.bench, null, 4000);
  check(!!sat, `E sits down (${sat?.key})`);
  check(!!(await until(A, () => window.__levi.avatar.pose.crouch > 0.25, null, 3000)), "seated pose (hips down to the seat)");
  // a passer-by walks right into the seated player: no shove off the seat
  const bumped = await A.evaluate(async () => {
    const L = window.__levi,
      p = L.state.player;
    const w = L.npcs.pedestrians.nearestWalker(p.x, p.z);
    if (!w) return null;
    const key = p.bench?.key ?? null;
    let overlapped = 0;
    const t0 = performance.now();
    while (performance.now() - t0 < 1500) {
      // pressed against the sitter's front, inside the player's body radius
      w.x = p.x - Math.sin(p.yaw) * 0.25;
      w.z = p.z - Math.cos(p.yaw) * 0.25;
      overlapped++;
      await new Promise((r) => requestAnimationFrame(r));
    }
    return { key, after: L.state.player.bench?.key ?? null, overlapped };
  });
  check(
    !!bumped && bumped.overlapped > 10 && bumped.after === bumped.key,
    `a walker pressed against the sitter does not push them off the seat (${JSON.stringify(bumped)})`,
  );
  const em = await A.evaluate(() => {
    window.__levi.wheels.start(1);
    return window.__levi.wheels.emote;
  });
  check(em === 0, "no emotes while seated");
  const idA = await A.evaluate(() => window.__leviNet.selfId);
  const seen = await untilNode(
    () =>
      B.evaluate((id) => {
        const r = window.__leviNet.remotes.map.get(id);
        return !!r?.cur && (r.cur.flags & 16) !== 0 && r.pose.crouch > 0.2;
      }, idA),
    15000,
    200,
  );
  check(!!seen, "B sees A sitting (walk mode + seated bit, seated pose)");
  // B takes the other half of the bench (A's slot is taken)
  await tp(B, s1.x + fx * 0.7, s1.z + fz * 0.7, seat.yaw + Math.PI);
  await B.waitForTimeout(900);
  await B.keyboard.press("KeyE");
  const bs = await until(B, () => window.__levi.state.player.bench?.key, null, 4000);
  check(!!bs && bs !== sat?.key, `B sits on the other half (${bs} next to ${sat?.key})`);
  await shot(B, "bench_two");
  await A.keyboard.down("KeyW");
  await A.waitForTimeout(250);
  await A.keyboard.up("KeyW");
  const up = await A.evaluate(() => {
    const p = window.__levi.state.player;
    return { bench: p.bench ?? null, x: p.x, z: p.z };
  });
  check(!up.bench && (up.x - s0.x) * fx + (up.z - s0.z) * fz > 0.4, "W stands up in front of the bench");
  await B.keyboard.press("KeyE");
  check(!!(await until(B, () => !window.__levi.state.player.bench, null, 3000)), "E stands up");
}

// --- (npcsit) NPC sitters share the slots with players
const plantOn = (P, seat, i, act = "phone") =>
  P.evaluate(({ seat, i, act }) => window.__levi.npcs.pedestrians.plantSitter(seat, i, act, 600), { seat, i, act });
const npcSlots = (P) =>
  P.evaluate(() =>
    window.__npcsit
      .snapshot()
      .filter((q) => q.phase === 2)
      .map((q) => q.slot),
  );
// B is still standing in front of the first bench: within 2.6 m (social/give.ts GIVE_RANGE) B would rightly be A's E
// ("Give something to B"), so the NPC bench is one with nobody else in front of it
const bench2 = await A.evaluate(
  (other) => {
    const p = window.__levi.state.player;
    const clear = (s) => Math.hypot(s.x - other.x, s.z - other.z) > 6;
    const l = window.__seats.seatsNear(p.x, p.z, 400).filter((s) => /^b\d/.test(s.key) && window.__seats.slotsOf(s) === 2 && clear(s));
    l.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    return l[0] ? { ...l[0] } : null;
  },
  await B.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z })),
);
if (check(!!bench2, "a two-seat bench for the NPC checks")) {
  const fx = -Math.sin(bench2.yaw),
    fz = -Math.cos(bench2.yaw);
  const q0 = await A.evaluate((s) => window.__seats.slotAt(s, 0), bench2),
    q1 = await A.evaluate((s) => window.__seats.slotAt(s, 1), bench2);
  await tp(A, q1.x + fx * 0.75, q1.z + fz * 0.75, bench2.yaw + Math.PI);
  await A.waitForTimeout(800);
  await A.evaluate(() => window.__npcsit.clear());
  const k0 = await plantOn(A, bench2, 0);
  check(k0 === `${bench2.key}:0` && (await A.evaluate((k) => window.__seats.npcSeated(k), k0)), `an NPC sits on ${k0} (hard claim in seats.ts)`);
  await A.waitForTimeout(600);
  // drawn on the bench: hips over the slats at the seat's height, boots on the snow and not in it
  const legs = await A.evaluate(
    ({ k0, kid }) => {
      const l = window.__npcsit.seatedLegs().find((q) => q.slot === k0);
      const P = window.__levi.impacts.props;
      P.build?.();
      const b = P.list?.[kid] ?? null;
      return l && b ? { ...l, bx: b.x, bz: b.z, by: b.y, yaw: b.yaw } : (l ?? null);
    },
    { k0, kid: bench2.kid },
  );
  if (check(!!legs, `the NPC's seated legs are reported (${k0})`)) {
    if (legs.bx !== undefined) {
      const rx = legs.x - legs.bx,
        rz = legs.z - legs.bz;
      // bench frame: local +x along the slats, local +z its front
      const along = rx * Math.cos(legs.yaw) - rz * Math.sin(legs.yaw),
        across = rx * Math.sin(legs.yaw) + rz * Math.cos(legs.yaw);
      check(
        Math.abs(along) < 0.86 && Math.abs(across) < 0.25,
        `the NPC's hips are over the bench (${along.toFixed(2)} m along, ${across.toFixed(2)} m across)`,
      );
      check(
        Math.abs(legs.ground + legs.h - (legs.by + 0.48)) < 0.03,
        `it sits at the slats' height (${(legs.ground + legs.h - legs.by).toFixed(2)} m above the bench's base)`,
      );
    }
    check(
      Math.abs(legs.hipY - (legs.ground + legs.h + 0.1)) < 0.02,
      `its hips are on the seat (${(legs.hipY - legs.ground).toFixed(2)} m up, seat ${legs.h.toFixed(2)} m)`,
    );
    // a child's feet may dangle; nobody's go into the ground
    const reach = legs.scale >= 0.85 ? 0.08 : 0.5;
    check(
      legs.soleY > legs.ground - 0.01 && legs.soleY < legs.ground + reach,
      `its feet rest on the ground (soles ${(legs.soleY - legs.ground).toFixed(3)} m above it, size ${legs.scale.toFixed(2)})`,
    );
  }
  const f = await A.evaluate(() => window.__sit.find(window.__levi.state)?.key ?? null);
  check(f === `${bench2.key}:1`, `"Sit down" offers the free half, not the NPC's (${f})`);
  check(/^E: Sit down/.test(await prompt(A)), `at the free half "Sit down" is the E action (${JSON.stringify(await prompt(A))})`);
  check(!(await npcSlots(B)).includes(k0), "B does not have A's NPC (pedestrians are per client)");
  await A.keyboard.press("KeyE");
  check((await until(A, () => window.__levi.state.player.bench?.key, null, 4000)) === `${bench2.key}:1`, "A sits down next to the NPC");
  await shot(A, "npc_neighbour");
  // B (no NPC there on its client) sits on the NPC's slot: on A the NPC gets up
  await tp(B, q0.x + fx * 0.75, q0.z + fz * 0.75, bench2.yaw + Math.PI);
  await B.waitForTimeout(900);
  await B.keyboard.press("KeyE");
  check((await until(B, () => window.__levi.state.player.bench?.key, null, 4000)) === k0, `B sits on ${k0} (free on B's client)`);
  const up = await until(A, (k) => !window.__seats.claims.has(k) || null, k0, 15000);
  check(!!up, "A's NPC gets up when B sits on its slot (and frees it)");
  check((await plantOn(A, bench2, 0)) === null, "no NPC can be put on a slot a remote player sits on");
  await A.keyboard.press("KeyE");
  await B.keyboard.press("KeyE");
  await until(A, () => !window.__levi.state.player.bench, null, 3000);
  await until(B, () => !window.__levi.state.player.bench, null, 3000);
  // a full bench: nothing to sit on
  await A.waitForTimeout(1500);
  await A.evaluate(() => window.__npcsit.clear());
  const full = [await plantOn(A, bench2, 0), await plantOn(A, bench2, 1)];
  await tp(A, q1.x + fx * 0.75, q1.z + fz * 0.75, bench2.yaw + Math.PI);
  await A.waitForTimeout(800);
  check(
    full.every(Boolean) && (await A.evaluate(() => window.__sit.find(window.__levi.state, true))) === null,
    `a bench full of NPCs offers no seat (${full})`,
  );
  // a gunshot (the guns' panic call) scares at least one off; their slots are freed
  const st0 = await A.evaluate(() => window.__npcsit.stats.interrupted);
  await A.evaluate(() => {
    const p = window.__levi.state.player;
    for (let i = 0; i < 3; i++) window.__levi.npcs.panic(p.x, p.z, 45, ["!"]);
  });
  const scared = await until(A, (n) => window.__npcsit.stats.interrupted > n || null, st0, 3000);
  const freed = await A.evaluate((keys) => keys.filter((k) => !window.__seats.claims.has(k)).length, full);
  check(!!scared && freed > 0, `a gunshot gets sitters up and running (${freed} slot(s) freed)`);
  // a knocked-over bench tips its sitter
  const walker = await until(
    A,
    () => {
      const p = window.__levi.state.player;
      return window.__levi.npcs.pedestrians.nearestWalker(p.x, p.z) ? true : null;
    },
    null,
    8000,
  );
  check(!!walker, "a fleeing walker becomes available to plant on the bench");
  await A.evaluate(() => window.__npcsit.clear());
  const kb = await plantOn(A, bench2, 0, "rest");
  const knocked = await A.evaluate((kid) => {
    const P = window.__levi.impacts.props;
    P.build?.(); // (lazy: the knockables grid is built on first use)
    const k = P.list?.[kid] ?? null;
    return k ? P.knock(k, 1, 0, 4) : false;
  }, bench2.kid);
  if (knocked) {
    const tipped = await until(A, () => window.__npcsit.stats.tipped > 0 || null, null, 6000);
    const held = await A.evaluate((k) => window.__seats.claims.has(k), kb);
    check(!!tipped && !held, `a knocked-over bench tips its sitter off (slot freed; sitter ${kb}, tipped ${!!tipped}, slot held ${held})`);
  } else console.log("(no knock handle: tipping not checked)");
}

// --- the hotel square's planters: a sitter sits on the timber rim with its feet on the paving; where the rim is sunk
// into the sloping square (or stands too high above it) there is no seat and E offers none
{
  await A.evaluate(() => window.__npcsit.clear());
  const rim = await A.evaluate(() => {
    const W = window.__levi.world,
      S = window.__seats;
    const home = W.features.spawns.find((s) => s.id === "village");
    const ok = [],
      no = [];
    for (const s of S.seatsNear(home.x, home.z, 60).filter((s) => s.key.startsWith("tori:")))
      for (let i = 0; i < S.slotsOf(s); i++) {
        const q = S.slotAt(s, i);
        (S.sittable(S.slotHeight(s, W.heightAt(q.x, q.z))) ? ok : no).push({ seat: { ...s }, i, x: q.x, z: q.z });
      }
    return { ok, no };
  });
  check(rim.ok.length > 0, `the planters' rims are seats (${rim.ok.length} slots, ${rim.no.length} sunk or too high)`);
  if (rim.ok.length) {
    const r = rim.ok[0];
    const fx = -Math.sin(r.seat.yaw),
      fz = -Math.cos(r.seat.yaw);
    await tp(A, r.x + fx * 4, r.z + fz * 4, r.seat.yaw + Math.PI);
    await A.waitForTimeout(600);
    const k = await plantOn(A, r.seat, r.i, "rest");
    await A.waitForTimeout(600);
    const l = await A.evaluate((k) => window.__npcsit.seatedLegs().find((q) => q.slot === k) ?? null, k);
    if (check(!!l, `an NPC sits on the planter rim (${k})`)) {
      check(Math.abs(l.hipY - (l.ground + l.h + 0.1)) < 0.02, `its hips are on the rim (${l.h.toFixed(2)} m up)`);
      check(l.soleY > l.ground - 0.01, `its feet are not below the paving (soles ${(l.soleY - l.ground).toFixed(3)} m above it)`);
    }
    await shot(A, "planter_sitter");
  }
  if (rim.no.length) {
    const r = rim.no[0];
    const fx = -Math.sin(r.seat.yaw),
      fz = -Math.cos(r.seat.yaw);
    await tp(A, r.x + fx * 0.7, r.z + fz * 0.7, r.seat.yaw + Math.PI);
    await A.waitForTimeout(800);
    const f = await A.evaluate(() => window.__sit.find(window.__levi.state, true)?.key ?? null);
    check(f !== `${r.seat.key}:${r.i}`, `a sunk part of the rim is no seat (offered ${f})`);
    check((await plantOn(A, r.seat, r.i)) === null, "and no NPC is put there");
  }
  await A.evaluate(() => window.__npcsit.clear());
}

// --- hot tubs are seats for players and NPCs, with the same occupancy as every other outdoor seat
{
  await A.evaluate(() => window.__npcsit.clear());
  const tub = await A.evaluate(() => {
    const p = window.__levi.state.player;
    const S = window.__seats;
    const l = S.seatsNear(p.x, p.z, 1e4).filter((s) => s.key.startsWith("y:hotTubs:"));
    l.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
    return l[0] ? { ...l[0] } : null;
  });
  if (check(!!tub, "a village hot tub has usable places")) {
    const fx = -Math.sin(tub.yaw),
      fz = -Math.cos(tub.yaw);
    await tp(A, tub.x - fx * 1.0, tub.z - fz * 1.0, tub.yaw);
    await A.waitForTimeout(800);
    check(/Get in the hot tub/.test(await prompt(A)), `the tub offers its player action (${JSON.stringify(await prompt(A))})`);
    await A.keyboard.press("KeyE");
    const sat = await until(A, () => window.__levi.state.player.bench, null, 4000);
    check(sat?.key === `${tub.key}:0`, `E gets the player into the water (${sat?.key})`);
    const bareA = await until(A, () => window.__levi.avatar.renderedLook.bare || null, null, 3000);
    check(!!bareA, "the local player changes from winter clothes to the bathing outfit in the tub");
    const aId = await A.evaluate(() => window.__leviNet.selfId);
    const bareB = await until(B, (id) => window.__leviNet.remotes.map.get(id)?.renderedLook.bare || null, aId, 4000);
    check(!!bareB, "the other multiplayer client sees the same bathing outfit");
    const out = await until(A, () => (document.querySelector(".hud-prompt")?.innerText.includes("Get out of the hot tub") ? true : null), null, 3000);
    check(!!out, `the occupied tub offers a matching way out (${JSON.stringify(await prompt(A))})`);
    await shot(A, "hot_tub");
    await A.keyboard.press("KeyE");
    const stood = await until(
      A,
      () => (!window.__levi.state.player.bench ? { x: window.__levi.state.player.x, z: window.__levi.state.player.z } : null),
      null,
      4000,
    );
    check(!!stood && (stood.x - tub.x) * -fx + (stood.z - tub.z) * -fz > 0.8, "E gets the player out of the hot tub to a clear spot outside");
    const dressedA = await until(A, () => (!window.__levi.avatar.renderedLook.bare ? true : null), null, 3000);
    check(!!dressedA, "the local player's normal outfit comes back after getting out");
    const dressedB = await until(B, (id) => (!window.__leviNet.remotes.map.get(id)?.renderedLook.bare ? true : null), aId, 4000);
    check(!!dressedB, "the multiplayer client sees the normal outfit restored too");
    const npc = await plantOn(A, tub, 0, "rest");
    check(npc === `${tub.key}:0`, `an NPC can use the same hot-tub place (${npc})`);
    check(
      (await until(A, (k) => window.__npcsit.snapshot().some((q) => q.slot === k && q.phase === 2) || null, npc, 4000)) !== null,
      "the NPC settles into the hot tub",
    );
    check(
      await until(A, (k) => window.__levi.npcs.pedestrians.renderedSitterBare(k) || null, npc, 3000),
      "the seated NPC is rendered in the sauna look in the hot tub",
    );
    await A.evaluate((seat) => window.__npcsit.upAll(seat), tub.key);
    check(
      await until(
        A,
        (k) => {
          const exiting = window.__npcsit.snapshot().some((q) => q.slot === k && q.phase === 3);
          return exiting && !window.__levi.npcs.pedestrians.renderedSitterBare(k) ? true : null;
        },
        npc,
        3000,
      ),
      "the NPC has its normal outfit again while leaving the hot tub",
    );
    check(
      !(await A.evaluate((key) => window.__sit.find(window.__levi.state, true)?.key === `${key}:0`, tub.key)),
      "a player is not offered the NPC's occupied hot-tub place",
    );
    await A.evaluate(() => window.__npcsit.clear());
  }
}

// --- (npcsit2) the shared seat schedule: on both clients the same person sits on the same slot doing the same thing
{
  for (const P of [A, B]) await P.evaluate(() => window.__npcsit.clear());
  // the same world time on both (lunch: picnic tables / benches busy), the same spot by the village square
  const target = await A.evaluate((m) => {
    // (npcsit2) a world day at `hour` with no blizzard / cold snap event (the schedule keeps people off the seats then)
    const W = window.__npcsit.schedInfo().now,
      S = window.__npcsit,
      c = window.__leviClock;
    for (let d = 0; d < 30; d++) {
      const t = Math.floor(W / 1440) * 1440 + d * 1440 + m;
      if (t < W) continue;
      if (
        [0, 200, 400].every((o) => {
          const w = S.wxAt?.(t + o);
          return !w || (w.kind !== "blizzard" && w.kind !== "cold");
        })
      ) {
        c.debugOffsetMs += (t - W) * 1000;
        return t;
      }
    }
    const add = (((m - (W % 1440)) % 1440) + 1440) % 1440;
    c.debugOffsetMs += add * 1000;
    return W + add;
  }, 12.5 * 60);
  await B.evaluate(
    (o) => {
      window.__leviClock.debugOffsetMs = o;
    },
    await A.evaluate(() => window.__leviClock.debugOffsetMs),
  );
  const sq = await A.evaluate(() => {
    const V = [-1450, -1800],
      all = window.__seats.seatsNear(V[0], V[1], 600).filter((s) => /^b\d/.test(s.key));
    const sq = all.find((b) => all.filter((o) => o !== b && Math.hypot(o.x - b.x, o.z - b.z) < 16).length >= 3) ?? all[0];
    return sq ? { x: sq.x, z: sq.z, yaw: sq.yaw } : null;
  });
  const fx = -Math.sin(sq.yaw),
    fz = -Math.cos(sq.yaw);
  for (const P of [A, B]) {
    await P.evaluate(() => {
      window.__npcsit.enabled = true;
    });
    await tp(P, sq.x + fx * 9, sq.z + fz * 9, sq.yaw + Math.PI); // (a teleport: late visits are placed seated)
  }
  const sched = (P, t) =>
    P.evaluate(
      ({ x, z, t }) =>
        window.__npcsit
          .visitsNear(x, z, 120, t)
          .map((v) => `${v.id}/${v.seed}/${v.act}/${v.start.toFixed(2)}`)
          .join(" "),
      { x: sq.x, z: sq.z, t },
    );
  // Compared once, when both clients are in the same schedule window (B's clock offset was set a moment ago), for a
  // window with visits near the square: the one under way can have none, and an empty list on A failed the check.
  // both clients must show the new world time first: right after the offsets were set, a client that had not drawn a
  // frame since still showed the old time, and two old windows compared equal
  const win = (P, t) => P.evaluate((t) => window.__npcsit.schedInfo().now >= t - 1 && window.__npcsit.schedInfo().k, t);
  await untilNode(async () => {
    const [a, b] = [await win(A, target), await win(B, target)];
    return a !== false && a === b;
  }, 5000);
  let t0 = Math.floor(await A.evaluate(() => window.__npcsit.schedInfo().now));
  for (let i = 0; i < 10 && !(await sched(A, t0)); i++) t0 += 120;
  const sa = await sched(A, t0),
    sb = await sched(B, t0);
  const nv = sa ? sa.split(" ").length : 0;
  check(nv > 0 && sa === sb, `the same seat schedule on both clients (${nv} visits near the square${sa === sb ? "" : `; A ${sa} | B ${sb}`})`);
  // a sitter seated on both: same visit, looks seed, slot, activity, and the same time since it sat down (shared clock)
  const common = await untilNode(
    async () => {
      const a = await A.evaluate(() => window.__npcsit.snapshot().filter((q) => q.id && q.phase === 2));
      const b = await B.evaluate(() => window.__npcsit.snapshot().filter((q) => q.id && q.phase === 2));
      const both = a.filter((q) =>
        b.some((w) => w.id === q.id && w.vseed === q.vseed && w.slot === q.slot && w.act === q.act && Math.abs(w.seed - q.seed) < 1e-6),
      );
      return both.length ? both : null;
    },
    45000,
    500,
  );
  check(!!common, `a scheduled sitter is the same person on the same slot doing the same on A and B (${common?.map((q) => `${q.slot} ${q.act}`).join(", ")})`);
  if (common) {
    // A scares it off: it gets up and leaves on B too (relayed over the quest relay)
    const id = common[0].id;
    await A.evaluate((id) => {
      const S = window.__npcsit;
      const p = S.list.find((q) => q.st?.visit && `${q.st.visit.seat}|${q.st.visit.slot}|${q.st.visit.k % 1e6}` === id);
      if (p) S.brawl().scare(p, 4);
    }, id);
    const left = await until(B, (id) => !window.__npcsit.snapshot().some((q) => q.id === id) || null, id, 6000);
    check(!!left, `scared off on A: it gets up and goes on B too (${id})`);
  }
  for (const P of [A, B])
    await P.evaluate(() => {
      window.__npcsit.enabled = false;
      window.__npcsit.clear();
    });
}

// --- a terrace chair: E sits, Hold E picks it up
// (npcsit2) a world event's E action (the polttarit dare near a bar) can outrank "Sit on the chair": take the first
// chair whose prompt is the chair's own
async function plainChair(P, skip = null) {
  const chairs = await P.evaluate(() => window.__levi.crime.spots.weapons.filter((w) => w.w === "chair"));
  for (const c of chairs.slice(0, 8)) {
    if (c.key === skip) continue;
    const fx = -Math.sin(c.yaw),
      fz = -Math.cos(c.yaw);
    await tp(P, c.x + fx * 0.8, c.z + fz * 0.8, c.yaw + Math.PI);
    await P.waitForTimeout(900);
    if (/Sit on the chair/.test(await prompt(P))) return c;
  }
  return chairs.find((c) => c.key !== skip) ?? null;
}
const chair = await plainChair(A);
if (check(!!chair, "a terrace chair")) {
  const fx = -Math.sin(chair.yaw),
    fz = -Math.cos(chair.yaw);
  await tp(A, chair.x + fx * 0.8, chair.z + fz * 0.8, chair.yaw + Math.PI);
  await A.waitForTimeout(900);
  const pr = await prompt(A);
  check(/Sit on the chair/.test(pr) && /Hold E.*chair/i.test(pr), `chair prompt: sit, hold to pick up (${JSON.stringify(pr)})`);
  await A.keyboard.press("KeyE");
  check(!!(await until(A, () => window.__levi.state.player.bench, null, 4000)), "sits on the chair");
  await A.keyboard.press("KeyE");
  await until(A, () => !window.__levi.state.player.bench, null, 3000);
  await tp(A, chair.x + fx * 0.8, chair.z + fz * 0.8, chair.yaw + Math.PI);
  await A.waitForTimeout(900);
  await A.keyboard.down("KeyE");
  await A.waitForTimeout(700);
  await A.keyboard.up("KeyE");
  check((await until(A, () => window.__levi.state.crime?.weapon?.id, null, 3000)) === "chair", "Hold E picks the chair up");
}
// (npcsit) B: an NPC on a terrace chair: no "Sit on the chair"; Hold E takes the chair and the NPC gets up, cross
const chair2 = await plainChair(B, chair?.key ?? null); // (npcsit2) no event prompt in the way
if (check(!!chair2, "a second terrace chair")) {
  const fx = -Math.sin(chair2.yaw),
    fz = -Math.cos(chair2.yaw);
  await tp(B, chair2.x + fx * 0.8, chair2.z + fz * 0.8, chair2.yaw + Math.PI);
  await B.waitForTimeout(900);
  await B.evaluate(() => window.__npcsit.clear());
  const ck = await B.evaluate(
    (c) =>
      window.__levi.npcs.pedestrians.plantSitter(
        { key: c.key, x: c.x + Math.sin(c.yaw) * 0.03, z: c.z + Math.cos(c.yaw) * 0.03, yaw: c.yaw, h: 0.47 },
        -1,
        "drink",
        600,
      ),
    chair2,
  );
  await B.waitForTimeout(500);
  check(ck === chair2.key && !(await B.evaluate(() => window.__sit.find(window.__levi.state, true))), `an NPC on the chair: no seat offered (${ck})`);
  const an0 = await B.evaluate(() => window.__npcsit.stats.annoyed);
  await B.keyboard.down("KeyE");
  await B.waitForTimeout(700);
  await B.keyboard.up("KeyE");
  const got = await until(B, () => window.__levi.state.crime?.weapon?.id, null, 3000);
  const cross = await until(B, (n) => window.__npcsit.stats.annoyed > n || null, an0, 3000);
  check(
    got === "chair" && !!cross && !(await B.evaluate((k) => window.__seats.claims.has(k), ck)),
    "Hold E takes the chair from under the NPC: it gets up, cross",
  );
}
checkNoErrors("A", A);
checkNoErrors("B", B);
await finish(browser);

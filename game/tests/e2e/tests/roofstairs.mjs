// (roofstairs) Roof stairs and ladders, two players in one room:
//  - A walks up a stair tower with W (the test only turns the camera at each landing), flight by flight to the top
//    landing, over the bridge and onto the roof: the feet end at the roof's height, up on it;
//  - B draws A up there at that height (positions sync; no protocol change);
//  - A climbs the wall ladder up the player's hotel with Space; B draws A climbing it (it goes out as a hang), and A
//    ends on the hotel's roof edge;
//  - A walks up to a cabin's wall ladder, Space climbs it onto the roof walkway, walking back off the edge at the
//    ladder climbs down to the ground on the feet.
// SKIP in a build with `roofstairs` off (VITE_FLAGS=-roofstairs).
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, exception, finish, shot, skipFlagOff, until, untilNode, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const player = async () => watchErrors(await (await browser.newContext({ viewport: { width: 1100, height: 650 } })).newPage());
  const [A, B] = await Promise.all([player(), player()]);
  await Promise.all([A, B].map((p) => boot(p, { query: "&lowgfx=1", online: true })));
  if (!(await A.evaluate(() => !!window.__levi.roofStairs))) await skipFlagOff(browser, "roofstairs");
  await A.evaluate(() => {
    window.__leviNet.arrivePending = 0;
  });

  // the tallest tower and the path up it: lane A up, across each landing, lane B back, … then over the bridge
  const way = await A.evaluate(() => {
    const { plan } = window.__levi.roofStairs;
    const a = plan.list.filter((x) => x.kind === "stairs").reduce((m, x) => (!m || x.top - x.foot > m.top - m.foot ? x : m), null);
    if (!a) return null;
    const P = (s, d) => [a.ox + a.ux * s + a.nx * d, a.oz + a.uz * s + a.nz * d];
    const W = a.lane,
      D = a.land,
      L = a.run;
    const dA = a.gap + 1.5 * W,
      dB = a.gap + 0.5 * W;
    const pts = [P(D + 0.3, dA)];
    for (let k = 0; k < a.flights; k++) {
      const up = k % 2 === 0,
        d = up ? dA : dB,
        s = up ? D + L + 0.55 : D - 0.55;
      pts.push(P(s, d));
      pts.push(k < a.flights - 1 ? P(s, up ? dB : dA) : P(s, -1.2));
    }
    return { a, start: P(-1.2, dA), pts, yaw: Math.atan2(-a.ux, -a.uz) };
  });
  if (!check(!!way, "a building with a stair tower")) await finish(browser);
  const { a } = way;
  console.log(`tower: ${a.flights} flights of ${a.rise.toFixed(2)} m, foot ${a.foot.toFixed(1)}, roof ${a.top.toFixed(1)}`);
  await A.evaluate((w) => {
    window.__levi.commands.push({ type: "teleport", x: w.start[0], z: w.start[1], yaw: w.yaw });
    window.__levi.rig.yaw = w.yaw;
  }, way);
  await until(A, (w) => Math.hypot(window.__levi.state.player.x - w.start[0], window.__levi.state.player.z - w.start[1]) < 0.5, way, 5000);
  await A.waitForTimeout(500);

  // steer: each frame the camera faces the next point; W is held; the point is passed within 0.35 m
  await A.evaluate((pts) => {
    const st = (window.__stairWalk = { i: 0, maxY: -1e9, stop: false });
    const f = () => {
      const p = window.__levi.state.player;
      const q = pts[st.i];
      if (q && Math.hypot(q[0] - p.x, q[1] - p.z) < 0.35) st.i++;
      const t = pts[st.i];
      if (t) window.__levi.rig.yaw = Math.atan2(-(t[0] - p.x), -(t[1] - p.z));
      st.maxY = Math.max(st.maxY, p.y);
      if (!st.stop) requestAnimationFrame(f);
    };
    f();
  }, way.pts);
  await A.keyboard.down("KeyW");
  const done = await until(A, (n) => window.__stairWalk.i >= n || window.__levi.state.player.mode !== "walk", way.pts.length, 60000);
  await A.keyboard.up("KeyW");
  await A.evaluate(() => (window.__stairWalk.stop = true));
  const up = await A.evaluate(() => {
    const p = window.__levi.state.player;
    return {
      i: window.__stairWalk.i,
      y: p.y,
      x: p.x,
      z: p.z,
      mode: p.mode,
      perch: !!p.perch && p.perch.air === undefined,
      roof: !!p.perch?.roof,
      ground: window.__levi.world.heightAt(p.x, p.z),
    };
  });
  console.log(
    `stair walk: point ${up.i}/${way.pts.length}, y ${up.y.toFixed(2)} (ground ${up.ground.toFixed(2)}), ${up.mode}, perch ${up.perch} roof ${up.roof}`,
  );
  check(
    !!done && up.i >= way.pts.length && up.mode === "walk",
    `walked up all ${a.flights} flights and over the bridge with W (${up.i}/${way.pts.length} points)`,
  );
  check(
    Math.abs(up.y - a.top) < 0.6 && up.y - up.ground > a.top - a.foot - 1.5,
    `standing on the roof, ${(up.y - up.ground).toFixed(1)} m above the ground (roof edge ${(a.top - a.foot).toFixed(1)} m above the tower's foot)`,
  );
  check(up.perch && up.roof, "up on the roof (a perch on the building)");
  await shot(A, "tower-roof");

  // B sees A up there
  const idA = await A.evaluate(() => window.__leviNet.selfId);
  const seen = await untilNode(
    () =>
      B.evaluate(
        (o) => {
          const r = window.__leviNet.remotes.map.get(o.id);
          return !!r && Math.abs(r.held.y - o.y) < 0.5 && Math.hypot(r.held.x - o.x, r.held.z - o.z) < 1.5;
        },
        { id: idA, ...up },
      ),
    15000,
    200,
  );
  if (!seen)
    console.log(
      "B's view of A:",
      JSON.stringify(
        await B.evaluate((id) => {
          const r = window.__leviNet.remotes.map.get(id);
          return r
            ? { drawn: r.held, cur: r.cur && { x: r.cur.x, y: r.cur.y, z: r.cur.z, vcol: r.cur.vcol, mode: r.cur.mode } }
            : [...window.__leviNet.remotes.map.keys()];
        }, idA),
      ),
    );
  check(!!seen, "B sees A on the roof at A's height");

  // up a ladder with Space: to the spot in front of it, W and a press of Space; true once on the act
  const toLadder = async (l) => {
    const w = { x: l.ox + l.nx * (l.off + 0.9), z: l.oz + l.nz * (l.off + 0.9), yaw: Math.atan2(l.nx, l.nz) };
    await A.evaluate((q) => {
      window.__levi.commands.push({ type: "teleport", x: q.x, z: q.z, yaw: q.yaw });
      window.__levi.rig.yaw = q.yaw;
    }, w);
    await until(
      A,
      (q) => Math.hypot(window.__levi.state.player.x - q.x, window.__levi.state.player.z - q.z) < 0.5 && window.__levi.state.player.grounded,
      w,
      5000,
    );
    await A.waitForTimeout(400);
    // Space is a jump on release (a held Space charges it)
    await A.keyboard.down("KeyW");
    await A.keyboard.press("Space");
    const on = await until(A, () => window.__levi.state.player.clm?.k === 7, null, 3000);
    await A.keyboard.up("KeyW");
    return !!on;
  };
  const atTop = (l, ms) =>
    until(
      A,
      (y) => {
        const p = window.__levi.state.player;
        return !p.clm && p.grounded && p.perch && p.perch.air === undefined && p.y > y - 0.4 ? p.y : null;
      },
      l.step,
      ms,
    );

  // the hotel: a wall ladder (a tower would be too big); B sees A climb it, not hang off it
  const hl = await A.evaluate(() => {
    const { plan } = window.__levi.roofStairs;
    return plan.list.find((x) => x.building === plan.hotel) ?? null;
  });
  if (check(hl?.kind === "ladder", `the player's hotel has a wall ladder (${hl ? `${(hl.step - hl.foot).toFixed(1)} m` : "-"})`)) {
    check(await toLadder(hl), "Space at the hotel's ladder climbs it");
    await A.evaluate(() => {
      window.__leviSnow.scoop = { t: 0, dur: 1, holding: false, big: false, packing: false };
      window.__leviBrawl.guardHold = 0;
    });
    await A.keyboard.press("KeyE");
    await A.keyboard.press("KeyQ");
    await A.keyboard.press("KeyR");
    const noActions = await until(
      A,
      () =>
        !window.__leviPromptAll() &&
        window.__leviTargets().length === 0 &&
        (window.__leviSnow?.scoop ?? null) === null &&
        window.__leviBrawl.guardHold < 0 &&
        !window.__leviBrawl.guarding
          ? true
          : null,
      null,
      2000,
    );
    check(!!noActions, "the ladder cancels a scoop and blocks context actions");
    const actionState = () =>
      A.evaluate(() =>
        JSON.stringify({
          mode: window.__levi.state.player.mode,
          weapon: window.__levi.state.crime?.weapon?.id ?? null,
          hand: window.__levi.state.carry?.hand?.item ?? null,
          smoke: window.__levi.state.carry?.smoke?.item ?? null,
          skis: window.__levi.state.drive?.skis?.kind ?? null,
        }),
      );
    const beforeLegacyActions = await actionState();
    await A.evaluate(() => {
      window.__levi.state.crime ??= {};
      window.__levi.state.crime.guns = { rifle: 3 };
      window.__levi.state.crime.weapon = { id: "rifle", dur: 20 };
    });
    const beforeGunActions = await actionState();
    await A.keyboard.down("ShiftLeft");
    await A.keyboard.press("KeyQ");
    await A.keyboard.up("ShiftLeft");
    await A.keyboard.press("KeyB");
    await A.keyboard.press("Digit1");
    await A.keyboard.press("Digit3");
    await A.keyboard.press("KeyI");
    const triedGunDrop = await A.evaluate(() => {
      const wheel = window.__levi.wheels.one;
      const entry = wheel.slotEntry[2];
      if (entry?.what !== "gun:rifle") return false;
      wheel.dropAt(2);
      return true;
    });
    await A.keyboard.press("Escape");
    await A.keyboard.down("KeyG");
    const noGuard = await A.evaluate(() => !window.__leviBrawl.guarding);
    await A.keyboard.up("KeyG");
    const stillClimbing = await A.evaluate(() => window.__levi.state.player.clm?.k === 7);
    check(
      triedGunDrop && noGuard && stillClimbing && (await actionState()) === beforeGunActions,
      "the ladder blocks legacy equipment, gun and wheel-drop inputs",
    );
    await A.evaluate(() => {
      window.__levi.state.crime.guns = {};
      window.__levi.state.crime.weapon = null;
    });
    check((await actionState()) === beforeLegacyActions, "restored empty hands for the rest of the ladder climb");
    const seenClimbing = await untilNode(() => B.evaluate((id) => window.__leviNet.remotes.map.get(id)?.climbKind === 7, idA), 6000, 100);
    check(!!seenClimbing, "B draws A climbing the ladder, not hanging");
    const atop = await atTop(hl, 35000);
    const g = await A.evaluate(() => window.__levi.world.heightAt(window.__levi.state.player.x, window.__levi.state.player.z));
    check(!!atop && atop - g > hl.step - hl.foot - 1.5, `up the hotel's ladder onto its roof edge (${atop ? atop.toFixed(2) : "-"} vs ${hl.step.toFixed(2)})`);
    await shot(A, "hotel-roof");
  }

  // a cabin's roof ladder: up with Space onto the walkway, back down by walking off the edge beside it
  const lad = await A.evaluate(() => {
    const p = window.__levi.state.player;
    const ls = window.__levi.roofStairs.plan.list.filter((x) => x.kind === "ladder" && x.ridge > 0);
    ls.sort((u, v) => Math.hypot(u.ox - p.x, u.oz - p.z) - Math.hypot(v.ox - p.x, v.oz - p.z));
    return ls[0] ?? null;
  });
  if (check(!!lad, "a cabin with a wall ladder and a roof ladder")) {
    const l = lad;
    check(await toLadder(l), "Space at the ladder climbs it");
    const atop = await atTop(l, 15000);
    check(!!atop, `over the eave onto the roof walkway (${atop ? atop.toFixed(2) : "-"} vs eave ${l.step.toFixed(2)})`);
    await shot(A, "ladder-top");
    // back out over the edge at the ladder: down it, not a fall
    await A.evaluate((q) => (window.__levi.rig.yaw = Math.atan2(-q.nx, -q.nz)), l);
    await A.keyboard.down("KeyW");
    const down = await until(A, () => window.__levi.state.player.clm?.k === 7, null, 4000);
    await A.keyboard.up("KeyW");
    check(!!down, "walking off the roof's edge at the ladder climbs down it");
    const foot = await until(
      A,
      () => {
        const p = window.__levi.state.player;
        return !p.clm && p.grounded && p.y - window.__levi.world.heightAt(p.x, p.z) < 0.1 ? p.mode : null;
      },
      null,
      15000,
    );
    check(foot === "walk", `at the foot of the ladder on the feet (${foot})`);
  }
  await finish(browser);
} catch (e) {
  await exception(e);
}

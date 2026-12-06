// (roofstairs) Roof stairs and ladders, two players in one room:
//  - A walks up the stair tower on the player's hotel with W (the test only turns the camera at each landing), flight
//    by flight to the top landing, over the bridge and onto the roof: the feet end at the roof's height, up on it;
//  - B draws A up there at that height (positions sync; no protocol change), and climbing a ladder (sent as a hang);
//  - A walks up to a cabin's wall ladder, Space climbs it onto the roof walkway, walking back off the edge at the
//    ladder climbs down to the ground on the feet;
//  - and up a plain wall ladder (the way up where no stair or roof ladder fits) onto the roof's edge.
// SKIP unless the build has `roofstairs` on (VITE_FLAGS=roofstairs).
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

  // the hotel's tower and the path up it: lane A up, across each landing, lane B back, … then over the bridge
  const way = await A.evaluate(() => {
    const { plan } = window.__levi.roofStairs;
    const a = plan.list.find((x) => x.building === plan.hotel && x.kind === "stairs");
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
  if (!check(!!way, "the player's hotel has a stair tower")) await finish(browser);
  const { a } = way;
  console.log(`hotel tower: ${a.flights} flights of ${a.rise.toFixed(2)} m, foot ${a.foot.toFixed(1)}, roof ${a.top.toFixed(1)}`);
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
    Math.abs(up.y - a.top) < 0.6 && up.y - up.ground > 10,
    `standing on the hotel's roof, ${(up.y - up.ground).toFixed(1)} m above the ground (roof edge ${(a.top - up.ground).toFixed(1)} m)`,
  );
  check(up.perch && up.roof, "up on the roof (a perch on the building)");
  await shot(A, "hotel-roof");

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

  // a cabin's ladder: up with Space, back down by walking off the edge beside it
  const lad = await A.evaluate(() => {
    const p = window.__levi.state.player;
    const ls = window.__levi.roofStairs.plan.list.filter((x) => x.kind === "ladder");
    ls.sort((u, v) => Math.hypot(u.ox - p.x, u.oz - p.z) - Math.hypot(v.ox - p.x, v.oz - p.z));
    const l = ls[0];
    return l ? { l, x: l.ox + l.nx * (l.off + 0.9), z: l.oz + l.nz * (l.off + 0.9), yaw: Math.atan2(l.nx, l.nz) } : null;
  });
  if (check(!!lad, "a cabin with a wall ladder")) {
    const { l } = lad;
    await A.evaluate((w) => {
      window.__levi.commands.push({ type: "teleport", x: w.x, z: w.z, yaw: w.yaw });
      window.__levi.rig.yaw = w.yaw;
    }, lad);
    await until(
      A,
      (w) => Math.hypot(window.__levi.state.player.x - w.x, window.__levi.state.player.z - w.z) < 0.5 && window.__levi.state.player.grounded,
      lad,
      5000,
    );
    await A.waitForTimeout(400);
    // Space is a jump on release (a held Space charges it)
    await A.keyboard.down("KeyW");
    await A.keyboard.press("Space");
    const onLadder = await until(A, () => window.__levi.state.player.clm?.k === 7, null, 3000);
    await A.keyboard.up("KeyW");
    check(!!onLadder, "Space at the ladder climbs it");
    // B gets it as a hang (the wire has no ladder act) and draws A climbing the ladder, as A sees it
    const seenClimbing = await untilNode(() => B.evaluate((id) => window.__leviNet.remotes.map.get(id)?.climbKind === 7, idA), 6000, 100);
    check(!!seenClimbing, "B draws A climbing the ladder, not hanging");
    const atop = await until(
      A,
      (y) => {
        const p = window.__levi.state.player;
        return !p.clm && p.grounded && p.perch && p.perch.air === undefined && p.y > y - 0.4 ? p.y : null;
      },
      l.step,
      15000,
    );
    check(!!atop, `over the eave onto the roof walkway (${atop ? atop.toFixed(2) : "-"} vs eave ${l.step.toFixed(2)})`);
    await shot(A, "ladder-top");
    // back out over the edge at the ladder: down it, not a fall
    await A.evaluate((w) => (window.__levi.rig.yaw = Math.atan2(-w.l.nx, -w.l.nz)), lad);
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

  // a plain wall ladder (where no stair or roof ladder fits): up it with Space onto the roof's edge
  const plain = await A.evaluate(() => {
    const p = window.__levi.state.player;
    const ls = window.__levi.roofStairs.plan.list.filter((x) => x.kind === "ladder" && x.ridge === 0);
    ls.sort((u, v) => Math.hypot(u.ox - p.x, u.oz - p.z) - Math.hypot(v.ox - p.x, v.oz - p.z));
    const l = ls[0];
    return l ? { l, x: l.ox + l.nx * (l.off + 0.9), z: l.oz + l.nz * (l.off + 0.9), yaw: Math.atan2(l.nx, l.nz) } : null;
  });
  if (check(!!plain, "a building with a plain wall ladder")) {
    const { l } = plain;
    await A.evaluate((w) => {
      window.__levi.commands.push({ type: "teleport", x: w.x, z: w.z, yaw: w.yaw });
      window.__levi.rig.yaw = w.yaw;
    }, plain);
    await until(
      A,
      (w) => Math.hypot(window.__levi.state.player.x - w.x, window.__levi.state.player.z - w.z) < 0.5 && window.__levi.state.player.grounded,
      plain,
      5000,
    );
    await A.waitForTimeout(400);
    await A.keyboard.down("KeyW");
    await A.keyboard.press("Space");
    const on = await until(A, () => window.__levi.state.player.clm?.k === 7, null, 3000);
    await A.keyboard.up("KeyW");
    check(!!on, "Space at a plain ladder climbs it");
    const atop = await until(
      A,
      (y) => {
        const p = window.__levi.state.player;
        return !p.clm && p.grounded && p.perch && p.perch.air === undefined && p.y > y - 0.4 ? p.y : null;
      },
      l.step,
      20000,
    );
    check(!!atop, `up a ${(l.step - l.foot).toFixed(1)} m plain ladder onto the roof's edge (${atop ? atop.toFixed(2) : "-"} vs ${l.step.toFixed(2)})`);
    await shot(A, "plain-ladder-top");
  }
  await finish(browser);
} catch (e) {
  await exception(e);
}

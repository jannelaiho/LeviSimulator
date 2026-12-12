// Knocking props over on foot + building snowmen, two players in one room:
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, untilNode, shot, watchErrors, checkNoErrors, boot, sleep } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const room = "knock" + Math.floor(Math.random() * 1e6);
  const player = async () => watchErrors(await (await browser.newContext({ viewport: { width: 960, height: 600 } })).newPage());
  const [A, B] = await Promise.all([player(), player()]);
  await Promise.all([A, B].map((p) => boot(p, { query: "&lowgfx=1&room=" + room, online: true })));
  const seen = await Promise.all([A, B].map((P) => until(P, () => window.__leviNet.remotes.map.size >= 1, null, 20000)));
  check(seen[0] && seen[1], "A and B see each other");
  for (const P of [A, B])
    await P.evaluate(() => {
      window.__leviNet.arrivePending = 0;
    });
  const idA = await A.evaluate(() => window.__leviNet.selfId);
  check(await A.evaluate(() => !!window.__leviKnock), "foot knock module is up");

  const faceProp = (P, k, d) =>
    P.evaluate(
      ({ k, d }) => {
        const w = window.__levi.world;
        let best = null;
        for (let i = 0; i < 16; i++) {
          const a = (i / 16) * Math.PI * 2 + (k.yaw || 0);
          const x = k.x + Math.sin(a) * d,
            z = k.z + Math.cos(a) * d;
          const V = window.__levi.camera.position.constructor;
          const free = !w.collide(new V(x, 0, z), 0.3) && !w.isOnRoad(x, z);
          if (!free) continue;
          best = { x, z, yaw: Math.atan2(x - k.x, z - k.z) };
          break;
        }
        if (!best) return null;
        window.__levi.commands.push({ type: "teleport", x: best.x, z: best.z, yaw: best.yaw });
        window.__levi.rig.yaw = best.yaw;
        return best;
      },
      { k, d },
    );
  const findProp = (P, kind, notIds = []) =>
    P.evaluate(
      ({ kind, notIds }) => {
        const pp = window.__levi.impacts.props,
          w = window.__levi.world;
        const p = window.__levi.state.player;
        pp.near(p.x, p.z, 1);
        const list = pp.list ?? [];
        let best = null,
          bd = 1e9;
        const n = new window.__levi.camera.position.constructor();
        for (const k of list) {
          if (k.kind !== kind || notIds.includes(k.id) || pp.stateOf(k.id) !== "up") continue;
          if (w.normalAt(k.x, k.z, n).y < 0.97) continue;
          const d = Math.hypot(k.x - p.x, k.z - p.z);
          if (d < bd) (bd = d), (best = { id: k.id, kind: k.kind, x: k.x, z: k.z, yaw: k.yaw, hw: k.hw });
        }
        return best;
      },
      { kind, notIds },
    );
  const state = (P, id) => P.evaluate((id) => window.__levi.impacts.props.stateOf(id), id);
  const tap = async (P, key) => {
    await P.keyboard.down(key);
    await sleep(60);
    await P.keyboard.up(key);
  };

  const bin = await findProp(A, "bin");
  if (check(!!bin, `a bin to shove (${bin?.id})`)) {
    await faceProp(A, bin, 0.95);
    await A.waitForTimeout(700);
    await tap(A, "KeyG");
    const down = await until(A, (id) => window.__levi.impacts.props.stateOf(id) !== "up" || null, bin.id, 4000);
    check(!!down, `G (shove) tips the bin over (${await state(A, bin.id)})`);
    await shot(A, "bin");
    const onB = await untilNode(() => B.evaluate((id) => window.__levi.impacts.props.stateOf(id) !== "up", bin.id), 12000, 200);
    check(!!onB, "B sees the bin go over (relay)");
  }

  const sm = await findProp(A, "snowman");
  if (check(!!sm, `a snowman (${sm?.id})`)) {
    await faceProp(A, sm, 1.0);
    await A.waitForTimeout(700);
    await tap(A, "KeyF");
    const head = await until(A, (id) => window.__levi.impacts.props.stateOf(id) === "headless" || null, sm.id, 4000);
    check(!!head, `F (jab) knocks the snowman's head off (${await state(A, sm.id)})`);
    await A.waitForTimeout(900);
    await shot(A, "snowman_headless");
    let flat = null;
    for (let i = 0; i < 3 && !flat; i++) {
      await faceProp(A, sm, 1.0);
      await A.waitForTimeout(500);
      await tap(A, "KeyV");
      flat = await until(A, (id) => window.__levi.impacts.props.stateOf(id) === "down" || null, sm.id, 1500);
    }
    const why = flat
      ? ""
      : await A.evaluate((k) => {
          const p = window.__levi.state.player;
          return JSON.stringify({
            d: Math.hypot(p.x - k.x, p.z - k.z).toFixed(2),
            people: window.__levi.npcs.bodies.filter((b) => b.role && Math.hypot(b.x - p.x, b.z - p.z) < 3).length,
            seq: window.__levi.state.brawl?.strikeSeq,
            move: window.__levi.state.brawl?.strikeMove,
          });
        }, sm);
    check(!!flat, `V (kick) flattens the headless snowman (${await state(A, sm.id)} ${why})`);
    const onB = await untilNode(() => B.evaluate((id) => window.__levi.impacts.props.stateOf(id) === "down", sm.id), 12000, 200);
    check(!!onB, "B sees the snowman flattened");
  }

  const bench = await findProp(A, "bench");
  if (check(!!bench, `a bench (${bench?.id})`)) {
    await faceProp(A, bench, 1.0);
    await A.waitForTimeout(900);
    await tap(A, "KeyG");
    await A.waitForTimeout(1200);
    check((await state(A, bench.id)) === "up", "a standing shove doesn't tip the bench");
    const st = await faceProp(A, bench, 7);
    if (st) {
      await A.waitForTimeout(800);
      await A.keyboard.down("ShiftLeft");
      await A.keyboard.down("KeyW");
      const near = await until(
        A,
        (b) => {
          const p = window.__levi.state.player;
          window.__levi.rig.yaw = Math.atan2(p.x - b.x, p.z - b.z);
          return Math.hypot(p.x - b.x, p.z - b.z) < 2.1 || null;
        },
        bench,
        4000,
      );
      await tap(A, "KeyG");
      await A.keyboard.up("KeyW");
      await A.keyboard.up("ShiftLeft");
      const down = await until(A, (id) => window.__levi.impacts.props.stateOf(id) !== "up" || null, bench.id, 3000);
      check(!!near && !!down, `a shove with a run-up tips the bench (${await state(A, bench.id)})`);
    } else check(false, "no run-up spot at the bench");
  }

  const spot = await A.evaluate(() => {
    const w = window.__levi.world,
      p = window.__levi.state.player,
      n = new window.__levi.camera.position.constructor();
    for (let r = 20; r < 400; r += 7)
      for (let i = 0; i < 24; i++) {
        const a = (i / 24) * Math.PI * 2,
          x = p.x + Math.sin(a) * r,
          z = p.z + Math.cos(a) * r;
        if (w.isOnRoad(x, z) || w.pisteAt(x, z) || w.normalAt(x, z, n).y < 0.985) continue;
        let ok = true;
        for (let j = 0; j < 8 && ok; j++) {
          const b = (j / 8) * Math.PI * 2;
          const q = { x: x + Math.sin(b) * 4, z: z + Math.cos(b) * 4 };
          if (
            w.isOnRoad(q.x, q.z) ||
            w.pisteAt(q.x, q.z) ||
            w.normalAt(q.x, q.z, n).y < 0.97 ||
            w.placement?.obstacleNear(q.x, q.z, 1.2) ||
            w.placement?.nearBuilding(q.x, q.z, 1.5)
          )
            ok = false;
        }
        if (ok && !w.placement?.obstacleNear(x, z, 1.5)) return { x, z };
      }
    return null;
  });
  if (check(!!spot, `open snow for a snowman (${spot && spot.x.toFixed(0)}, ${spot && spot.z.toFixed(0)})`)) {
    await A.evaluate((s) => {
      window.__levi.commands.push({ type: "teleport", x: s.x, z: s.z, yaw: 0 });
      window.__levi.rig.yaw = 0;
    }, spot);
    await A.waitForTimeout(1200);
    // open snow's hold is a standing prompt: the side guide may carry it instead of the line
    await until(A, () => /Roll a snowball/.test(window.__leviPromptAll()) || null, null, 4000);
    const pr = await A.evaluate(() => window.__leviPromptAll());
    check(/Roll a snowball/.test(pr), `prompt offers Hold E (${JSON.stringify(pr)})`);
    for (let i = 0; i < 3; i++) {
      await A.keyboard.down("KeyE");
      await until(A, (n) => (window.__leviKnock.snowmen.debug().find((m) => m.key.startsWith("me:"))?.stage ?? 0) > n || null, i, 6000);
      await A.keyboard.up("KeyE");
      await A.waitForTimeout(300);
    }
    const mine = await A.evaluate(() => window.__leviKnock.snowmen.debug().find((m) => m.key.startsWith("me:") && m.stage === 3) ?? null);
    check(!!mine, `three holds build a snowman (${JSON.stringify(mine)})`);
    await A.waitForTimeout(500);
    await shot(A, "snowman_built");
    if (mine) {
      const onB = await untilNode(
        () => B.evaluate((id) => window.__leviKnock.snowmen.debug().some((m) => m.key.startsWith(id + ":") && m.stage === 3), idA),
        15000,
        300,
      );
      check(!!onB, "B sees A's snowman");
      const sm2 = mine;
      await A.evaluate((s) => {
        window.__levi.commands.push({ type: "teleport", x: s.x, z: s.z + 2.5, yaw: 0 });
        window.__levi.rig.yaw = 0;
      }, sm2);
      await A.waitForTimeout(700);
      await A.evaluate((s) => {
        window.__minD = 9;
        const f = () => {
          const p = window.__levi.state.player;
          window.__minD = Math.min(window.__minD, Math.hypot(p.x - s.x, p.z - s.z));
          window.__levi.rig.yaw = 0;
          if (!window.__stopD) requestAnimationFrame(f);
        };
        window.__stopD = false;
        f();
      }, sm2);
      await A.keyboard.down("KeyW");
      await A.waitForTimeout(1400);
      await A.keyboard.up("KeyW");
      const minD = await A.evaluate(() => ((window.__stopD = true), window.__minD));
      check(minD > 0.35 * sm2.size, `the snowman is solid (closest ${minD.toFixed(2)} m)`);
      await A.evaluate((s) => {
        window.__levi.commands.push({ type: "teleport", x: s.x, z: s.z + 1.05, yaw: 0 });
        window.__levi.rig.yaw = 0;
      }, sm2);
      await A.waitForTimeout(700);
      await tap(A, "KeyV");
      const gone = await until(A, () => !window.__leviKnock.snowmen.debug().some((m) => m.key.startsWith("me:")) || null, null, 4000);
      check(!!gone, "V (kick) flattens the built snowman");
      await A.waitForTimeout(600);
      await shot(A, "snowman_flattened");
      const goneB = await untilNode(() => B.evaluate((id) => !window.__leviKnock.snowmen.debug().some((m) => m.key.startsWith(id + ":")), idA), 12000, 300);
      check(!!goneB, "B sees it flattened");
    }
  }
  const st = await A.evaluate(() => ({ ...window.__leviKnock.stats, relay: window.__leviKnock.relay?.stats }));
  console.log("stats A", JSON.stringify(st));
  checkNoErrors("A", A);
  checkNoErrors("B", B);

  // a snowman outlives its builder: the room keeps it, a newcomer sees it, and anyone can still knock it flat
  if (spot) {
    await A.evaluate((s) => {
      window.__levi.commands.push({ type: "teleport", x: s.x, z: s.z, yaw: 0 });
      window.__levi.rig.yaw = 0;
    }, spot);
    await A.waitForTimeout(1200);
    for (let i = 0; i < 3; i++) {
      await A.keyboard.down("KeyE");
      await until(A, (n) => (window.__leviKnock.snowmen.debug().find((m) => m.key.startsWith("me:"))?.stage ?? 0) > n || null, i, 6000);
      await A.keyboard.up("KeyE");
      await A.waitForTimeout(300);
    }
    const kept = await A.evaluate(() => window.__leviKnock.snowmen.debug().find((m) => m.key.startsWith("me:") && m.stage === 3) ?? null);
    check(!!kept, "A builds another snowman");
    const onB = await untilNode(
      () => B.evaluate((id) => window.__leviKnock.snowmen.debug().some((m) => m.key.startsWith(id + ":") && m.stage === 3), idA),
      15000,
      300,
    );
    check(!!onB, "B sees it");
    await A.close();
    const room0 = await untilNode(
      () =>
        B.evaluate(
          (id) =>
            !window.__leviKnock.snowmen.debug().some((m) => m.key.startsWith(id + ":")) &&
            window.__leviKnock.snowmen.debug().find((m) => m.key.startsWith("-1:")),
          idA,
        ),
      15000,
      300,
    );
    check(!!room0, `after A leaves, B still sees the snowman, now the room's (${JSON.stringify(room0)})`);
    const C = await player();
    await boot(C, { query: "&lowgfx=1&room=" + room, online: true });
    await C.evaluate(() => {
      window.__leviNet.arrivePending = 0;
    });
    const onC = await until(C, () => window.__leviKnock.snowmen.debug().find((m) => m.key.startsWith("-1:") && m.stage === 3) ?? null, null, 20000);
    check(!!onC && Math.hypot(onC.x - kept.x, onC.z - kept.z) < 0.1, `a newcomer sees it where it was built (${JSON.stringify(onC)})`);
    if (onC) {
      await C.evaluate((s) => {
        window.__levi.commands.push({ type: "teleport", x: s.x, z: s.z + 1.05, yaw: 0 });
        window.__levi.rig.yaw = 0;
      }, onC);
      await C.waitForTimeout(900);
      await tap(C, "KeyV");
      const goneC = await until(C, () => !window.__leviKnock.snowmen.debug().some((m) => m.key.startsWith("-1:")) || null, null, 4000);
      check(!!goneC, "the newcomer kicks it flat");
      const goneB = await untilNode(() => B.evaluate(() => !window.__leviKnock.snowmen.debug().some((m) => m.key.startsWith("-1:"))), 12000, 300);
      check(!!goneB, "B sees it flattened");
    }
    checkNoErrors("C", C);
  }
} catch (e) {
  await exception(e);
}
await finish(browser);

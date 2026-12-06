// (join) bus, part 1 of 2: the ski bus line (src/bus). The coach stands at a shelter at the timetable time on two
// clients (within a second of each other), A boards with E, rides, asks to get off at the next stop and is put off
// there; B sees A seated and moving with B's own copy of the coach. (The tour coach runs on the events clock and is
// not tested here.) (The parts of the old tests/bus.mjs: bus-line, bus-torch; setup in helpers/bus.mjs.)
import { check, finish, until, untilNode, shot } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openPair } from "../helpers/bus.mjs";
const { browser, A, B, tp, prompt } = await openPair();

const line = await A.evaluate(() => window.__join?.bus.debug());
check(
  !!line?.stops?.length && line.cycle > 60,
  `bus line built: ${line?.stops?.length} stops, cycle ${line?.cycle?.toFixed(0)} s, ${line?.total?.toFixed(0)} m`,
);
if (line?.stops?.length >= 2) {
  // pick a shelter stop with another stop after it; set the same clock offset on both clients so coach 0 pulls in ~8 s from now
  const j = line.stops.findIndex((q) => q.name === "Sirkka hotels") >= 0 ? line.stops.findIndex((q) => q.name === "Sirkka hotels") : 0;
  const st = line.stops[j],
    nx = line.stops[(j + 1) % line.stops.length];
  const off = await A.evaluate(
    ({ arrive, cycle }) => {
      const c = window.__join.bus.clock();
      return arrive - 8 - (((c % cycle) + cycle) % cycle);
    },
    { arrive: st.t[0], cycle: line.cycle },
  );
  for (const P of [A, B])
    await P.evaluate(
      ({ off, j }) => {
        const b = window.__join.bus;
        b.offset = off;
        for (const c of b.coaches) c.init = false;
        window.__arr = null;
        const f = () => {
          if (b.coaches[0].door === j && window.__arr === null) window.__arr = b.clock() - b.offset;
          if (window.__arr === null) requestAnimationFrame(f);
        };
        f();
      },
      { off, j },
    );
  // (the arrive-taxi to the other player can move A right after boot: teleport until A is really at the stop)
  for (let k = 0; k < 4; k++) {
    await tp(A, st.wx, st.wz, 0);
    if (
      await until(
        A,
        (q) => {
          const p = window.__levi.state.player;
          return Math.hypot(p.x - q.x, p.z - q.z) < 4;
        },
        { x: st.wx, z: st.wz },
        2500,
      )
    )
      break;
  }
  const tA = await until(A, () => window.__arr, null, 30000);
  const tB = await until(B, () => window.__arr, null, 30000);
  check(
    tA !== null && tB !== null && Math.abs(tA - tB) < 1,
    `coach stands at "${st.name}" on both clients within a second (A ${tA?.toFixed(2)}, B ${tB?.toFixed(2)} server s)`,
  );
  const cA = await A.evaluate(() => window.__join.bus.coaches[0]),
    cB = await B.evaluate(() => window.__join.bus.coaches[0]);
  check(Math.hypot(cA.x - cB.x, cA.z - cB.z) < 2, `same place on both (${Math.hypot(cA.x - cB.x, cA.z - cB.z).toFixed(2)} m apart)`);
  // A turns to the coach, as a player boarding would: a door A faces (A's own hotel can stand beside the stop) wins E
  await A.evaluate(() => {
    const c = window.__join.bus.coaches[0],
      p = window.__levi.state.player,
      yaw = Math.atan2(-(c.x - p.x), -(c.z - p.z));
    window.__levi.commands.push({ type: "teleport", x: p.x, z: p.z, yaw });
    window.__levi.rig.yaw = yaw;
  });
  const promptIs = (P, re) =>
    until(
      P,
      (re) => new RegExp(re, "i").test(document.querySelector(".hud-prompt")?.innerText ?? "") && document.querySelector(".hud-prompt").innerText,
      re,
      5000,
    );
  const pr = (await promptIs(A, "ski bus")) || (await prompt(A));
  if (!check(/ski bus/i.test(pr), `E prompt at the stop (${JSON.stringify(pr)})`))
    console.log(
      "E actions here:",
      JSON.stringify(
        await A.evaluate(() => ({
          avail: window.__sit?.avail(window.__levi.state),
          coach: window.__join.bus.coaches[0],
          p: [window.__levi.state.player.x, window.__levi.state.player.z],
        })),
      ),
    );
  await A.keyboard.press("KeyE");
  const on = await until(A, () => !!window.__join.bus.ride, null, 4000);
  // not on board: everything after this would fail with it, so the run stops here
  if (!check(!!on, "E: on the bus")) {
    errorsOk("A", A, true);
    errorsOk("B", B, true);
    await finish(browser);
  }
  await shot(A, "riding");
  const idA = await A.evaluate(() => window.__leviNet.selfId);
  // B: A is a seated passenger inside B's coach 0, also once it moves
  const seen = await untilNode(
    () =>
      B.evaluate((id) => {
        const r = window.__leviNet.remotes.map.get(id);
        return !!r?.cur && (r.cur.vcol & 0xf0000f) === 0x100001 && r.pose.rootY > 0.25;
      }, idA),
    15000,
    200,
  );
  check(!!seen, "B sees A as a seated bus passenger (vcol join code, lifted seated pose)");
  const moving = await untilNode(() => B.evaluate(() => window.__join.bus.coaches[0].v > 4), 40000, 250);
  check(!!moving, "the coach drives on");
  check(!!(await A.evaluate(() => window.__join.bus.ride)), "A still on board as it leaves");
  const pr2 = (await promptIs(A, "next stop")) || (await prompt(A));
  await A.keyboard.press("KeyE"); // get off at the next stop
  check(/next stop/i.test(pr2) && !!(await until(A, () => window.__join.bus.ride?.want, null, 2000)), `E: get off at the next stop (${JSON.stringify(pr2)})`);
  if (moving) {
    let worst = 0;
    for (let k = 0; k < 6; k++) {
      const d = await B.evaluate((id) => {
        const r = window.__leviNet.remotes.map.get(id);
        const c = window.__join.bus.coaches[0];
        return r?.cur ? Math.hypot(r.cur.x - c.x, r.cur.z - c.z) : 99;
      }, idA);
      worst = Math.max(worst, d);
      await B.waitForTimeout(400);
    }
    check(worst < 9, `B: A moves with B's copy of the coach (worst ${worst.toFixed(1)} m from its centre)`);
    await shot(B, "passenger_seen");
  }
  // skip the ~45 s drive between the two stops: the same clock offset on both clients puts coach 0 ~6 s before the
  // next stop (init = false: it snaps to its timetable place), A stays pinned to the seat and is put off on arrival
  const off3 = await A.evaluate(
    ({ arrive, cycle }) => {
      const b = window.__join.bus,
        c = b.clock() - b.offset;
      return arrive - 6 - (((c % cycle) + cycle) % cycle);
    },
    { arrive: nx.t[0], cycle: line.cycle },
  );
  for (const P of [A, B])
    await P.evaluate((off) => {
      const b = window.__join.bus;
      b.offset = off;
      b.coaches[0].init = false;
    }, off3);
  const off2 = await until(A, () => !window.__join.bus.ride, null, 120000);
  check(!!off2, "put off at the next stop");
  const pA = await A.evaluate(() => ({ x: window.__levi.state.player.x, z: window.__levi.state.player.z }));
  const d = Math.hypot(pA.x - nx.wx, pA.z - nx.wz);
  check(d < 14, `A stands at "${nx.name}" (${d.toFixed(1)} m from the stop)`);
  await shot(A, "got_off");
}

errorsOk("A", A, true); // the old bus's console-error checks (bus-torch guards them with FAIL-only lines)
errorsOk("B", B, true);
await finish(browser);

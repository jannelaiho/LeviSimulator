// (join) bus, part 2 of 2: the torchlight descent. A takes a torch at the top, B sees it lit, a fall puts it out,
// and the instructors gathered at the bottom are not solid.
import { check, finish, until, untilNode, shot, worldTo, sharedClock } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { openPair } from "../helpers/bus.mjs";
const { browser, A, B, tp, prompt } = await openPair();

// ---- torchlight descent: A takes a torch at the top, B sees it
await sharedClock(A);
const torch = await A.evaluate(() => {
  const r = window.__levi.events.rules;
  const d = Math.floor(window.__levi.state.time / 1440) + 1;
  const h = [...r.plan(d), ...r.plan(d + 1)].find((q) => q.kind === "torch" && q.start > window.__levi.state.time - 1);
  const p = r.P.torch.path.pts[0];
  return h ? { start: h.start % 1440, dur: h.end - h.start, x: p[0], z: p[1], bx: r.P.torch.base[0], bz: r.P.torch.base[1] } : null;
});
if (check(!!torch, "a torchlight descent is on the plan")) {
  for (const P of [A, B]) await worldTo(P, torch.start - 6);
  // a spot by the top with nothing lying at your feet: a found item there takes E first, by design (src/loot, which
  // stocks the spots around the player: go there first, then look)
  await tp(A, torch.x + 3, torch.z + 3, 0);
  await until(A, () => {
    const l = window.__levi.loot;
    return !l || l.debug().spots > 0;
  });
  await A.waitForTimeout(800);
  const spot = await A.evaluate(({ x, z }) => {
    // the torch is offered within 30 m of the top: of a ring of spots there, the one furthest from any find (a
    // player put on the slope slides a few metres before stopping)
    const items = window.__levi.loot?.debug().list ?? [];
    let best = [x + 3, z + 3],
      bd = -1;
    for (const r of [4, 8, 12])
      for (let k = 0; k < 8; k++) {
        const px = x + r * Math.cos((k * Math.PI) / 4),
          pz = z + r * Math.sin((k * Math.PI) / 4);
        let d = Infinity;
        for (const q of items) d = Math.min(d, Math.hypot(q.x - px, q.z - pz));
        if (d > bd) (bd = d), (best = [px, pz]);
      }
    return best;
  }, torch);
  await tp(A, spot[0], spot[1], 0);
  await tp(B, torch.x + 8, torch.z + 8, Math.PI * 0.75);
  await A.waitForTimeout(1200);
  const pr = await prompt(A);
  check(/torch/i.test(pr), `E prompt at the top (${JSON.stringify(pr)})`);
  await A.keyboard.press("KeyE");
  check(!!(await until(A, () => window.__join.ev.torch?.lit, null, 3000)), "torch taken and lit");
  const idA = await A.evaluate(() => window.__leviNet.selfId);
  const seenT = await untilNode(
    () =>
      B.evaluate((id) => {
        const r = window.__leviNet.remotes.map.get(id);
        return !!r?.cur && (r.cur.vcol & 0xf0000f) === 0x100003 && window.__join.view.stats.drawn > 0;
      }, idA),
    15000,
    200,
  );
  check(!!seenT, "B sees A's lit torch (join code, torch drawn in the hand)");
  await shot(B, "torch_seen");
  // a fall puts it out
  await A.evaluate(() => {
    window.__levi.state.player.mode = "crashed";
  });
  check(!!(await until(A, () => !window.__join.ev.torch?.lit, null, 3000)), "a fall puts the torch out");
  // the instructors' half circle at the bottom is no body: a torch bearer arriving there at speed is not knocked down
  await worldTo(B, (torch.start + Math.ceil(torch.dur * 0.85)) % 1440);
  await tp(B, torch.bx, torch.bz + 16, 0);
  const end = await untilNode(
    () =>
      B.evaluate(({ bx, bz }) => {
        const inst = [...window.__levi.events.actors.map.values()].filter(
          (a) => a.role === "instructor" && a.act === "wave" && Math.hypot(a.x - bx, a.z - bz) < 14,
        );
        const solid = window.__levi.npcs.bodies.filter((b) => inst.includes(b)).length;
        return inst.length >= 6 ? { inst: inst.length, solid } : null;
      }, torch),
    10000,
    250,
  );
  check(!!end && end.solid === 0, `the instructors' half circle at the bottom is not solid (${JSON.stringify(end)})`);
}

errorsOk("A", A, false);
errorsOk("B", B, false);
await finish(browser);

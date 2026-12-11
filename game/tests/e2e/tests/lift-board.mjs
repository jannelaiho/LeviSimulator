// The front of a chairlift queue walks through the boarding gate and sits down on a passing chair, in view.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, shot, until, watchErrors, checkNoErrors, boot, worldTo } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
  const A = watchErrors(await ctx.newPage());
  await boot(A, { query: "&lowgfx=1" });
  await worldTo(A, 720);
  const lift = await A.evaluate(() => {
    const ls = window.__levi.world.features.lifts.filter((l) => l.type === "chair_lift" && l.points.length >= 2);
    const l = ls.find((q) => /express/i.test(q.name)) ?? ls[0];
    return { id: l.id, name: l.name, points: l.points.slice(0, 2) };
  });
  const [[bx, bz], [cx, cz]] = lift.points;
  const ul = Math.hypot(cx - bx, cz - bz);
  const ux = (cx - bx) / ul,
    uz = (cz - bz) / ul;
  // beside the gate, looking across the loading point
  const sx = bx - ux * 8 - uz * 13,
    sz = bz - uz * 8 + ux * 13;
  const yaw = Math.atan2(-(bx - sx), -(bz - sz));
  await A.evaluate(
    (a) => {
      window.__levi.commands.push({ type: "teleport", ...a });
      window.__levi.rig.yaw = a.yaw;
    },
    { x: sx, z: sz, yaw },
  );
  const queued = await until(A, () => window.__levi.npcs.stats().liftQueue > 0, null, 30000);
  check(queued, `a queue stands at ${lift.name}`);
  let seen = 0;
  const walking = await until(
    A,
    () => {
      window.__boardSeen = Math.max(window.__boardSeen ?? 0, window.__levi.npcs.stats().liftBoarding);
      return window.__boardSeen > 0;
    },
    null,
    60000,
  );
  seen = await A.evaluate(() => window.__boardSeen ?? 0);
  check(walking, `queue members walk through the gate to the chairs (${seen} at once)`);
  await shot(A, "gate");
  // a chair that took them has them seated: the seats show up in the riders count with nobody waiting
  const seated = await until(
    A,
    () => {
      const s = window.__levi.npcs.stats();
      return s.liftRiders > s.liftBoarding;
    },
    null,
    30000,
  );
  check(seated, "chairs leave the station with riders on them");
  checkNoErrors("lift-board", A);
} catch (e) {
  await exception(e);
}
await finish(browser);

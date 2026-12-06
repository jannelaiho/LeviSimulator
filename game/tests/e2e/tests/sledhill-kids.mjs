// (sled) sledhill, part 3 of 5: a kid along on the back (Q), a race against a kid (Q at the gate); around the hill
// the rest of the world still runs (NPC skiers, traffic, lift riders).
// (The parts of the old tests/sledhill.mjs: sledhill-run, sledhill-tube, sledhill-kids, sledhill-flow, sledhill-mp;
// shared setup in helpers/sledhill.mjs. Without SLEDHILL_ENABLED every part is skipped.)
import { check, finish, until, shot, sleep } from "../lib.mjs";
import { errorsOk } from "../helpers/part.mjs";
import { need } from "../helpers/part.mjs";
import { openSled } from "../helpers/sledhill.mjs";
// the hill with its NPCs (the old script had them back on since its pile-up check)
const { browser, page, ev, sd, tp, pushOff, rideOut, fast } = await openSled({ empty: false });
let d;
await tp(1.5, -3.5);
need(
  await until(page, () => window.__levi.sled.npc.list.some((q) => q.on && !q.fight && q.st !== "ride"), null, 20000),
  "NPC sledders on the hill (for the kid checks)",
);

// ---- a kid along on the back, then a race against a kid
await tp(1.5, -3.5);
await sleep(1500);
await ev(() => window.__levi.sled.start(0, 0));
await sleep(500);
await ev(() => {
  const n = window.__levi.sled.npc,
    s =
      n.list.find((q) => q.on && q.kid && !q.fight && (q.st === "walk" || q.st === "queue" || q.st === "gate")) ??
      n.list.find((q) => q.on && !q.fight && q.st !== "ride");
  const a = window.__hill(-1, -2.5);
  if (s) {
    s.kid = true;
    s.race = null;
    s.st = "queue";
    s.t = 0;
    s.x = a.x;
    s.z = a.z;
  }
});
check(await until(page, () => /Take .* along/.test(document.body.innerText), null, 5000), "Q offers to take a kid along");
await page.keyboard.press("KeyQ");
check(await until(page, () => !!window.__levi.sled.ride?.passenger, null, 3000), "Q: a kid sits behind you");
await shot(page, "two_up");
await pushOff();
await rideOut();
d = await sd();
check(d.passengers === 1, `two-up ride done (trap ${d.lastKmh.toFixed(1)} km/h, spills ${d.spills})`);
check(await ev(() => !window.__levi.sled.npc.list.some((s) => s.st === "passenger")), "the kid gets off at the end");

await ev(() => window.__levi.sled.start(0, 0));
await sleep(400);
await ev(() => {
  for (const s of window.__levi.sled.npc.list)
    if (s.st === "queue" || s.st === "walk") {
      const a = window.__hill(-30, -40);
      s.x = a.x;
      s.z = a.z;
    }
}); // no hitch-hikers in the way
check(await until(page, () => /Race a kid/.test(document.body.innerText), null, 5000), "at the gate Q offers a race");
await page.keyboard.press("KeyQ");
check(await until(page, () => window.__levi.sled.debug().race, null, 3000), "the race is on: a kid at the other gate");
await until(page, () => !window.__levi.sled.ride?.hold, null, 6000); // 3, 2, 1, GO
await pushOff();
await fast(4);
await until(page, () => !window.__levi.sled.debug().race, null, 45000);
d = await sd();
check(/wins|win!|first down|draw|nobody/i.test(d.raceResult), `race result: ${d.raceResult}`);
await until(page, () => !window.__levi.sled.riding, null, 30000);

// the rest of the world still runs: NPC skiers, lift riders, traffic
const npcs = await ev(() => window.__levi.npcs.stats());
check(npcs.skiers > 0 && npcs.vehicles > 0, `around the hill: NPC skiers ${npcs.skiers}, vehicles ${npcs.vehicles}`);
await ev(() => {
  const L = window.__levi,
    lf = L.world.features.lifts.find((l) => l.type === "chair_lift" || l.type === "gondola") ?? L.world.features.lifts[0],
    a = lf.points[0],
    b = lf.points[lf.points.length - 1],
    d = Math.hypot(b[0] - a[0], b[1] - a[1]),
    ux = (b[0] - a[0]) / d,
    uz = (b[1] - a[1]) / d;
  L.commands.push({ type: "teleport", x: a[0] - ux * 25 + uz * 15, z: a[1] - uz * 25 - ux * 15 });
  window.__liftYaw = Math.atan2(-ux, -uz);
});
await sleep(2500);
await ev(() => {
  const L = window.__levi;
  L.state.player.yaw = L.rig.yaw = window.__liftYaw;
});
check(
  await until(
    page,
    () => {
      const s = window.__levi.npcs.stats();
      return s.liftRiders + s.liftQueue > 0;
    },
    null,
    20000,
  ),
  "the lifts still carry NPCs",
);
await fast(1);

errorsOk("offline", page, false);
await finish(browser);

import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { newState } from "./src/sim/state.ts"; export { stepLift } from "./src/sim/physics.ts"; export { liftExitLabel, onChair, exitLift, stepLiftDrop, LIFT_HOP_H, LIFT_POWDER_H, LIFT_HUGE_H } from "./src/sim/liftExit.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { newState, liftExitLabel, onChair, exitLift, stepLift, stepLiftDrop, LIFT_HOP_H, LIFT_POWDER_H, LIFT_HUGE_H } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const TOTAL = 400;
const world = (type) => ({
  features: {
    lifts: [
      {
        id: "L",
        type,
        points: [
          [0, 0],
          [TOTAL, 0],
        ],
      },
    ],
  },
  heightAt: () => 0,
  collide: () => false,
  pisteAt: () => null,
  isOnRoad: () => false,
  liftPath: (id) =>
    id === "L"
      ? {
          type,
          total: TOTAL,
          cum: [0, TOTAL],
          points: [
            { x: 0, y: 0, z: 0 },
            { x: TOTAL, y: 0, z: 0 },
          ],
        }
      : null,
});
const riding = (type, o = {}) => {
  const s = newState(0, 0, 7);
  Object.assign(s.player, { mode: "lift", liftId: "L", liftS: 200, x: 200, z: 0, y: 3, ...o });
  s.stats.hasSkis = true;
  return [s, world(type)];
};

ok(liftExitLabel(newState(0, 0, 7), world("chair_lift")) === null, "not on a lift: no exit label");
ok(liftExitLabel(...riding("chair_lift", { liftId: "nope" })) === null, "a lift the world does not know: no label");
ok(liftExitLabel(...riding("chair_lift")) === "Jump off", "chair lift: jump off");
ok(liftExitLabel(...riding("t-bar")) === "Let go", "T-bar: let go");
ok(onChair(...riding("chair_lift")) && ["t-bar", "magic_carpet", "gondola"].every((t) => !onChair(...riding(t))), "only leaving a chair is a jump");
ok(liftExitLabel(...riding("magic_carpet")) === "Step off", "magic carpet: step off");
ok(liftExitLabel(...riding("gondola", { y: 20 })) === "Open the door", "gondola mid-line and high: the door is locked");
ok(liftExitLabel(...riding("gondola", { liftS: 5, y: 20 })) === "Step out", "gondola near the bottom station: step out");
ok(liftExitLabel(...riding("gondola", { liftS: TOTAL - 5, y: 20 })) === "Step out", "gondola near the top station: step out");
ok(liftExitLabel(...riding("gondola", { y: 1 })) === "Step out", "gondola close to the ground: step out");

{
  const [s, w] = riding("gondola", { y: 20 });
  exitLift(s, w);
  ok(s.player.mode === "lift" && s.player.liftId === "L", "a locked gondola door keeps you on the lift");
  ok(s.liftDoor?.n === 1, "and counts the rattle");
  exitLift(s, w);
  exitLift(s, w);
  ok(s.liftDoor.n === 3 && s.player.mode === "lift", "three rattles later you are still inside");
}
{
  const [s, w] = riding("gondola", { liftS: 5, y: 1 });
  exitLift(s, w);
  ok(s.player.mode === "ski" && s.player.liftId === null, "an open gondola lets you out onto your skis");
}
{
  const [s, w] = riding("magic_carpet", { y: 0 });
  s.stats.hasSkis = false;
  exitLift(s, w);
  ok(s.player.mode === "walk" && s.player.liftId === null && s.player.speed === 0, "stepping off a carpet without skis: walking, standing still");
}
{
  const [s, w] = riding("t-bar", { y: 0 });
  exitLift(s, w);
  ok(
    (s.player.mode === "ski" || s.player.mode === "crashed") && s.player.liftId === null && !s.player.fastForward,
    "letting go of a T-bar: off the lift, on skis or sat down",
  );
  ok(s.player.liftDrop === null || s.player.liftDrop === undefined, "a surface lift has no drop");
}

const chairAt = (h) => {
  const [s, w] = riding("chair_lift", { y: h });
  exitLift(s, w);
  return [s, w];
};
{
  const [s] = chairAt(LIFT_HOP_H + LIFT_POWDER_H - 0.1);
  ok(s.player.liftDrop?.kind === 0 && s.player.mode === "ski", "a low chair exit is a hop: you stay on your skis");
}
{
  const [s] = chairAt(LIFT_HOP_H + LIFT_POWDER_H + 0.1);
  ok(s.player.liftDrop?.kind === 1 && s.player.mode === "crashed", "past the powder margin it is a fall");
}
{
  const [s] = chairAt(LIFT_HUGE_H + 0.1);
  ok(s.player.liftDrop?.kind === 2 && s.player.mode === "crashed", "a very high exit is a huge fall");
  ok(s.player.liftId === null, "and you are off the lift");
}
{
  const [s, w] = chairAt(LIFT_HUGE_H + 0.1);
  let landed = false;
  for (let i = 0; i < 600 && !landed; i++) {
    stepLiftDrop(s, w, 1 / 60);
    landed = !!s.player.liftDrop?.landed;
  }
  ok(landed, "the drop ends in a landing");
  for (let i = 0; i < 60 * 14 && s.player.liftDrop; i++) stepLiftDrop(s, w, 1 / 60);
  ok(!s.player.liftDrop, "and the drop record clears after a while");
}
{
  const CANNON = { x: TOTAL + 15, z: 0 };
  const getOff = (cannonTop) => {
    const [s, w] = riding("chair_lift", { liftS: TOTAL, x: TOTAL, y: 6 });
    w.normalAt = (_x, _z, o) => Object.assign(o, { x: 0, y: 1, z: 0 });
    w.collide = (p, r) => p.y <= cannonTop && Math.hypot(p.x - CANNON.x, p.z - CANNON.z) < 1 + r;
    stepLift(s, w, 0.1);
    const { x, z, yaw } = s.player;
    const ahead = (CANNON.x - x) * -Math.sin(yaw) + (CANNON.z - z) * -Math.cos(yaw);
    return { mode: s.player.mode, aside: Math.sqrt(Math.max(0, (CANNON.x - x) ** 2 + (CANNON.z - z) ** 2 - ahead ** 2)) };
  };
  const free = getOff(-1);
  const turned = getOff(2.7);
  ok(free.mode === "ski" && free.aside < 0.1, "a rider who gets off at the top faces straight ahead");
  ok(turned.mode === "ski" && turned.aside > 2, "and away from a snow cannon that stands there, lower than the chair was");
}
{
  const s = newState(0, 0, 7);
  ok(stepLiftDrop(s, world("chair_lift"), 0.1) === false, "no drop in progress: nothing to step");
}

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}

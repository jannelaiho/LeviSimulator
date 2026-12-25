import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { cabinOf } from "./src/drive/cockpit.ts";
export { rollsOver } from "./src/drive/fov.ts";
export { STEERING_WHEEL, wheelTurn } from "./src/drive/steeringWheel.ts";
export { N_CAR_VARIANTS, vehicleShape } from "./src/drive/vehicleLook.ts";
export { depthPatch, surfacePatch } from "./src/npc/body/shader.ts";
export { newPose } from "./src/npc/rig.ts";
export { EYES, FARM, newArmFrame, newBodyFrame, placeArm, placeFigure } from "./src/npc/skeleton.ts";
export { carRidePose, DRIVER_PLACE } from "./src/player/ridePose.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const shapes = [
  ...[...Array(g.N_CAR_VARIANTS).keys()].map((i) => [`car ${i}`, g.vehicleShape("car", i)]),
  ...["taxi", "pickup", "van", "police", "snowcat"].map((kind) => [kind, g.vehicleShape(kind)]),
];
const wheel = g.STEERING_WHEEL;
const body = g.newBodyFrame();
const arm = g.newArmFrame();
const GRIP = g.FARM + 0.025;

function driver(seat, scale, steer) {
  const pose = g.carRidePose(g.newPose(), 0, 0, 0, scale, "car", 1, steer);
  const at = [g.DRIVER_PLACE.x, seat.y - g.DRIVER_PLACE.under, seat.z - g.DRIVER_PLACE.ahead];
  const motion = g.placeFigure(body, ...at, 0, pose, { scale, bulk: 1, stoop: 0 });
  const hands = [true, false].map((left) => {
    g.placeArm(arm, body.torso, motion.pose, left, 1, motion);
    const e = arm.fore.elements;
    return { x: e[12] - e[4] * GRIP, y: e[13] - e[5] * GRIP, z: e[14] - e[6] * GRIP };
  });
  return { eye: g.EYES.clone().applyMatrix4(body.head), hands };
}

let underTop = 9;
let overDash = 9;
let behindGlass = 9;
let overRim = 9;
for (const [kind, shape] of shapes) {
  const cabin = g.cabinOf(shape, kind.split(" ")[0]);
  for (const scale of [0.9, 1, 1.1]) {
    const { eye } = driver(cabin.seat, scale, 0);
    underTop = Math.min(underTop, cabin.top[1] - eye.y);
    overDash = Math.min(overDash, eye.y - cabin.foot[1]);
    overRim = Math.min(overRim, eye.y - (cabin.seat.y + wheel.up + wheel.r * Math.cos(wheel.tilt)));
    behindGlass = Math.min(behindGlass, eye.z - cabin.foot[0]);
  }
}
ok(underTop > 0.1, `every driver's eyes are under the top of the windscreen (${underTop.toFixed(2)} m in the lowest)`);
ok(overDash > 0.14 && overRim > 0, `and see over the dashboard and the wheel (${overDash.toFixed(2)} and ${overRim.toFixed(2)} m)`);
ok(behindGlass > 0.4, `from behind the foot of the windscreen (${behindGlass.toFixed(2)} m)`);
ok(g.cabinOf(g.vehicleShape("snowmobile"), "snowmobile") === null && g.cabinOf(undefined, "kicksled") === null, "a snowmobile and a kick sled have no cab");

const { seat } = g.cabinOf(g.vehicleShape("van"), "van");
for (const scale of [0.9, 1, 1.1]) {
  let off = 0;
  for (const steer of [-1, -0.5, 0, 0.5, 1])
    for (const { x, y, z } of driver(seat, scale, steer).hands) {
      const dx = x - wheel.x;
      const dy = y - seat.y - wheel.up;
      const dz = z - seat.z + wheel.ahead;
      const onDisc = dy * Math.cos(wheel.tilt) - dz * Math.sin(wheel.tilt);
      const offDisc = dy * Math.sin(wheel.tilt) + dz * Math.cos(wheel.tilt);
      off = Math.max(off, Math.hypot(Math.hypot(dx, onDisc) - wheel.r, offDisc));
    }
  ok(off < 0.05, `size ${scale}: the hands stay on the wheel from lock to lock (${(off * 100).toFixed(1)} cm off its rim)`);
}
const [left, right] = driver(seat, 1, 1).hands;
ok(g.wheelTurn(1) < 0 && left.y > right.y + 0.1, "steering right lifts the left hand and lowers the right");

const joints = { shoulder: [0, 0], wrist: [0, 0], ankle: [0], hipAt: [0, 1], knee: [0, 0], eye: [0, 0, 0], fingers: {} };
const numbers = new Proxy(joints, { get: (o, k) => (k in o ? o[k] : 1) });
numbers.fingers = { knuckle: 1, middle: 1, thumb: 1 };
const patched = (patch) => {
  const sh = { uniforms: {}, vertexShader: "#include <common>\n#include <begin_vertex>", fragmentShader: "" };
  patch(sh, {}, numbers);
  return sh.vertexShader;
};
ok(
  !patched(g.surfacePatch).includes("#define BODY_SHADOW") && patched(g.depthPatch).includes("#define BODY_SHADOW"),
  "the head is left out of the picture, not out of the shadow",
);

{
  const flip = (roll, pitch, rest = false) => ({ roll, pitch, rest });
  ok(!g.rollsOver(null, true) && !g.rollsOver(flip(0, -0.6), false), "a hop off a snow bank keeps the driver's view");
  ok(g.rollsOver(flip(1.2, 0), false) && g.rollsOver(flip(0, -1.4), false), "a vehicle on its side or its nose is seen from outside");
  ok(g.rollsOver(flip(6.2, 0), true), "and stays so through a whole roll, until the wheels are down");
  ok(g.rollsOver(flip(0, 0, true), false), "one that has come to rest is seen from outside");
}

if (bad) process.exit(1);

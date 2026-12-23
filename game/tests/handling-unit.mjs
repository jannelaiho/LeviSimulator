import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { toSurface } = await import("./helpers/surface.mjs");
const g = await bundleWorld(`
export { applyDriveCommand, driveOf, makeVehicle, stepDrive } from "./src/sim/vehicle.ts";
export { VEHICLE_SPECS } from "./src/sim/vehicleBase.ts";
export { newState } from "./src/sim/state.ts";
export * as THREE from "three";
export { seatAt, seatUpOf } from "./src/player/vehicleSeat.ts";
export { carRidePose, kickSledPose, KICKSLED_ANCHOR } from "./src/player/ridePose.ts";
export { newPose } from "./src/npc/rig.ts";
export { cabinRidePose, HIP_ON_SEAT } from "./src/player/sit.ts";
export { CABIN_BENCH, CABIN_FLOOR } from "./src/world/liftShapes.ts";
export { FARM, HIP_H, newArmFrame, newBodyFrame, placeArm, placeFigure, SHIN, THIGH } from "./src/npc/skeleton.ts";
export { CAR_HEADROOM, SEAT_DEPTH } from "./src/npc/body/shader.ts";
export { vehicleShape, N_CAR_VARIANTS, UNDER_TRAY } from "./src/drive/vehicleLook.ts";
export { makeVehicleModel } from "./src/drive/models.ts";
export { drivingFov } from "./src/drive/fov.ts";
export { applyDamageLook } from "./src/drive/crash.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 60;
const flat = {
  heightAt: () => 0,
  normalAt: (_x, _z, n) => Object.assign(n, { x: 0, y: 1, z: 0 }),
  collide: () => false,
  isOnRoad: () => true,
  pisteAt: () => null,
  venueNear: () => null,
  features: { spawns: [], lakes: [] },
};
const sit = (kind, speed = 0) => {
  const s = g.newState();
  g.driveOf(s).seeded = true;
  const v = g.makeVehicle(s, kind, 0, 0, 0, "#b03020", flat);
  Object.assign(s.player, { x: 1.8, z: 0, mode: "walk" });
  g.applyDriveCommand(s, { a: "enterOwn", id: v.id }, flat);
  Object.assign(v, { snow: 0, screen: 0, frost: 0, vz: -speed, speed });
  const step = (forward, right, seconds, until = () => false) => {
    let t = 0;
    for (; t < seconds && !until(); t += DT) g.stepDrive(s, { forward, right, strafe: 0 }, flat, DT);
    return t;
  };
  return { v, step };
};

const CARS = ["car", "van", "taxi", "pickup", "police"];
for (const kind of CARS) {
  const from = 50 / 3.6;
  const coast = sit(kind, from);
  const t = coast.step(0, 0, 60, () => coast.v.speed < 0.2);
  ok(t > 10 && t < 25, `${kind}: rolls to a stop from 50 km/h with no key held, in ${t.toFixed(0)} s`);
  const stop = sit(kind, from);
  stop.step(-1, 0, 10, () => stop.v.speed < 0.2);
  ok(-stop.v.z < 18, `${kind}: brakes from 50 km/h in ${(-stop.v.z).toFixed(0)} m`);
  const go = sit(kind);
  go.step(1, 0, 60);
  ok(go.v.speed > 0.7 * g.VEHICLE_SPECS[kind].maxV, `${kind}: still reaches ${(go.v.speed * 3.6).toFixed(0)} km/h`);
}
{
  const sled = sit("snowmobile", 50 / 3.6);
  const t = sled.step(0, 0, 60, () => sled.v.speed < 0.2);
  ok(t > 5 && t < 20, `snowmobile: stops by itself in ${t.toFixed(0)} s`);
}

for (const kind of [...CARS, "snowmobile", "snowcat"]) {
  const ahead = sit(kind);
  ahead.step(1, 1, 2);
  const back = sit(kind);
  back.step(-1, 1, 2);
  ok(ahead.v.yaw < -0.1 && back.v.yaw > 0.1, `${kind}: D turns it right going ahead, and swings its tail right in reverse`);
}
{
  const cat = sit("snowcat");
  cat.step(0, 1, 1);
  ok(cat.v.yaw < -0.3, "snowcat: still turns on the spot");
}

// how far the ankle hangs below the hip, in metres
const drop = (hip, knee) => g.THIGH * Math.cos(hip) + g.SHIN * Math.cos(hip - knee);
for (const scale of [0.9, 1, 1.1]) {
  const p = g.newPose();
  g.carRidePose(p, 0, 0, 0, scale, "car");
  const hipOverSeat = (g.HIP_H - p.crouch) * scale + 0.25 - 0.97;
  let low = 9;
  let gap = 9;
  let ceiling = 9;
  for (const shape of [...Array(g.N_CAR_VARIANTS).keys()].map((i) => g.vehicleShape("car", i)).concat(g.vehicleShape("taxi"), g.vehicleShape("pickup"))) {
    low = Math.min(low, shape.seatY + hipOverSeat - drop(p.hipL, p.kneeL) * scale);
    const tray = Math.min(...shape.body.top.map(([, y]) => y)) - g.UNDER_TRAY;
    gap = Math.min(gap, shape.seatY + hipOverSeat - g.SEAT_DEPTH * scale - tray);
    ceiling = Math.min(ceiling, shape.body.roof[2] - (shape.seatY + hipOverSeat - g.SEAT_DEPTH * scale + g.CAR_HEADROOM));
  }
  ok(gap >= -0.001, `size ${scale}: nobody sits lower than the tray under the car (${gap.toFixed(3)} m to spare in the lowest)`);
  ok(p.underRoof === 1 && ceiling >= 0.03, `size ${scale}: hats flatten under the roof of every car (${ceiling.toFixed(3)} m below its top in the lowest)`);
  ok(low > 0.12, `size ${scale}: the driver's ankles stay above the floor of every car (lowest ${low.toFixed(2)} m over the road)`);
}
const isRing = ({ geo, role }) => {
  const size = geo.boundingBox.getSize(new g.THREE.Vector3());
  return role === "trim" && geo.boundingBox.max.x < 0 && [size.x, Math.hypot(size.y, size.z)].every((d) => d > 0.3 && d < 0.4);
};
const DRIVEN = [...Array(g.N_CAR_VARIANTS).keys()]
  .map((i) => ["car", i])
  .concat([
    ["taxi", 0],
    ["pickup", 0],
  ]);
for (const [kind, variant] of DRIVEN) {
  const shape = g.vehicleShape(kind, variant);
  for (const { geo } of shape.parts) geo.computeBoundingBox();
  const rings = shape.parts.filter(isRing).map(({ geo }) => geo);
  let off = 0;
  for (const [scale, bulk] of [
    [0.88, 0.9],
    [1, 1],
    [1.1, 1.2],
  ]) {
    const pose = g.carRidePose(g.newPose(), 0, 0, 0, scale, kind, bulk);
    const seatUp = g.seatUpOf(shape.seatY);
    const at = g.seatAt({ x: 0, y: seatUp, z: 0, yaw: 0, kind, seatZ: shape.seatZ, seatUp }, 0, { x: 0, y: 0, z: 0 });
    const body = g.newBodyFrame();
    const arm = g.newArmFrame();
    const motion = g.placeFigure(body, at.x, at.y, at.z, 0, pose, { scale, bulk, stoop: 0 });
    for (const left of [true, false]) {
      g.placeArm(arm, body.torso, motion.pose, left, bulk, motion);
      const hand = new g.THREE.Vector3(0, -g.FARM - 0.025, 0).applyMatrix4(arm.fore);
      off = Math.max(off, toSurface(g.THREE, rings, hand));
    }
  }
  ok(
    rings.length === 1 && off < 0.04,
    `${kind} ${variant}: hands of every size of driver are on the drawn steering wheel (${(off * 100).toFixed(1)} cm off, ${rings.length} wheel)`,
  );
}
for (const scale of [0.9, 1, 1.1]) {
  const p = g.newPose();
  g.cabinRidePose(p, 0, 0, scale);
  const hip = p.rootY + (g.HIP_H - p.crouch) * scale;
  ok(Math.abs(hip - g.CABIN_BENCH - g.HIP_ON_SEAT) < 0.01, `size ${scale}: sits on the bench of the gondola cabin`);
  const sole = hip - (drop(p.hipL, p.kneeL) + g.HIP_H - g.THIGH - g.SHIN) * scale;
  ok(Math.abs(sole - g.CABIN_FLOOR) < 0.06, `size ${scale}: feet on the cabin floor (${(sole - g.CABIN_FLOOR).toFixed(2)} m off)`);
}
{
  const p = g.newPose();
  g.kickSledPose(p, 0, 0, 1, 1);
  ok(p.torsoPitch > 0.2 && p.hipL < 0 && p.shL > 0.5, "whoever pushes a kick sled leans to the bar with the feet behind");
}
{
  const m = g.makeVehicleModel("car", "#b03020");
  const v = { id: 1, kind: "car", dent: [0.6, 0, 0, 0], bumper: [1, 0], cracked: false, airbag: false, flip: null, air: false };
  g.applyDamageLook(m, v, 0, 0.016);
  const lids = m.root.userData.crash.bonnet;
  const roof = Math.max(...m.shape.body.screen.map((p) => p[1]));
  ok(lids.length === 2 && lids.every((l) => l.position.y < roof), "a buckled bonnet stays below the windscreen's top");
}

for (const chosen of [50, 65, 90]) {
  ok(g.drivingFov(chosen, 0, false) === chosen, `a parked car keeps the chosen ${chosen} degree view`);
  ok(g.drivingFov(chosen, 30, true) === chosen, `calm motion keeps ${chosen} degrees at speed`);
}
ok(g.drivingFov(65, 30, false) === 83 && g.drivingFov(65, 60, false) === 89, "speed widens the usual view as before");
ok(g.drivingFov(90, 60, false) === 95, "a wide view stops at 95 degrees");

if (bad) process.exit(1);
console.log("ALL OK");

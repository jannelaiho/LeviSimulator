import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { toSurface } = await import("./helpers/surface.mjs");
const g = await bundleWorld(`
export { RemotePlayers, remoteCarModel } from "./src/net/remotes.ts";
export { MODES, VEHICLES, rideCode, yawToWire } from "./src/net/protocol.ts";
export { newPose } from "./src/npc/rig.ts";
export { FARM, newArmFrame, newBodyFrame, placeArm, placeBody, placeRoot } from "./src/npc/skeleton.ts";
export { kickSledPose, sledRidePose } from "./src/player/ridePose.ts";
export { seatOnSled } from "./src/player/sledSeat.ts";
export { makeVehicleModel } from "./src/drive/models.ts";
export { vehicleShape } from "./src/drive/vehicleLook.ts";
export * as THREE from "three";
`);
const { THREE } = g;
const { Euler, Matrix4, Object3D, Quaternion, Vector3 } = THREE;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const kick = g.makeVehicleModel("kicksled", "#aa3322").root;
kick.updateMatrixWorld(true);
const kickParts = [];
kick.traverse((o) => o.isMesh && kickParts.push(o.geometry.clone().applyMatrix4(o.matrixWorld)));
const highUp = (geo) => {
  geo.computeBoundingBox();
  return geo.boundingBox.min.y > 0.9;
};
const GRIPS = {
  snowmobile: g
    .vehicleShape("snowmobile")
    .parts.filter((p) => p.tag === "bar" && p.role === "black")
    .map((p) => p.geo),
  kicksled: kickParts.filter(highUp),
};
for (const kind of ["snowmobile", "kicksled"]) ok(GRIPS[kind].length > 0, `${kind}: the drawn handlebar is found`);
const BACK_SEATS = { snowmobile: new Vector3(0, 1.01, 0.82), kicksled: new Vector3(0, 0.67, -0.25) };
const SLOPE = (20 * Math.PI) / 180;
const SLOPES = {
  "flat snow": [0, 0],
  uphill: [SLOPE, 0],
  downhill: [-SLOPE, 0],
  "across a slope": [0, SLOPE],
  "across it the other way": [0, -SLOPE],
  "a slope taken aslant": [0.25, -0.3],
};
const YAW = 2.1;
const AT = new Vector3(3, 5, -20);

const body = g.newBodyFrame();
const arm = g.newArmFrame();
const sledOf = ([pitch, roll]) => new Matrix4().compose(AT, new Quaternion().setFromEuler(new Euler(pitch, YAW, roll, "YXZ")), new Vector3(1, 1, 1));

function worstHand(kind, sled, pose, bulk) {
  let worst = 0;
  for (const left of [true, false]) {
    g.placeArm(arm, body.torso, pose, left, bulk);
    const hand = new Vector3(0, -g.FARM - 0.025, 0).applyMatrix4(arm.fore);
    worst = Math.max(worst, toSurface(THREE, GRIPS[kind], hand.applyMatrix4(sled.clone().invert())));
  }
  return worst;
}
const offSeat = (sled, kind) => new Vector3().setFromMatrixPosition(body.pelvis).distanceTo(BACK_SEATS[kind].clone().applyMatrix4(sled));
const cm = (m) => `${(m * 100).toFixed(1)} cm`;

for (const [slope, tilt] of Object.entries(SLOPES)) {
  const sled = sledOf(tilt);
  const car = { x: AT.x, y: AT.y, z: AT.z, yaw: YAW, pitch: tilt[0], roll: tilt[1] };
  for (const kind of ["snowmobile", "kicksled"]) {
    let worst = 0;
    for (const scale of [0.9, 1, 1.1]) {
      const pose = g.newPose();
      if (kind === "snowmobile") g.sledRidePose(pose, { role: 0, scale, bulk: 1, speed: 0, steer: 0, time: 1 });
      else g.kickSledPose(pose, 0, 1, scale, 1);
      const figure = new Object3D();
      g.seatOnSled(figure, { ...car, kind }, 0, 0.7);
      figure.updateMatrixWorld();
      g.placeRoot(body.root, 0, 0, 0, 0.7, pose, scale);
      body.root.premultiply(figure.matrixWorld);
      g.placeBody(body, pose, 0);
      worst = Math.max(worst, worstHand(kind, sled, pose, 1));
    }
    ok(worst < 0.03, `own screen, ${kind}, ${slope}: hands within ${cm(worst)} of the grips`);
  }
  const pose = g.newPose();
  g.sledRidePose(pose, { role: 1, scale: 1, bulk: 1, speed: 0, steer: 0, time: 1 });
  const figure = new Object3D();
  g.seatOnSled(figure, { ...car, kind: "snowmobile" }, 1, 0.7);
  figure.updateMatrixWorld();
  g.placeRoot(body.root, 0, 0, 0, 0.7, pose, 1);
  body.root.premultiply(figure.matrixWorld);
  g.placeBody(body, pose, 0);
  ok(offSeat(sled, "snowmobile") < 0.03, `own screen, passenger, ${slope}: ${cm(offSeat(sled, "snowmobile"))} from the seat`);
}

const remotes = new g.RemotePlayers(new THREE.Scene(), { heightAt: () => AT.y });
const look = [0xff0000, 0x0000ff, 0, 0, 0xffffff, 0, 0];
const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 3000);
cam.position.set(AT.x, AT.y + 2, AT.z + 10);
cam.updateMatrixWorld(true);
const DRIVER = 2;
const PASSENGER = 3;
const wire = (id, mode, veh, vcol) => {
  const yaw = g.yawToWire(YAW);
  return [id, 0, AT.x * 100, AT.y * 100, AT.z * 100, yaw, g.MODES.indexOf(mode), 0, 0, 0, 0, veh, vcol, ""];
};
const drawn = new Map();
const add = remotes.batch.add.bind(remotes.batch);
remotes.batch.add = (x, y, z, yaw, pose, renderedLook, ...rest) => {
  drawn.set(drawn.size, { x, y, z, yaw, pose, look: renderedLook });
  add(x, y, z, yaw, pose, renderedLook, ...rest);
};
for (const kind of ["snowmobile", "kicksled"])
  for (const [slope, tilt] of Object.entries(SLOPES)) {
    const sled = sledOf(tilt);
    g.remoteCarModel.fn = () => ({ y: AT.y, pitch: tilt[0], roll: tilt[1] });
    for (const id of [DRIVER, PASSENGER]) remotes.add(id, "x", look);
    const t = performance.now();
    const states = [wire(DRIVER, "drive", g.VEHICLES.indexOf(kind) + 1, 0), wire(PASSENGER, "ride", 0, g.rideCode(DRIVER, 1))];
    for (const dt of [1200, 900, 600]) remotes.ingest(t - dt, states, 1);
    for (let i = 0; i < 40; i++) {
      drawn.clear();
      remotes.update(0.05, 1, cam, 12, false);
    }
    const [driver, passenger] = drawn.values();
    const settle = (who) => {
      g.placeRoot(body.root, who.x, who.y, who.z, who.yaw, who.pose, who.look.scale);
      g.placeBody(body, who.pose, 0);
    };
    settle(driver);
    const off = worstHand(kind, sled, driver.pose, driver.look.bulk);
    ok(off < 0.03, `a friend's screen, ${kind}, ${slope}: hands within ${cm(off)} of the grips`);
    settle(passenger);
    ok(offSeat(sled, kind) < 0.03, `a friend's screen, ${kind} passenger, ${slope}: ${cm(offSeat(sled, kind))} from the seat`);
  }

if (bad) process.exit(1);
console.log("ALL OK");

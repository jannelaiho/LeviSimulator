import { installBody } from "./helpers/body.mjs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const { DRAWN_FIGURE, drawFigure } = await import("./helpers/drawnFigure.mjs");
const { FriendScreen, friendClock } = await import("./helpers/friend.mjs");
const { toSurface } = await import("./helpers/surface.mjs");
const g = await bundleWorld(`
export { installBody } from "./src/npc/body/mesh.ts";
export { RemotePlayers, remoteCarModel } from "./src/net/remotes.ts";
export { rideCode } from "./src/net/protocol.ts";
export { newPose } from "./src/npc/rig.ts";
export { carRidePose, kickSledPose, sledRidePose } from "./src/player/ridePose.ts";
export { seatFigure, seatUpOf } from "./src/player/vehicleSeat.ts";
export { makeVehicleModel } from "./src/drive/models.ts";
export { vehicleShape } from "./src/drive/vehicleLook.ts";
export * as THREE from "three";
${DRAWN_FIGURE}`);
installBody(g);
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
const CARS = ["taxi", "pickup"];
for (const kind of CARS) {
  const shape = g.vehicleShape(kind);
  for (const { geo } of shape.parts) geo.computeBoundingBox();
  GRIPS[kind] = shape.parts
    .filter(({ geo, role }) => {
      const size = geo.boundingBox.getSize(new Vector3());
      return role === "trim" && geo.boundingBox.max.x < 0 && [size.x, Math.hypot(size.y, size.z)].every((d) => d > 0.3 && d < 0.4);
    })
    .map(({ geo }) => geo);
  ok(GRIPS[kind].length === 1, `${kind}: the drawn steering wheel is found`);
}
const seatsOf = (kind) => {
  if (!CARS.includes(kind)) return {};
  const { seatY, seatZ } = g.vehicleShape(kind);
  return { seatY, seatZ, seatUp: g.seatUpOf(seatY) };
};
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

const sledOf = ([pitch, roll]) => new Matrix4().compose(AT, new Quaternion().setFromEuler(new Euler(pitch, YAW, roll, "YXZ")), new Vector3(1, 1, 1));

function worstHand(kind, sled, { hand }, place = new Matrix4()) {
  const toSled = sled.clone().invert().multiply(place);
  return Math.max(...[true, false].map((left) => toSurface(THREE, GRIPS[kind], hand(left, 0.025).applyMatrix4(toSled))));
}
const offSeat = (sled, kind, { body }, place = new Matrix4()) =>
  new Vector3().setFromMatrixPosition(body.pelvis).applyMatrix4(place).distanceTo(BACK_SEATS[kind].clone().applyMatrix4(sled));
const cm = (m) => `${(m * 100).toFixed(1)} cm`;

for (const [slope, tilt] of Object.entries(SLOPES)) {
  const sled = sledOf(tilt);
  const car = { x: AT.x, y: AT.y, z: AT.z, yaw: YAW, pitch: tilt[0], roll: tilt[1] };
  for (const kind of ["snowmobile", "kicksled", ...CARS]) {
    const { seatZ, seatUp } = seatsOf(kind);
    let worst = 0;
    for (const scale of [0.9, 1, 1.1]) {
      const pose = g.newPose();
      if (kind === "snowmobile") g.sledRidePose(pose, 1, 0, 0, scale, 0);
      else if (kind === "kicksled") g.kickSledPose(pose, 0, 1, scale, 1);
      else g.carRidePose(pose, 1, 0, 0, scale, kind, 1);
      const figure = new Object3D();
      g.seatFigure(figure, { ...car, y: car.y + (seatUp ?? 0), kind, seatZ, seatUp }, 0, 0.7);
      figure.updateMatrixWorld();
      worst = Math.max(worst, worstHand(kind, sled, drawFigure(g, pose, { scale, bulk: 1 }, { yaw: 0.7 }), figure.matrixWorld));
    }
    ok(worst < 0.03, `own screen, ${kind}, ${slope}: hands within ${cm(worst)} of the ${seatUp === undefined ? "grips" : "wheel"}`);
  }
  const pose = g.newPose();
  g.sledRidePose(pose, 1, 0, 1, 1, 0);
  const figure = new Object3D();
  g.seatFigure(figure, { ...car, kind: "snowmobile" }, 1, 0.7);
  figure.updateMatrixWorld();
  const off = offSeat(sled, "snowmobile", drawFigure(g, pose, { scale: 1, bulk: 1 }, { yaw: 0.7 }), figure.matrixWorld);
  ok(off < 0.03, `own screen, passenger, ${slope}: ${cm(off)} from the seat`);
}

const remotes = new g.RemotePlayers(new THREE.Scene(), { heightAt: () => AT.y });
const look = [0xff0000, 0x0000ff, 0, 0, 0xffffff, 0, 0];
const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 3000);
cam.position.set(AT.x, AT.y + 2, AT.z + 10);
cam.updateMatrixWorld(true);
const DRIVER = 2;
const PASSENGER = 3;
const screen = new FriendScreen(remotes, cam, friendClock());
const there = { x: AT.x, y: AT.y, z: AT.z, yaw: YAW };
const drawn = [];
const seatedFlat = {};
const add = remotes.batch.add.bind(remotes.batch);
remotes.batch.add = (x, y, z, yaw, pose, renderedLook, ...rest) => {
  drawn.push({ x, y, z, yaw, pose, look: renderedLook });
  add(x, y, z, yaw, pose, renderedLook, ...rest);
};
for (const kind of ["snowmobile", "kicksled", ...CARS])
  for (const [slope, tilt] of Object.entries(SLOPES)) {
    const sled = sledOf(tilt);
    g.remoteCarModel.fn = () => ({ y: AT.y, pitch: tilt[0], roll: tilt[1], ...seatsOf(kind) });
    for (const id of [DRIVER, PASSENGER]) remotes.add(id, "x", look);
    const friends = [
      { id: DRIVER, mode: "drive", vehicle: kind, ...there },
      { id: PASSENGER, mode: "ride", vcol: g.rideCode(DRIVER, 1), ...there },
    ];
    let lastFrame = [];
    drawn.length = 0;
    screen.keep(friends, 2, 0.05, () => (lastFrame = drawn.splice(0)));
    const [driver, passenger] = lastFrame;
    const settle = (who) => drawFigure(g, who.pose, who.look, who);
    const off = worstHand(kind, sled, settle(driver));
    ok(off < 0.03, `a friend's screen, ${kind}, ${slope}: hands within ${cm(off)} of the grips`);
    if (CARS.includes(kind)) {
      const inCar = new Vector3(passenger.x, passenger.y, passenger.z).applyMatrix4(sled.clone().invert());
      seatedFlat[kind] ??= inCar;
      ok(
        inCar.distanceTo(seatedFlat[kind]) < 0.02 && passenger.pose.rootPitch === tilt[0],
        `a friend's screen, ${kind} passenger, ${slope}: in the same place of the car`,
      );
      continue;
    }
    const slid = offSeat(sled, kind, settle(passenger));
    ok(slid < 0.03, `a friend's screen, ${kind} passenger, ${slope}: ${cm(slid)} from the seat`);
  }

if (bad) process.exit(1);
console.log("ALL OK");

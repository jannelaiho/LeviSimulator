import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { Vehicles } from "./src/npc/vehicles.ts";
export { applyDamageLook } from "./src/drive/crash.ts";
export { newMotion, stepMotion } from "./src/drive/bodyMotion.ts";
export { makeVehicleModel, syncWheels } from "./src/drive/models.ts";
export * as THREE from "three";
export { LAMP_ID } from "./src/drive/lampState.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DT = 1 / 60;

{
  const m = g.newMotion(14, 0);
  let v = 14;
  for (let t = 0; t < 1; t += DT) g.stepMotion(m, (v -= 6 * DT), 0, DT, 0.34, 2.7);
  ok(m.dive < -0.03, `the nose dips under braking (${m.dive.toFixed(3)})`);
  let up = 0;
  for (let t = 0; t < 4; t += DT) {
    g.stepMotion(m, v, 0, DT, 0.34, 2.7);
    up = Math.max(up, m.dive);
  }
  ok(up > 0.005 && Math.abs(m.dive) < 0.001, `rises past level once and then lies still (${up.toFixed(3)}, ${m.dive.toFixed(4)})`);
}

{
  const m = g.newMotion(8, 0);
  let yaw = 0;
  for (let t = 0; t < 2; t += DT) g.stepMotion(m, 8, (yaw -= 0.5 * DT), DT, 0.34, 2.7);
  ok(m.lean > 0.03, `turning right lifts the right side (${m.lean.toFixed(3)})`);
  ok(m.steer < -0.1, `and the front wheels point right (${m.steer.toFixed(2)})`);
}

{
  const ends = [1 / 144, 1 / 60, 1 / 20].map((dt) => {
    const m = g.newMotion(14, 0);
    for (let t = 0, v = 14; t < 0.999; t += dt) g.stepMotion(m, (v -= 6 * dt), 0, dt, 0.34, 2.7);
    return m.dive;
  });
  ok(Math.max(...ends) - Math.min(...ends) < 0.006, `the dip is the same at 20, 60 and 144 frames a second (${ends.map((d) => d.toFixed(3)).join(", ")})`);
}

{
  const straight = { id: "a", kind: "main", width: 7.5, points: Array.from({ length: 11 }, (_, i) => [0, -i * 20]) };
  const side = { id: "b", kind: "main", width: 7.5, points: Array.from({ length: 11 }, (_, i) => [i * 20, -200]) };
  const world = {
    features: { roads: [straight, side], lifts: [], pistes: [], venues: [], buildings: [] },
    heightAt: () => 0,
    isOnRoad: () => true,
    collide: () => false,
  };
  const traffic = new g.Vehicles(world, 1);
  const v = traffic.list[0];
  Object.assign(v, { active: true, type: 0, style: 0, slot: -1, v: 13, vmax: 13, x: 1.9, z: -100, yaw: 0, honkT: 0, stopT: 0 });
  v.cur = { r: 0, i: 5, dir: 1, t: 0 };
  // the body moves only while it is drawn: a car last drawn in a corner keeps the wheels it had there
  v.motion = { ...g.newMotion(13, 0), steer: 0.4 };
  const c = { dt: DT, px: 1e6, pz: 1e6, pmode: "walk", obstacles: [], bodies: [] };
  let atCorner = 99;
  let braked = 0;
  let flicks = 0;
  let was = false;
  let blinked = 0;
  for (let t = 0; t < 14 && Math.abs(v.yaw) < 1.2; t += DT) {
    traffic.drive(v, c, 1e6, v.vmax);
    if (v.z < -100 && v.z > -195) {
      if (v.braking) braked += DT;
      if (v.braking !== was) flicks++;
      was = v.braking;
      if (v.blink === 1) blinked += DT;
    }
    if (Math.abs(v.yaw) > 0.4) atCorner = Math.min(atCorner, v.v);
  }
  ok(atCorner < 6, `a car slows down for a square corner (${atCorner.toFixed(1)} m/s)`);
  ok(braked > 1 && flicks <= 2, `its brake lamps come on once on the way (${braked.toFixed(1)} s, ${flicks} changes)`);
  ok(blinked > 1.5, `and it blinks to the side it turns to (${blinked.toFixed(1)} s)`);
  for (let t = 0; t < 4; t += DT) traffic.drive(v, c, 1e6, v.vmax);
  ok(!v.blink && v.v > 9, `after the corner the blinker is off and the car speeds up, also out of view (${v.v.toFixed(1)} m/s)`);
}

{
  const world = { features: { roads: [], lifts: [], pistes: [], venues: [], buildings: [] }, heightAt: () => 0, isOnRoad: () => true, collide: () => false };
  const { meshes } = new g.Vehicles(world, 1);
  const rows = { car: 0, taxi: 1, bus: 2, plough: 4, pickup: 14, van: 15 };
  for (const [name, row] of Object.entries(rows)) {
    const ids = new Set(meshes[row][2].geometry.getAttribute("dirt").array);
    ok(
      Object.values(g.LAMP_ID).every((id) => ids.has(id)),
      `a ${name} has brake lamps and a blinker on each side`,
    );
  }
}

{
  const m = g.makeVehicleModel("car", "#aa3322");
  const at = () => {
    g.syncWheels(m);
    m.root.updateMatrixWorld(true);
    const M = new g.THREE.Matrix4();
    return m.wheelSets.flatMap((set) =>
      set.wheels.map((_, k) => (set.tyres.getMatrixAt(k, M), new g.THREE.Vector3().setFromMatrixPosition(M.premultiply(set.tyres.matrixWorld)))),
    );
  };
  const flat = at();
  Object.assign(m.motion, { dive: -0.05, lean: 0.06 });
  m.body.rotation.set(-0.05, 0, 0.06);
  const off = Math.max(...at().map((p, i) => p.distanceTo(flat[i])));
  const wreck = { id: 1, kind: "car", dent: null, bumper: null, cracked: false, airbag: false, air: false };
  for (const [how, rest] of [
    ["rolling", false],
    ["at rest", true],
  ]) {
    g.applyDamageLook(m, { ...wreck, flip: { roll: Math.PI, pitch: 0, rest } }, 0, DT);
    const inBody = at().map((p) => m.body.worldToLocal(p));
    const loose = Math.max(...inBody.map((p, i) => p.distanceTo(flat[i])));
    ok(loose < 1e-6, `an upside-down car, ${how}, keeps its wheels on their axles (${(loose * 1000).toFixed(1)} mm)`);
  }
  ok(flat.length === 4 && off < 1e-6, `the wheels stay on the road while the body dips and leans (${(off * 1000).toFixed(3)} mm)`);
}

{
  const dips = [60, 120, 144].map((fps) => {
    const m = g.newMotion(20, 0);
    let sum = 0;
    for (let f = 0; f < fps * 2; f++) {
      g.stepMotion(m, 20 - 7 * (Math.floor((f / fps) * 60) / 60), 0, 1 / fps, 0.34, 2.7);
      if (f > fps) sum += m.dive / fps;
    }
    return sum;
  });
  ok(
    Math.max(...dips) / Math.min(...dips) > 0.95 && dips[0] < -0.04,
    `a speed that changes 60 times a second dips the nose alike on every screen (${dips.map((d) => d.toFixed(3)).join(", ")})`,
  );
}

{
  const world = {
    features: { roads: [], lifts: [], pistes: [], venues: [], buildings: [] },
    heightAt: (_x, z) => -z / 10,
    isOnRoad: () => true,
    collide: () => false,
  };
  const traffic = new g.Vehicles(world, 1);
  let riders = 0;
  const cam = new g.THREE.PerspectiveCamera();
  cam.updateMatrixWorld(true);
  const frustum = new g.THREE.Frustum().setFromProjectionMatrix(cam.projectionMatrix);
  const c = { dt: DT, time: 1, hour: 12, px: 0, pz: 0, cam: cam.position, frustum, bodies: [], batch: { add: () => riders++ } };
  const drawnRows = () => traffic.meshes.flatMap((row, i) => (row[0].count ? [i] : []));
  const rows = { car: 0, taxi: 1, bus: 2, snowmobile: 3, plow: 4, snowcat: 5, police: 6, pickup: 14, van: 15 };
  const wrong = Object.entries(rows).filter(([kind, row]) => {
    traffic.pose({ x: 0, z: -10, yaw: 0 }, { kind });
    traffic.render(c);
    return drawnRows().join() !== String(row);
  });
  ok(!wrong.length, `every kind of traffic can be placed for a picture (${wrong.join(" ") || "all drawn"})`);
  riders = 0;
  traffic.pose({ x: 0, z: -10, yaw: 0 }, { kind: "snowmobile" });
  traffic.render(c);
  ok(riders > 0, "a placed snowmobile has its rider");

  const at = new g.THREE.Matrix4();
  const place = () => (traffic.meshes[4][0].getMatrixAt(0, at), new g.THREE.Vector3().setFromMatrixPosition(at));
  traffic.pose({ x: 0, z: -10, yaw: 0 }, { kind: "plow", speed: 6 });
  traffic.render(c);
  const from = place();
  for (let i = 0; i < 60; i++) traffic.render(c);
  const to = place();
  ok(
    Math.abs(from.z - to.z - 6) < 0.05 && Math.abs(to.y - from.y - 0.6) < 0.05,
    `a placed plough drives on along the ground (${(from.z - to.z).toFixed(2)} m in 1 s, ${(to.y - from.y).toFixed(2)} m up)`,
  );

  let said = "";
  try {
    traffic.pose({ x: 0, z: -10, yaw: 0 }, { kind: "tank" });
  } catch (e) {
    said = e.message;
  }
  ok(/tank/.test(said) && Object.keys(rows).every((k) => said.includes(k)), `an unknown kind throws with the list (${said})`);
  traffic.pose(null);
  traffic.render(c);
  ok(!drawnRows().length, "and the placed vehicle can be taken away");
}

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);

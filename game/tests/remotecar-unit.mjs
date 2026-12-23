import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { drawnWhole, RemoteCars, viewZoom } from "./src/drive/remoteCars.ts";
export { applyDamageLook, looksSound } from "./src/drive/crash.ts";
export { disposeModel, fitModelDetail, makeVehicleModel, setModelDetail, setModelSnow } from "./src/drive/models.ts";
export { F } from "./src/net/protocol.ts";
export { outOfSight, setShadowReach } from "./src/render/outOfSight.ts";
export { Box3, DoubleSide, Frustum, Group, Matrix4, PerspectiveCamera, Vector3 } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

for (const [tier, limit] of [
  ["low", 25],
  ["medium", 60],
  ["high", 90],
]) {
  ok(!g.drawnWhole(limit - 5, true, tier, 1), `${tier} graphics: a car close by keeps every part`);
  ok(g.drawnWhole(limit + 10, false, tier, 1), `${tier} graphics: a car ${limit + 10} m away is drawn in one go`);
  ok(!g.drawnWhole(limit + 10, true, tier, g.viewZoom(15, 1)), `${tier} graphics: not when seen through binoculars`);
  let flips = 0;
  let was = false;
  for (let i = 0; i < 100; i++) {
    const now = g.drawnWhole(limit + (i % 2 ? 1 : 4), was, tier, 1);
    if (now !== was) flips++;
    was = now;
  }
  ok(flips <= 1, `${tier} graphics: a car that keeps about the same distance does not flicker`);
}
ok(Math.abs(g.viewZoom(65, 1) - 1) < 1e-9 && g.viewZoom(65, 5) === 5, "the plain view has no zoom");

const shown = (m) => {
  const out = [];
  m.body.traverseVisible((o) => o.isMesh && out.push(o));
  return out;
};
const box = (m) => {
  const b = new g.Box3();
  m.root.updateMatrixWorld(true);
  for (const o of shown(m)) b.expandByObject(o);
  return b;
};
for (const kind of ["car", "van", "pickup", "taxi", "police", "snowcat", "snowmobile", "kicksled"]) {
  const m = g.makeVehicleModel(kind, "#aa3322");
  g.setModelSnow(m, 0, 0, false);
  const near = shown(m);
  const size = box(m);
  const painted = (list) => {
    const by = new Map();
    for (const o of list) {
      const { index, attributes } = o.geometry;
      by.set(o.material, (by.get(o.material) ?? 0) + (o.count ?? 1) * (index?.count ?? attributes.position.count));
    }
    return by;
  };
  g.setModelDetail(m, "joined");
  const joined = shown(m);
  const [before, after] = [painted(near), painted(joined)];
  ok(kind === "kicksled" || joined.length <= near.length - 3, `${kind}: ${joined.length} meshes when undamaged and shut`);
  ok(before.size === after.size && [...before].every(([mat, n]) => after.get(mat) === n), `${kind}: with every triangle in its own material`);
  const joinedSize = box(m);
  ok(size.min.distanceTo(joinedSize.min) < 1e-3 && size.max.distanceTo(joinedSize.max) < 1e-3, `${kind}: in the same place`);
  g.setModelDetail(m, "whole");
  const far = shown(m);
  const farSize = box(m);
  if (m.whole.length) ok(m.whole.at(-1).material.side === g.DoubleSide, `${kind}: glass is seen from both sides`);
  ok(kind === "kicksled" ? far.length === near.length : far.length <= near.length * 0.55, `${kind}: ${near.length} meshes near, ${far.length} far`);
  ok(size.min.distanceTo(farSize.min) < 0.05 && size.max.distanceTo(farSize.max) < 0.05, `${kind}: the same size`);
  g.setModelDetail(m, "parts");
  ok(shown(m).length === near.length && shown(m).every((o, i) => o === near[i]), `${kind}: every part is back when it comes near`);
}

{
  const cars = new g.RemoteCars(
    new g.Group(),
    () => {},
    () => false,
    () => {},
  );
  const draw = (dist, flags = 0) => {
    cars.draw(1, "car", 0xaa3322, 0, 0, 0, 0, flags, 0.1, dist);
    const { m } = cars.cars.get(1);
    return !!m.whole[0]?.visible && !m.parts[0].visible;
  };
  ok(!draw(10) && draw(140), "a friend's car is drawn whole when it has driven far away");
  ok(!draw(140, g.F.carFlip), "one lying on its roof keeps every part");
  cars.zoom = 9;
  cars.drop(1);
  ok(!draw(140), "and so does one looked at through binoculars");
  cars.zoom = 1;
  ok(draw(140) && !draw(10), "every part is back when it comes near");
  ok(!draw(140, g.F.carDmgA) && !draw(140), "a dented car keeps its parts from then on");
  draw(10);
  const model = () => cars.cars.get(1).m;
  ok(model().detail === "parts", "close by too");
  cars.drop(1);
  draw(10);
  ok(model().detail === "joined", "an undamaged one is drawn joined");
  model().doors.swing(0, 0.5);
  draw(10);
  ok(model().detail === "parts" && !model().doors.shut, "but in parts while a door is open");
  draw(10);
  draw(10);
  ok(model().detail === "joined" && model().doors.shut, "and joined again once it is shut");
  cars.leave(1);
  model().doors.swing(0, 0.5);
  cars.sweep(0.01, () => false);
  ok(model().detail === "parts" && !model().doors.shut, "also when its driver has just left it");
}

{
  const m = g.makeVehicleModel("car", "#aa2222");
  const drawn = (v) => {
    g.fitModelDetail(m, g.looksSound(m, v));
    const was = m.detail;
    g.applyDamageLook(m, { kind: "car", id: 1, ...v }, 0, 0.1);
    return was;
  };
  const stands = () => m.body.children.map((o) => [o.position.toArray(), o.rotation.toArray(), o.scale.toArray()].join()).join();
  ok(drawn({}) === "joined", "my own car is drawn joined while it is sound");
  ok(drawn({ dent: [0, 0, 0, 0], bumper: [0, 0] }) === "joined", "also one a friend has left without a dent");
  const built = stands();
  ok(drawn({ air: true }) === "parts", "but in parts in the air");
  drawn({});
  ok(drawn({}) === "joined" && stands() === built, "and joined again after it has landed, every piece where it was");
  for (const [what, v] of Object.entries({
    dented: { dent: [0.3, 0, 0, 0] },
    "with a loose bumper": { bumper: [1, 0] },
    "with a cracked windscreen": { cracked: true },
    "with its airbag out": { airbag: true },
    "tipped over": { flip: { roll: 1, pitch: 0, rest: false } },
  }))
    ok(drawn(v) === "parts", `in parts ${what}`);
  while (m.root.userData.crash && m.body.rotation.z) drawn({});
  ok(drawn({}) === "parts", "one that has been broken keeps its parts");
  const sound = g.makeVehicleModel("car", "#aa2222");
  sound.doors.swing(0, 0.5);
  g.fitModelDetail(sound, true);
  ok(sound.detail === "parts", "and one with a door open");
}

{
  const cam = new g.PerspectiveCamera(60, 1.6, 0.1, 3000);
  cam.updateMatrixWorld(true);
  const view = new g.Frustum().setFromProjectionMatrix(new g.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  const cars = new g.RemoteCars(
    new g.Group(),
    (m, x, z) => m.root.position.set(x, 0, z),
    () => false,
  );
  const seen = (z, yaw = 0, flags = 0) => {
    cars.draw(1, "car", 0xaa3322, 0, z, yaw, 0, flags, 0.1, Math.abs(z), view);
    return cars.cars.get(1).m.root.visible;
  };
  ok(seen(20), "until the light is known, a car behind the camera is drawn");
  g.setShadowReach(0);
  ok(!seen(20) && seen(-20) && seen(5), "without shadows a car behind the camera is not drawn, one in front or beside it is");
  cars.dark = 1;
  ok(seen(20, 0) && !seen(20, Math.PI) && !seen(40, 0), "unless its headlights reach into the picture");
  cars.dark = 0;
  const lowSun = (z) => new g.Vector3(0, 0.1, z).normalize();
  g.setShadowReach(140, lowSun(1));
  ok(seen(20) && !seen(100), "with the sun behind the camera its shadow may, when it is near");
  g.setShadowReach(140, lowSun(-1));
  ok(!seen(20), "with the sun in front it falls away from the picture");
  cars.sweep(0.01, () => false);
  cars.leave(1);
  ok(cars.cars.get(1).m.root.visible, "a car its driver has just left is drawn, wherever it stands");
  cars.drop(1);
  ok(!seen(20), "one that nobody has seen since it came");
  cars.leave(1);
  const { m } = cars.cars.get(1);
  ok(m.root.visible && !m.beam.visible && m.snowParts.every((p) => !p.visible), "stands there by day without headlights or snow when its driver gets out");
  g.setShadowReach(Number.POSITIVE_INFINITY);
}

for (const kind of ["car", "van", "snowmobile", "taxi"]) {
  const m = g.makeVehicleModel(kind, "#aa3322");
  const used = new Set();
  m.root.traverse((o) => o.material?.map && used.add(o.material.map));
  const plates = [...used].filter((t) => t === m.plate?.map);
  let gone = 0;
  for (const t of plates) t.addEventListener("dispose", () => gone++);
  g.disposeModel(m);
  ok(plates.length === 1 && gone === 1, `${kind}: its number plate picture goes with it`);
}

{
  const group = new g.Group();
  const cars = new g.RemoteCars(
    group,
    (m, x, z) => m.root.position.set(x, 0, z),
    () => false,
  );
  const shade = group.children.find((c) => c.name === "groundShade");
  const draw = (id) => cars.draw(id, "car", 0xb03020, id * 10, 0, 0, 0, 0, 1 / 60, 10);
  for (let i = 0; i < 3; i++) {
    cars.sweep();
    draw(1);
    draw(2);
  }
  ok(shade.count === 2 && shade.visible, "each friend's car has one dark patch under it");
  cars.sweep();
  draw(2);
  ok(shade.count === 1, "a car that is gone takes its patch along");
  cars.sweep();
  cars.sweep();
  ok(!shade.visible, "no patches are left when the last car is gone");

  let mine = false;
  const pass = (n) => {
    for (let i = 0; i < n; i++) cars.sweep(1 / 60, () => mine);
  };
  cars.sweep();
  draw(1);
  cars.leave(1);
  pass(30);
  ok(cars.count === 1 && shade.count === 1, "a car its driver has just left still stands there");
  mine = true;
  pass(1);
  ok(cars.count === 0, "until my own copy of it stands there");
  mine = false;
  draw(1);
  cars.leave(1);
  draw(1);
  cars.leave(1);
  pass(100);
  ok(cars.count === 0, "and it does not wait for ever");
}

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);

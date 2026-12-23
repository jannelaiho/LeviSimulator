import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { drawnWhole, RemoteCars, viewZoom } from "./src/drive/remoteCars.ts";
export { disposeModel, makeVehicleModel, setModelSnow, setModelWhole } from "./src/drive/models.ts";
export { F } from "./src/net/protocol.ts";
export { Box3, DoubleSide, Group } from "three";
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
  g.setModelWhole(m, true);
  const far = shown(m);
  const farSize = box(m);
  if (m.whole) ok(m.whole.at(-1).material.side === g.DoubleSide, `${kind}: glass is seen from both sides`);
  ok(kind === "kicksled" ? far.length === near.length : far.length <= near.length * 0.55, `${kind}: ${near.length} meshes near, ${far.length} far`);
  ok(size.min.distanceTo(farSize.min) < 0.05 && size.max.distanceTo(farSize.max) < 0.05, `${kind}: the same size`);
  g.setModelWhole(m, false);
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
    return !!m.whole?.[0]?.visible && !m.parts[0].visible;
  };
  ok(!draw(10) && draw(140), "a friend's car is drawn whole when it has driven far away");
  ok(!draw(140, g.F.carFlip), "one lying on its roof keeps every part");
  cars.zoom = 9;
  cars.drop(1);
  ok(!draw(140), "and so does one looked at through binoculars");
  cars.zoom = 1;
  ok(draw(140) && !draw(10), "every part is back when it comes near");
  ok(!draw(140, g.F.carDmgA) && !draw(140), "a dented car keeps its parts from then on");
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

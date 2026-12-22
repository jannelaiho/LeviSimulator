import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const g = await bundleWorld(`
export { drawnWhole } from "./src/drive/remoteCars.ts";
export { makeVehicleModel, setModelSnow, setModelWhole } from "./src/drive/models.ts";
export { Box3 } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

for (const high of [false, true]) {
  const name = high ? "full" : "low";
  const far = high ? 100 : 40;
  ok(!g.drawnWhole(10, true, high), `${name} graphics: a car close by keeps every part`);
  ok(g.drawnWhole(far, false, high), `${name} graphics: a car ${far} m away is drawn in one go`);
  let flips = 0;
  let was = false;
  for (let i = 0; i < 100; i++) {
    const now = g.drawnWhole((high ? 90 : 25) + (i % 2 ? 1 : 4), was, high);
    if (now !== was) flips++;
    was = now;
  }
  ok(flips <= 1, `${name} graphics: a car that keeps about the same distance does not flicker`);
}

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
  ok(kind === "kicksled" ? far.length === near.length : far.length <= near.length * 0.55, `${kind}: ${near.length} meshes near, ${far.length} far`);
  ok(size.min.distanceTo(farSize.min) < 0.05 && size.max.distanceTo(farSize.max) < 0.05, `${kind}: the same size`);
  g.setModelWhole(m, false);
  ok(shown(m).length === near.length && shown(m).every((o, i) => o === near[i]), `${kind}: every part is back when it comes near`);
}

console.log(bad ? `${bad} FAILED` : "ALL OK");
process.exit(bad ? 1 : 0);

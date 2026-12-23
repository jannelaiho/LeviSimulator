import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `
      export { ParkingGroup, setShown } from "./src/render/parking.ts";
      export { ViewGate } from "./src/render/viewGate.ts";
      export { WorldQueries } from "./src/world/queries.ts";
      export * as THREE from "three";
    `,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { ParkingGroup, setShown, ViewGate, WorldQueries, THREE } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const g = new ParkingGroup();
const a = new THREE.Mesh();
const b = new THREE.Mesh();
a.name = "a";
b.name = "b";
b.position.set(5, 0, 0);
g.add(a, b);
const scene = new THREE.Scene();
scene.add(g);
scene.updateMatrixWorld();
setShown(b, false);
ok(!b.visible && !g.children.includes(b) && b.parent === g, "a hidden child leaves children but keeps its parent");
const seen = [];
g.traverse((o) => seen.push(o.name));
ok(seen.includes("b"), "traverse still reaches a parked child");
ok(g.getObjectByName("b") === b, "getObjectByName still finds a parked child");
setShown(b, false);
ok(g.parked.length === 1, "hiding twice parks once");
g.position.set(0, 0, 10);
scene.updateMatrixWorld();
setShown(b, true);
ok(b.visible && g.children.includes(b) && g.parked.length === 0, "showing puts it back");
scene.updateMatrixWorld();
const wp = new THREE.Vector3().setFromMatrixPosition(b.matrixWorld);
ok(wp.x === 5 && wp.z === 10, `a shown child's world matrix catches up with a parent that moved meanwhile (${wp.x}, ${wp.z})`);
b.visible = false;
ok(g.children.includes(b), "a plain visible write does not park");
b.visible = true;
setShown(a, false);
g.remove(a);
ok(a.parent === null && !g.parked.includes(a) && !g.children.includes(a), "removing a parked child clears it everywhere");
const plain = new THREE.Group();
const c = new THREE.Mesh();
plain.add(c);
setShown(c, false);
ok(!c.visible && plain.children.includes(c), "setShown under a plain group only sets visible");

const make = () => {
  const q = new WorldQueries({ buildings: [], roads: [], pistes: [], areas: [] }, 2700);
  q.groundAt = (x, z) => Math.sin(x * 0.05) + z * 0.01;
  let seed = 7;
  const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
  for (let i = 0; i < 3000; i++) {
    const x = (rnd() - 0.5) * 300,
      z = (rnd() - 0.5) * 300,
      h = rnd() < 0.3 ? undefined : rnd() * 3;
    if (rnd() < 0.5) q.addCircle(x, z, 0.1 + rnd() * (rnd() < 0.1 ? 4 : 0.8), h);
    else q.addBox(x, z, 0.1 + rnd() * 2, 0.1 + rnd() * 3, rnd() * 6.28, h, i % 4);
  }
  return q;
};
const fine = make(),
  big = make();
// the private grids, swapped only here: the big cells answer every lookup the small ones would
big.obstacleFine = big.obstacleGrid;
let same = 0,
  hit = 0,
  seed = 11;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
const N = 40000;
for (let i = 0; i < N; i++) {
  const radius = [0.3, 0.4, 0.5, 0.6][i % 4];
  const x = (rnd() - 0.5) * 320,
    z = (rnd() - 0.5) * 320,
    feet = rnd() < 0.5 ? undefined : rnd() * 3;
  const p = new THREE.Vector3(x, 0, z),
    r = new THREE.Vector3(x, 0, z);
  if (fine.collide(p, radius, feet)) hit++;
  big.collide(r, radius, feet);
  if (p.x === r.x && p.z === r.z) same++;
}
ok(hit > N / 10 && same === N, `small-cell collision matches the big cells (${same}/${N} same, ${hit} pushed)`);

{
  const gate = new ViewGate();
  const cam = new THREE.PerspectiveCamera();
  const look = () => {
    cam.updateMatrixWorld(true);
    return gate.stale(cam, 1000);
  };
  ok(look(), "view gate: first call is stale");
  ok(!look(), "view gate: unchanged camera is not stale");
  cam.position.x = 0.5;
  ok(!look(), "view gate: half a metre is not stale");
  cam.position.x = 3;
  ok(look(), "view gate: a few metres is stale");
  cam.rotation.y = 0.05;
  ok(look(), "view gate: a turn is stale");
  ok(!look(), "view gate: settled again");
  ok(gate.stale(cam, 1100) && !gate.stale(cam, 1103) && gate.stale(cam, 1103, 1), "view gate: far and key changes");
}

{
  const group = new ParkingGroup();
  const things = Array.from({ length: 12 }, () => new THREE.Object3D());
  group.add(...things);
  let lost = 0;
  for (let i = 0; i < 5000; i++) {
    const o = things[Math.floor(rnd() * things.length)];
    if (o.parent !== group) group.add(o);
    else if (rnd() < 0.05) group.remove(o);
    else group.show(o, rnd() < 0.5);
    for (const t of things) {
      const drawn = group.children.filter((c) => c === t).length,
        parked = group.parked.filter((c) => c === t).length;
      if (drawn + parked !== (t.parent === group ? 1 : 0)) lost++;
    }
  }
  ok(!lost && group.children.length + group.parked.length > 0, "shown, hidden and removed in any order, each thing is in one list only");
}

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}

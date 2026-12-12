// Node unit checks for render/parking.ts (hidden chunks kept out of three's per-frame walks) and for the small obstacle
// cells giving a walking body the same collision as the big ones.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `
      export { ParkingGroup, setShown } from "./src/render/parking.ts";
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
const { ParkingGroup, setShown, WorldQueries, THREE } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

// parking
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

// collision: a body (radius up to 0.6) gets the same push from the small cells as from the big ones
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

if (failed) {
  console.log(`${failed} failed`);
  process.exit(1);
}

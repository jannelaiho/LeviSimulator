import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `
export * as THREE from "three";
export { roundedBox, slab } from "./src/interiors/slab.ts";
export { lyingBag } from "./src/airport/suitcase.ts";
export { DEPARTMENTS, stockShelf } from "./src/interiors/goods.ts";
export { GeoBag } from "./src/interiors/geo.ts";
export { makeLayout, Rand } from "./src/interiors/layout.ts";
`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const { THREE, roundedBox, slab, lyingBag, DEPARTMENTS, stockShelf, GeoBag, makeLayout, Rand } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);
let bad = 0;
const ok = (cond, msg) => {
  if (!cond) bad++;
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
};

/** The volume the triangles enclose, and how many of them are lit from the wrong side. */
function measure(g) {
  const pos = g.getAttribute("position");
  const nor = g.getAttribute("normal");
  const index = g.getIndex().array;
  const [a, b, c, n] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  let volume = 0;
  let wrong = 0;
  for (let i = 0; i < index.length; i += 3) {
    a.fromBufferAttribute(pos, index[i]);
    b.fromBufferAttribute(pos, index[i + 1]);
    c.fromBufferAttribute(pos, index[i + 2]);
    n.fromBufferAttribute(nor, index[i]);
    volume += a.dot(b.clone().cross(c)) / 6;
    if (b.clone().sub(a).cross(c.clone().sub(a)).dot(n) <= 0) wrong++;
  }
  return { volume, wrong };
}

const board = slab(roundedBox(0.27, 1.52, 0.135, 0.17, 4), 0.02);
const { volume, wrong } = measure(board);
const full = 0.27 * 1.52 * 0.02;
ok(wrong === 0, "every side of a board is lit from outside");
ok(volume > full * 0.9 && volume < full, `a board is a whole piece with rounded ends (${volume.toFixed(5)} of ${full.toFixed(5)})`);
board.computeBoundingBox();
const { min, max } = board.boundingBox;
ok(Math.abs(min.y) < 1e-6 && Math.abs(max.y - 1.52) < 1e-6 && Math.abs(max.x - 0.135) < 1e-6, "it is as long and wide as asked");

const bag = lyingBag();
ok(measure(bag).wrong === 0, "every side of a bag is lit from outside");
bag.computeBoundingBox();
ok(bag.boundingBox.min.y > -0.05 && bag.boundingBox.max.y < 1.05, "a bag on the belt fits the height it is stretched to");

const labels = makeLayout({ id: "v39", kind: "shop", name: "shop", area: 300 })
  .props.filter((p) => p.t === "shelf")
  .map((p) => p.s);
ok(labels.length > 0 && labels.every((s) => DEPARTMENTS[s]), `every shelf in the shop has goods of its own (${labels.join(", ")})`);
for (const [name, products] of Object.entries(DEPARTMENTS))
  ok(
    products.every(([, , , , h]) => h <= 0.38),
    `${name} fits under the shelf above`,
  );

const reach = { z0: Infinity, z1: -Infinity };
const see = (z, half) => {
  reach.z0 = Math.min(reach.z0, z - half);
  reach.z1 = Math.max(reach.z1, z + half);
};
const drawn = {
  as: (_, draw) => draw(),
  showing: (_, draw) => draw(),
  box: (_x, _y, z, _w, _h, d) => see(z, d / 2),
  cyl: (_x, _y, z, r) => see(z, r),
  rod: (from, _to, r) => see(from[2], r),
};
for (let seed = 1; seed <= 40; seed++) for (const name of Object.keys(DEPARTMENTS)) stockShelf(drawn, new Rand(seed), name, 0.54, 0.563, 1, 0.18, -2, 2);
ok(reach.z0 >= -2.001 && reach.z1 <= 2.001, `goods stay on their shelf (${reach.z0.toFixed(3)} to ${reach.z1.toFixed(3)})`);

const material = new THREE.MeshBasicMaterial();
const mats = { solid: material, glow: material, glass: material, additive: material, shade: material };
const solidOf = (bag) => bag.build(mats).children[0];
const trianglesOf = (mesh) => mesh.geometry.getIndex().count / 3;

const turned = new GeoBag();
turned.push(0, 0, 0, Math.PI / 2);
turned.showing(
  (nx) => nx > 0.6,
  () => turned.box(0, 0, 0, 1, 2, 3, "#fff", "solid", 0, 0, 0.1),
);
turned.pop();
const face = solidOf(turned);
face.geometry.computeBoundingBox();
ok(trianglesOf(face) === 2 && face.geometry.getAttribute("position").count === 4, "only the side that shows is kept, with its own corners");
ok(face.geometry.boundingBox.max.z < -0.3, "and it is the side that faces that way in the prop's own directions");

const wholeBag = () => Object.assign(new GeoBag(), { showing: (_, draw) => draw() });
const stocked = (bag, name, out, open) => {
  stockShelf(bag, new Rand(7), name, out * 0.54, out * 0.563, out, 0, -1, 1, open);
  const mesh = solidOf(bag);
  mesh.updateMatrixWorld();
  return mesh;
};
const caster = new THREE.Raycaster();
const eye = new THREE.Vector3();
const goal = new THREE.Vector3();
const aim = new THREE.Vector3();
/** The share of looks at goods that face `out`, from the aisle at x above 0, that end clearly deeper in than on the whole goods. */
function holes(whole, cut, out, r) {
  let looks = 0;
  let missed = 0;
  for (let i = 0; i < 700; i++) {
    eye.set(0.9 + r.next() * 0.8, r.next() * 1.6 - 0.3, r.next() * 3 - 1.5);
    goal.set(out * 0.45, 0.02 + r.next() * 0.2, r.next() * 1.9 - 0.95);
    caster.set(eye, aim.copy(goal).sub(eye).normalize());
    const [want] = caster.intersectObject(whole);
    // what stands on a shelf board is not seen from under it
    if (!want || (eye.y < 0 && want.point.y < 0.03)) continue;
    looks++;
    const [got] = caster.intersectObject(cut);
    if (!got || want.point.x - got.point.x > 0.05) missed++;
  }
  return missed / looks;
}
for (const name of Object.keys(DEPARTMENTS)) {
  const whole = stocked(wholeBag(), name, 1, false);
  const cut = stocked(new GeoBag(), name, 1, false);
  const share = trianglesOf(cut) / trianglesOf(whole);
  ok(share < 0.5, `${name} draws under half of its triangles (${trianglesOf(cut)} of ${trianglesOf(whole)})`);
  const front = holes(whole, cut, 1, new Rand(3));
  ok(front < 0.01, `${name} has no holes from the aisle (${(front * 100).toFixed(1)}% of looks)`);
  const top = holes(stocked(wholeBag(), name, -1, true), stocked(new GeoBag(), name, -1, true), -1, new Rand(5));
  ok(top < 0.01, `${name} on the top board has none from the next aisle either (${(top * 100).toFixed(1)}%)`);
}
process.exit(bad ? 1 : 0);

import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `
export * as THREE from "three";
export { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
export { GeoBag } from "./src/interiors/geo.ts";
export { Pile } from "./src/interiors/pile.ts";
export { surfaceAttributes } from "./src/interiors/surfaces.ts";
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
const { THREE, mergeGeometries, GeoBag, Pile, surfaceAttributes } = await import(
  "data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64")
);
let bad = 0;
const ok = (cond, msg) => {
  if (!cond) bad++;
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
};

const SHAPES = [new THREE.BoxGeometry(1, 1, 1), new THREE.CylinderGeometry(0.4, 1, 1, 9, 1), new THREE.SphereGeometry(1, 8, 5)];
const PAINTS = ["#8a5a30", "#f2f2f2", "#2fb3e8"];

function pieces(count) {
  return Array.from({ length: count }, (_, i) => ({
    base: SHAPES[i % SHAPES.length],
    place: new THREE.Matrix4().compose(
      new THREE.Vector3(i * 0.7, Math.sin(i), -i * 0.3),
      new THREE.Quaternion().setFromEuler(new THREE.Euler(i * 0.4, i * 1.1, i * 0.2)),
      new THREE.Vector3(1 + (i % 5) * 0.4, 0.3, 2),
    ),
    color: new THREE.Color(PAINTS[i % PAINTS.length]),
  }));
}

const finishOf = ({ base, color }) => surfaceAttributes(base, [1, 0.3, 2], [0, 0, 0], color, { sheen: 0.4 });

function piled(list, finished) {
  const pile = new Pile(finished);
  for (const p of list) pile.add(p.base, p.place, p.color, finished ? finishOf(p) : undefined);
  return pile.geometry();
}

function mergedByThree(list, finished) {
  return mergeGeometries(
    list.map((p) => {
      const g = p.base.clone().deleteAttribute("uv").applyMatrix4(p.place);
      const { count } = g.getAttribute("position");
      g.setAttribute("color", new THREE.BufferAttribute(new Float32Array(Array.from({ length: count }, () => p.color.toArray()).flat()), 3));
      if (finished) {
        const { grain, surf } = finishOf(p);
        g.setAttribute("aGrain", grain).setAttribute("aSurf", surf);
      }
      return g;
    }),
  );
}

const same = (a, b) =>
  a.itemSize === b.itemSize &&
  a.normalized === b.normalized &&
  a.array.constructor === b.array.constructor &&
  a.array.length === b.array.length &&
  a.array.every((v, i) => v === b.array[i]);

function compare(name, count, finished) {
  const list = pieces(count);
  const mine = piled(list, finished);
  const theirs = mergedByThree(list, finished);
  const names = Object.keys(theirs.attributes).sort();
  ok(Object.keys(mine.attributes).sort().join() === names.join(), `${name}: has ${names.join(", ")}`);
  for (const k of names) ok(same(mine.attributes[k], theirs.attributes[k]), `${name}: ${k} is what three's own merge gives`);
  ok(same(mine.index, theirs.index), `${name}: so are the triangles`);
  return mine;
}

compare("plain pieces", 12, false);
compare("pieces with a surface", 40, true);
const large = compare("more corners than a short number counts", 2500, false);
ok(large.index.array instanceof Uint32Array, "a large pile counts its corners in long numbers");
ok(new Pile().geometry() === null, "an empty pile is no mesh");

const bag = new GeoBag();
const corners = () => {
  bag.box(0, 0, 0, 1, 1, 1, "#ffffff", "glow");
  return bag.build({ glow: new THREE.MeshBasicMaterial() }).children[0].geometry.getAttribute("position").count;
};
ok(corners() === 24 && corners() === 24, "a bag built twice does not bring the first pieces again");
process.exit(bad ? 1 : 0);

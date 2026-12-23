import { readFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await build({
  stdin: {
    contents: `
export * as THREE from "three";
export { GeoBag } from "./src/interiors/geo.ts";
export { makeLayout } from "./src/interiors/layout.ts";
export { DINING_KEEPSAKES } from "./src/interiors/keepsakesDining.ts";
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
const { THREE, GeoBag, makeLayout, DINING_KEEPSAKES } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (cond, msg) => {
  if (!cond) bad++;
  console.log(`${cond ? "PASS" : "FAIL"} ${msg}`);
};
const LIMIT = 4000;
const material = new THREE.MeshBasicMaterial();

const { venues, buildings } = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
const hungIn = (venue, t) => {
  const { id, kind, name } = venues.find((v) => v.id === venue);
  const outline = buildings.find((q) => q.venueId === id)?.points ?? [];
  const area = Math.abs(THREE.ShapeUtils.area(outline.map(([x, y]) => new THREE.Vector2(x, y))));
  return makeLayout({ id, kind, name, area }).props.filter((p) => p.t === t);
};
/** How many pieces of these colours hang at different places. */
const count = (pieces, colours) => new Set(pieces.filter((q) => !colours || colours.includes(q.color)).map((q) => q.x.toFixed(3))).size;

for (const { venue, t, each, colours } of [
  { venue: "v1", t: "breadPole", each: 63, colours: ["#7a4a26", "#8c5a30", "#6a3f22"] },
  { venue: "v5", t: "ties", each: 82 },
]) {
  const props = hungIn(venue, t);
  ok(props.length === 3, `three ${t} hang in ${venue} (${props.length})`);
  const [p] = props;
  const w = p.w;
  const b = new GeoBag();
  const pieces = [];
  const geo = b.geo.bind(b);
  b.geo = (g, x, y, z, color, ...rest) => {
    pieces.push({ x, color });
    geo(g, x, y, z, color, ...rest);
  };
  for (const q of props) DINING_KEEPSAKES[t]({ b }, q);
  ok(count(pieces, colours) === each, `${t}: ${each} pieces in a row (${count(pieces, colours)})`);
  const breads = pieces.filter((q) => colours?.includes(q.color)).length;
  if (t === "breadPole") ok(breads === 3 * each, `no pole misses a loaf (${breads})`);
  if (t === "ties") ok(pieces.length === 3 * each * 2.5, `every other tie has stripes (${pieces.length} parts)`);
  const { geometry } = b.build({ solid: material }).children[0];
  const index = geometry.getIndex().array;
  const pos = geometry.getAttribute("position");
  const nor = geometry.getAttribute("normal");
  ok(index.length / 3 < LIMIT, `all ${t} of ${venue} stay under ${LIMIT} triangles (${index.length / 3})`);

  const [a, c, d, n] = [0, 1, 2, 3].map(() => new THREE.Vector3());
  let turned = 0;
  const seen = [0, 0];
  for (let i = 0; i < index.length; i += 3) {
    const [i0, i1, i2] = index.slice(i, i + 3);
    a.fromBufferAttribute(pos, i0);
    c.fromBufferAttribute(pos, i1).sub(a);
    d.fromBufferAttribute(pos, i2).sub(a);
    c.cross(d);
    n.set(0, 0, 0);
    for (const k of [i0, i1, i2]) n.add(d.fromBufferAttribute(nor, k));
    if (c.dot(n) <= 0) turned++;
    if (Math.abs(c.x) > 0.9 * c.length()) seen[c.x > 0 ? 1 : 0] += c.length() / 2;
  }
  ok(turned === 0, `every side of ${t} faces outwards (${turned} do not)`);

  if (t === "ties") {
    const least = 0.25 * 3 * each * 0.02 * 0.4;
    ok(Math.min(...seen) > least, `a row of ties shows from both its ends (${seen.map((q) => q.toFixed(2)).join(" and ")} m2 of edge)`);
  }

  geometry.computeBoundingBox();
  const { min, max } = geometry.boundingBox;
  const [left, right] = [min.x - p.x + w / 2, p.x + w / 2 - max.x];
  ok(Math.min(left, right) >= -0.05 && Math.max(left, right) < 0.5, `${t} fills its ${w} m (${min.x.toFixed(2)} to ${max.x.toFixed(2)})`);
}
process.exit(bad ? 1 : 0);

import { readFileSync } from "node:fs";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { Builder, buildRoof } from "./src/world/roofs.ts"; export { Color } from "three";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const EAVE = 5;
const colour = new M.Color("#fff");
const style = { shape: "gabled", pitch: 30, roof: colour, trim: colour, wall: colour, overhang: 0.6, maxRise: 6, bare: 0 };

const gableFeet = (points) => {
  const walls = new M.Builder();
  const info = M.buildRoof(new M.Builder(), walls, points, EAVE, style);
  const edges = new Set();
  const at = (v) => [walls.pos[v * 3], walls.pos[v * 3 + 1], walls.pos[v * 3 + 2]];
  for (let v = 0; v < walls.pos.length / 3; v += 3) {
    const foot = [at(v), at(v + 1), at(v + 2)].filter((p) => p[1] === EAVE);
    if (foot.length === 2) edges.add(`${foot[0][0]},${foot[0][2]},${foot[1][0]},${foot[1][2]}`);
  }
  return { info, edges };
};

const crooked = [
  [0, 0],
  [12.03, 0.11],
  [11.94, 8.07],
  [-0.08, 7.93],
];
const one = gableFeet(crooked);
ok(
  one.info.gables.length === 2 && one.edges.has("12.03,0.11,11.94,8.07") && one.edges.has("0,0,-0.08,7.93"),
  "a crooked house's gables stand on the wall's own corners",
);
for (const g of one.info.gables) {
  const away = (g.x - 6) * g.nx + (g.z - 4) * g.nz;
  ok(away > 0 && Math.abs(g.ux * g.nx + g.uz * g.nz) < 1e-9, "a gable faces out of the house");
}

const pointed = [
  [0, 0.5],
  [0.8, 0],
  [9, 0],
  [9.8, 0.5],
  [9, 1],
  [0.8, 1],
];
ok(
  gableFeet(pointed).info.gables.every((g) => Number.isFinite(g.ux + g.uz + g.nx + g.nz)),
  "a gable narrower than its reach keeps two ends",
);

const features = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url), "utf8"));
let under = 0;
let sealed = 0;
for (const { points } of features.buildings) {
  if (points.length < 3) continue;
  const { info, edges } = gableFeet(points);
  points.forEach(([ax, az], i) => {
    const [bx, bz] = points[(i + 1) % points.length];
    const len = Math.hypot(bx - ax, bz - az);
    const x = (ax + bx) / 2;
    const z = (az + bz) / 2;
    const holdsGable = info.gables.some(
      (g) =>
        len > 2 &&
        Math.abs((x - g.x) * g.nx + (z - g.z) * g.nz) < 0.3 &&
        Math.abs((x - g.x) * g.ux + (z - g.z) * g.uz) < g.half &&
        Math.abs((bx - ax) * g.ux + (bz - az) * g.uz) > 0.95 * len,
    );
    if (!holdsGable) return;
    under++;
    if (edges.has(`${ax},${az},${bx},${bz}`) || edges.has(`${bx},${bz},${ax},${az}`)) sealed++;
  });
}
console.log(`${sealed} of ${under} walls under a gable share both corners with it`);
ok(sealed / under > 0.85, "the gables of the village are sealed to their walls");

process.exit(bad ? 1 : 0);

import { build } from "esbuild";

globalThis.location = { search: "" };
const out = await build({
  stdin: {
    contents: `
export { ROOF_SNOW_M, sagBuilding } from "./src/art/manga/buildings.ts";
export { mangaTree, mangaSpruce } from "./src/art/manga/trees.ts";
export { Builder } from "./src/world/roofs.ts";
export { surfaceAt } from "./src/sim/climbShape.ts";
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
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const GROUND = 100;
const WHITE = { r: 1, g: 1, b: 1 };
const area = (p) => {
  let sum = 0;
  for (let i = 0; i < p.length; i += 9) {
    const u = [p[i + 3] - p[i], p[i + 4] - p[i + 1], p[i + 5] - p[i + 2]],
      v = [p[i + 6] - p[i], p[i + 7] - p[i + 1], p[i + 8] - p[i + 2]];
    sum += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2;
  }
  return sum;
};
/** How high the wall z = -5 stands at (x, y) after the bend, read from the triangle that covered that spot before it. */
const wallAt = (before, after, x, y) => {
  for (let i = 0; i < before.length; i += 9) {
    const [ax, ay, bx, by, cx, cy] = [0, 1, 3, 4, 6, 7].map((k) => before[i + k]);
    const d = (by - cy) * (ax - cx) + (cx - bx) * (ay - cy);
    const a = ((by - cy) * (x - cx) + (cx - bx) * (y - cy)) / d,
      b = ((cy - ay) * (x - cx) + (ax - cx) * (y - cy)) / d;
    if (Math.min(a, b, 1 - a - b) < -1e-6) continue;
    return a * after[i + 1] + b * after[i + 4] + (1 - a - b) * after[i + 7];
  }
  return Number.NaN;
};

for (const [long, wall] of [
  [5.5, 2.6],
  [8, 3],
  [10, 6],
  [30, 12],
]) {
  const name = `${long * 2} m long, ${wall} m high`;
  const pts = [
    [-long, -5],
    [-long, 5],
    [long, 5],
    [long, -5],
  ];
  const rise = 3;
  const top = GROUND + wall;
  const bend = M.sagBuilding(pts, GROUND, top);
  const b = new M.Builder();
  b.quad([-long, GROUND - 1, -5], [long, GROUND - 1, -5], [long, top, -5], [-long, top, -5], WHITE);
  const flat = area(b.pos);
  bend.split(b, 0, top + rise + M.ROOF_SNOW_M);
  ok(Math.abs(area(b.pos) - flat) < 1e-6 && b.pos.length === b.col.length && b.uv.length / 2 === b.gnd.length, `${name}: cutting the wall loses nothing`);
  const before = b.pos.slice();
  for (let i = 0; i < b.pos.length; i += 3) bend.move(b.pos, i);

  const at = (x, y, z) => {
    const p = [x, y, z];
    bend.move(p, 0);
    return p;
  };
  let gap = 0,
    door = 0,
    aside = 0;
  for (let x = -long + 0.05; x < long; x += 0.37)
    for (let y = GROUND + 0.1; y < top - 0.05; y += 0.23) {
      const p = at(x, y, -5);
      gap = Math.max(gap, Math.abs(p[1] - wallAt(before, b.pos, x, y)));
      aside = Math.max(aside, Math.abs(p[0] - x), Math.abs(p[2] + 5));
      if (y < GROUND + Math.min(2.2, wall * 0.85)) door = Math.max(door, Math.abs(p[1] - y));
    }
  ok(door === 0 && aside === 0, `${name}: doors, shop windows and the plane of the wall stay where they are`);
  ok(gap < 0.06, `${name}: a window frame stays on its window (${gap.toFixed(3)} m)`);

  const pitch = rise / 5;
  const climb = { id: 1, x: 0, z: 0, c: 1, s: 0, hw: 0, hd: 0, circle: false, base: GROUND, h: wall, ck: 6, poly: pts.flat(), pitch, rise };
  let air = 0,
    deep = 0;
  for (let x = -long + 0.1; x < long; x += 0.4)
    for (let z = -4.9; z <= 0; z += 0.35) {
      const roof = top + (z + 5) * pitch;
      const snow = at(x, roof + M.ROOF_SNOW_M, z)[1];
      if (long - Math.abs(x) < z + 5) continue;
      const over = snow - M.surfaceAt(climb, x, z);
      air = Math.max(air, -over);
      deep = Math.max(deep, over);
    }
  ok(air <= 0.02, `${name}: whoever climbs the roof stands in its snow, not above it (${air.toFixed(2)} m)`);
  ok(deep < 1.1, `${name}: nor buried in it (${deep.toFixed(2)} m)`);
  ok(at(0, top + rise, 0)[1] < at(-long, top + rise, 0)[1] - 0.6, `${name}: the ridge hangs between its gables`);
}

const tris = (g) => g.getAttribute("position").count / 3;
const TODAY = [
  [267, 44],
  [210, 66],
  [230, 36],
  [282, 11],
];
TODAY.forEach(([near, far], type) => {
  ok(tris(M.mangaTree(type)) <= near && tris(M.mangaTree(type, true)) <= far, `tree ${type} costs no more than today's`);
  const pos = M.mangaTree(type).getAttribute("position").array;
  ok(
    pos.every((v) => Number.isFinite(v)),
    `tree ${type} has no broken corners`,
  );
});
ok(tris(M.mangaSpruce(5)) <= 662, "a village spruce costs no more than today's");

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}

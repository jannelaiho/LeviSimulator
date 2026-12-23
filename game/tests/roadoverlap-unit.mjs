import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { RoadSurface } from "./src/world/roads.ts"; export { Heightfield } from "./src/world/terrain.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
  define: { "import.meta.env.DEV": "false", "import.meta.env": "{}" },
  plugins: [
    {
      name: "no-canvas",
      setup(b) {
        b.onLoad({ filter: /world\/streets\.ts$/ }, () => ({
          contents: `export const STREET_GLSL = { common: "", frag: "", emis: "" }, streetUniforms = {}, buildStreetWear = () => null, updateStreets = () => {};`,
        }));
      },
    },
  ],
});
globalThis.window = globalThis;
globalThis.addEventListener = () => {};
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.screen = { width: 1920, height: 1080 };
Object.defineProperty(globalThis, "localStorage", { value: { getItem: () => null, setItem() {} }, configurable: true });
globalThis.matchMedia = () => ({ matches: false, addEventListener() {} });
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fails = 0;
const ok = (c, msg) => {
  if (!c) {
    fails++;
    console.log("FAIL", msg);
  }
};

const N = 65,
  HALF = 160;
const flat = new M.Heightfield({ heightGrid: N, size: HALF * 2, heightMin: 0, heightMax: 0 }, new ArrayBuffer(N * N * 2));
const noQueries = { nearestRoad: () => null, nearBuilding: () => false };
const surface = (roads) => new M.RoadSurface(flat, { roads, buildings: [], pistes: [], lifts: [] }, noQueries, [], [], {}, null, null);

function layersAt(rs, x, z) {
  const hits = [];
  for (const mesh of rs.group.children) {
    if (mesh.name !== "roads") continue;
    const p = mesh.geometry.getAttribute("position").array,
      lift = mesh.geometry.getAttribute("aD").array,
      r = mesh.geometry.getAttribute("aR").array,
      I = mesh.geometry.getIndex().array;
    for (let i = 0; i < I.length; i += 3) {
      const [a, b, c] = [I[i], I[i + 1], I[i + 2]];
      const [ax, az, bx, bz, cx, cz] = [p[a * 3], p[a * 3 + 2], p[b * 3], p[b * 3 + 2], p[c * 3], p[c * 3 + 2]];
      const det = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz);
      if (Math.abs(det) < 1e-9) continue;
      const w0 = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / det,
        w1 = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / det,
        w2 = 1 - w0 - w1;
      if (w0 < -1e-6 || w1 < -1e-6 || w2 < -1e-6) continue;
      const mix = (arr, n, o) => w0 * arr[a * n + o] + w1 * arr[b * n + o] + w2 * arr[c * n + o];
      const kind = Math.floor(r[a * 4 + 2] + 0.05);
      hits.push({ lift: mix(lift, 3, 2), u: Math.abs(mix(r, 4, 0)), open: (mix(r, 4, 2) - kind) * 2, kind });
    }
  }
  return hits.sort((s, t) => t.lift - s.lift);
}

const depth = (road, x, z) => {
  let d = Infinity;
  for (let i = 1; i < road.points.length; i++) {
    const [ax, az] = road.points[i - 1],
      [bx, bz] = road.points[i];
    const l2 = (bx - ax) ** 2 + (bz - az) ** 2;
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / l2));
    d = Math.min(d, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
  }
  return road.width / 2 + 0.25 - d;
};

const main = (id, points) => ({ id, kind: "main", width: 9, points });
const cases = {
  fork: [
    main("a", [
      [-5.6, 47.2],
      [-3.5, 33.6],
      [-0.7, 20.3],
      [3.2, -0.2],
    ]),
    main("b", [
      [3.2, -0.2],
      [-13.2, 28.8],
      [-20.3, 35.4],
    ]),
    main("c", [
      [7.6, -40],
      [3.2, -0.2],
    ]),
  ],
  crossing: [
    main("a", [
      [-60, 0],
      [60, 0],
    ]),
    {
      id: "b",
      kind: "street",
      width: 6,
      points: [
        [0, -60],
        [0, 60],
      ],
    },
  ],
  tee: [
    main("a", [
      [0, 0],
      [0, 60],
    ]),
    main("b", [
      [-60, 0],
      [60, 0],
    ]),
  ],
  stub: [
    main("a", [
      [0, 0],
      [1.2, 0],
      [9, 5.4],
      [30, 25],
    ]),
    {
      id: "b",
      kind: "street",
      width: 9,
      points: [
        [-4, -60],
        [-4, 60],
      ],
    },
  ],
  ring: [
    main(
      "a",
      [...Array(17)].map((_, i) => [15 * Math.cos((i % 16) * (Math.PI / 8)), 15 * Math.sin((i % 16) * (Math.PI / 8))]),
    ),
    {
      id: "b",
      kind: "street",
      width: 6,
      points: [
        [60, 1],
        [15, 1],
      ],
    },
  ],
};

for (const [name, roads] of Object.entries(cases)) {
  const rs = surface(roads);
  let holes = 0,
    stacked = 0,
    offDeck = 0,
    paleInside = 0,
    n = 0;
  for (let x = -30; x <= 30; x += 0.83)
    for (let z = -30; z <= 30; z += 0.83) {
      const depths = roads.map((r) => depth(r, x, z)).sort((a, b) => b - a);
      if (depths[0] < 0.3) continue;
      n++;
      const hits = layersAt(rs, x, z);
      if (!hits.length) {
        holes++;
        continue;
      }
      if (Math.abs(hits[0].lift - rs.deck.at(x, z)) > 0.035) offDeck++;
      const atEnd = roads.some((r) => [r.points[0], r.points.at(-1)].some(([ex, ez]) => Math.hypot(x - ex, z - ez) < 3.5));
      if (!atEnd && depths[1] > 1.6 && hits.length > 1 && hits[0].lift - hits[1].lift < 0.012) stacked++;
      if (depths[1] > 1.6 && hits[0].u > 0.9 && hits[0].open < 0.6) paleInside++;
    }
  ok(n > 500, `${name}: enough points sampled`);
  ok(holes === 0, `${name}: the carriageway has no holes (${holes} of ${n})`);
  ok(offDeck === 0, `${name}: walking height matches the drawn road (${offDeck} of ${n} off)`);
  ok(stacked === 0, `${name}: two roads never lie at the same height (${stacked} of ${n})`);
  ok(paleInside === 0, `${name}: no plough spill is drawn inside another road (${paleInside} of ${n})`);
}

const single = surface([cases.crossing[0]]);
ok(layersAt(single, 10, 4.7)[0].open === 0, "a road on its own keeps its ploughed edge");

if (fails) {
  console.log(`roadoverlap-unit: ${fails} failed`);
  process.exit(1);
}
console.log("roadoverlap-unit: ok");

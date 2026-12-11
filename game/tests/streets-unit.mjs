// Node unit checks for the worn streets: the wear map's placement, road traffic, the braking zone before a junction
// and the street weather (src/world/streetWear.ts); then, on the real world data, what the wear map is built from
// and the ground height at fixed road points, which the layer must never change (streets.ts, roads.ts, roadDeck.ts).
import {
  BRAKE_LEN,
  TRAFFIC_DEFAULT,
  VILLAGE_X,
  VILLAGE_Z,
  WEAR_RES,
  WEAR_RES_LOW,
  WEAR_SIZE,
  WEAR_X0,
  WEAR_Z0,
  brakingLine,
  hash01,
  inWearBox,
  roadTraffic,
  streetWeather,
  wearPixel,
} from "../src/world/streetWear.ts";
import { build } from "esbuild";
import { readFileSync } from "node:fs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

const [c0x, c0z] = wearPixel(WEAR_X0, WEAR_Z0, WEAR_RES);
const [c1x, c1z] = wearPixel(WEAR_X0 + WEAR_SIZE, WEAR_Z0 + WEAR_SIZE, WEAR_RES);
ok(near(c0x, 0) && near(c0z, 0) && near(c1x, WEAR_RES) && near(c1z, WEAR_RES), "the map's corners land on its pixel corners");
const [vx, vz] = wearPixel(VILLAGE_X, VILLAGE_Z, WEAR_RES_LOW);
ok(vx > WEAR_RES_LOW * 0.25 && vx < WEAR_RES_LOW * 0.75 && vz > WEAR_RES_LOW * 0.25 && vz < WEAR_RES_LOW * 0.75, "the village is well inside the map");
ok(inWearBox(VILLAGE_X, VILLAGE_Z) && !inWearBox(554, 626) && inWearBox(WEAR_X0 - 5, WEAR_Z0, 10), "box test: village in, summit out, margin");
ok(WEAR_SIZE / WEAR_RES_LOW <= 3.2, `low graphics map still resolves a junction (${(WEAR_SIZE / WEAR_RES_LOW).toFixed(2)} m per texel)`);

ok(
  roadTraffic("main", 0, 2, "a") > roadTraffic("street", 0, 2, "a") && roadTraffic("street", 0, 2, "a") > roadTraffic("service", 0, 2, "a"),
  "main > street > service",
);
ok(roadTraffic("main", 100, 2, "a") > roadTraffic("main", 1200, 2, "a"), "busier near the village");
ok(roadTraffic("street", 300, 4, "a") > roadTraffic("street", 300, 0, "a"), "more junctions, more traffic");
ok(roadTraffic("service", 5000, 0, "zz") >= 0.06 && roadTraffic("main", 0, 99, "q") <= 1, "clamped to 0.06..1");
const wobble = ["r1", "r2", "r3", "r4"].map((id) => roadTraffic("street", 300, 2, id));
ok(
  new Set(wobble).size > 1 && wobble.every((t) => Math.abs(t - wobble[0]) <= 0.14) && hash01("r1") >= 0 && hash01("r1") < 1,
  "a small stable wobble per road id",
);
for (const k of ["main", "street", "service"]) {
  let sum = 0;
  for (let i = 0; i < 200; i++) sum += roadTraffic(k, 1000, 2, `id${i}`);
  const avg = sum / 200;
  ok(Math.abs(avg - TRAFFIC_DEFAULT[k]) < 0.06, `${k}: traffic at the map's edge (${avg.toFixed(2)}) ≈ class default (${TRAFFIC_DEFAULT[k]})`);
}

const pts = [
  [0, 0],
  [10, 0],
  [10, 40],
];
const len = (l) => l.slice(1).reduce((s, p, i) => s + Math.hypot(p[0] - l[i][0], p[1] - l[i][1]), 0);
const fromStart = brakingLine(pts, 0);
ok(
  near(len(fromStart), BRAKE_LEN, 1e-9) && near(fromStart.at(-1)[0], 10) && near(fromStart.at(-1)[1], BRAKE_LEN - 10),
  "from the start: 28 m along, round the corner",
);
const fromEnd = brakingLine(pts, 1);
ok(near(len(fromEnd), BRAKE_LEN, 1e-9) && near(fromEnd[0][1], 40) && near(fromEnd.at(-1)[1], 40 - BRAKE_LEN), "from the end: 28 m back");
const short = brakingLine(
  [
    [0, 0],
    [5, 0],
  ],
  0,
);
ok(near(len(short), 5) && short.length === 2, "a road shorter than the zone: the whole road");
ok(pts[0][0] === 0 && pts[2][1] === 40, "the road's points are not changed");

const W = (o) => streetWeather({ season: "advent", forced: false, slush: 0, ice: 0, powder: 0, kind: null, k: 0, tempC: -12, snowfall: 0, ...o }, [0, 0, 0, 0]);
const mid = W({});
ok(mid[0] === 0 && mid[1] === 0 && near(mid[2], 0.25) && mid[3] === 0, "midwinter: no melt, no fresh snow, a little ice, dry");
ok(W({ season: "spring" })[0] > 0.4 && W({ season: "vappu" })[0] > W({ season: "spring" })[0], "spring melts more, vappu most");
ok(W({ kind: "blizzard", k: 1 })[1] > 0.8 && W({ kind: "blizzard", k: 1, season: "vappu" })[0] < 0.1, "a blizzard covers the street and hides the melt");
ok(W({ snowfall: 1 })[1] > 0.3 && W({ snowfall: 1 })[1] < W({ kind: "blizzard", k: 1 })[1], "heavy snowfall: a light fresh cover, less than a blizzard");
ok(W({ snowfall: 0.3 })[1] === 0, "light flurries leave the ploughed street as it is");
ok(W({ kind: "cold", k: 1, tempC: -30 })[2] > 0.85, "a cold snap glazes the ice");
const all = [W({ season: "vappu", slush: 1, ice: 1, kind: "cold", k: 1, tempC: -40, powder: 1, snowfall: 1 }), W({ season: "vappu", slush: 1 })];
ok(
  all.every((v) => v.every((c) => c >= 0 && c <= 1)),
  "every input stays in 0..1",
);
const forced = streetWeather({ season: "powder", forced: true, slush: 1, ice: 1, powder: 0, kind: "blizzard", k: 1, tempC: -40, snowfall: 1 }, [0, 0, 0, 0]);
ok(near(forced[1], 0.85) && near(forced[2], 0.25) && forced[3] === 0, "?streets=powder ignores the live weather");

const noop = () => {};
const ctx2d = () =>
  new Proxy(
    {},
    {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "getImageData") return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (k === "measureText") return (s) => ({ width: String(s).length * 10, actualBoundingBoxAscent: 8, actualBoundingBoxDescent: 2 });
        if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern") return () => ({ addColorStop() {} });
        return () => {};
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    },
  );
globalThis.document = {
  createElement: (n) =>
    n === "canvas"
      ? { width: 1, height: 1, style: {}, getContext: ctx2d, toDataURL: () => "", addEventListener: noop }
      : { style: {}, appendChild: noop, addEventListener: noop },
  querySelector: () => null,
  body: { appendChild: noop },
  addEventListener: noop,
};
globalThis.window = globalThis;
globalThis.addEventListener = noop;
globalThis.removeEventListener = noop;
globalThis.requestAnimationFrame = () => 0;
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.screen = { width: 1920, height: 1080 };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.matchMedia = () => ({ matches: false });
globalThis.Image = class {};

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { Heightfield, buildTerrain } from "./src/world/terrain.ts";
export { WorldQueries } from "./src/world/queries.ts";
export { GlowMap } from "./src/world/lights.ts";
export { Town } from "./src/world/town.ts";
export { XcTracks, LIFT as XC_LIFT } from "./src/world/xcTracks.ts";
export { Yards } from "./src/world/yards.ts";
export { RoadSurface } from "./src/world/roads.ts";
export { SlopeJumps } from "./src/world/slopeJumps.ts";
export { Props } from "./src/world/props.ts";
export { setSolidSink } from "./src/world/thinSolids.ts";
export { KeepClear } from "./src/world/keepClear.ts";
export { decodeGrayPng } from "./src/world/grayPng.ts";
export { setOpenYardForest } from "./src/world/openYards/dress.ts";
export { TuikkuSite } from "./src/world/tuikku.ts";
export { streetUniforms } from "./src/world/streets.ts";
export { XC_ENABLED, TUIKKU_ENABLED, STREETS_ENABLED } from "./src/flags.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

/** World.heightAt (src/world/index.ts) at fixed road points, with the world built in the game's order: x, z, then
 * the ground and the road deck in metres. The two points on the fell are drawn taller by the steeper fell (fell.ts). */
const GOLDEN = {
  "village main road": [-1680.7, -1804.7, 200.60194570225298, 0.124],
  "side street": [-1410.5, -1690.8, 203.12844268510483, 0.089],
  roundabout: [-1610.8, -1709, 201.2269156958309, 0.1],
  "bus stop": [-1536.9, -1678, 201.62908321737157, 0.054],
  "fell road": [300.9, -4.5, 486.9892796947338, 0.108],
  "road over a piste": [-677.5, -657.1, 360.91492192556956, 0.093],
  "hotel square": [-1412.8, -1827.5, 206.98546285603004, 0],
};

if (M.STREETS_ENABLED) {
  const WD = `${ROOT}public/world/`;
  const meta = JSON.parse(readFileSync(`${WD}meta.json`, "utf8"));
  const f = JSON.parse(readFileSync(`${WD}features.json`, "utf8"));
  const hb = readFileSync(WD + meta.heightFile);
  const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
  M.setOpenYardForest(await M.decodeGrayPng(new Uint8Array(readFileSync(WD + meta.forestMask))), meta.size / 2);
  const terrain = M.buildTerrain(hf, { image: {} }, 2);
  const q = new M.WorldQueries(f, meta.size / 2);
  q.groundAt = (x, z) => hf.heightAt(x, z);
  M.setSolidSink((x, z, r) => q.addCircle(x, z, r));
  const glow = new M.GlowMap(meta.size / 2, 8);
  const lights = [];
  const info = console.info;
  console.info = noop;
  const town = new M.Town(hf, f, q, glow, lights, terrain.uniforms);
  if (M.TUIKKU_ENABLED) M.TuikkuSite.create(hf, f, q, glow, lights, terrain.uniforms, town.group);
  const xc = M.XC_ENABLED ? new M.XcTracks(hf, f, glow, lights, terrain.uniforms, terrain.heightTex, terrain.detailTex) : null;
  if (xc)
    for (let i = 0, l = xc.solids; i + 4 < l.length; i += 5)
      l[i + 3] > 0 ? q.addBox(l[i], l[i + 1], l[i + 2], l[i + 3], l[i + 4]) : q.addCircle(l[i], l[i + 1], l[i + 2]);
  const keepClear = new M.KeepClear();
  keepClear.doors(town.doors, f.venues);
  const props = new M.Props(hf, f, q, town, glow, lights, terrain.uniforms, keepClear);
  new M.Yards(hf, f, q, town, props.occ, props.avoid, glow, terrain.uniforms);
  props.finishOpenYards();
  const roads = new M.RoadSurface(hf, f, q, town.doors, props.parkingBays, terrain.uniforms, terrain.heightTex, terrain.detailTex);
  if (xc) for (const t of xc.net.trails) for (let i = 1; i < t.xs.length; i++) roads.deck.segment(t.xs[i - 1], t.zs[i - 1], t.xs[i], t.zs[i], t.hw, M.XC_LIFT);
  const jumps = new M.SlopeJumps(hf, f, (x, z, r) => q.obstacleNear(x, z, r));
  console.info = info;
  const heightAt = (x, z) => hf.heightAt(x, z) + jumps.bump(x, z) + roads.deck.at(x, z);

  const st = roads.streets;
  ok(!!M.streetUniforms.uStreetWear.value && M.streetUniforms.uStreetBox.value.w === 1, "the wear map is built and the layer is on");
  ok(st.res === WEAR_RES || st.res === WEAR_RES_LOW, `wear map ${st.res}² (${WEAR_RES_LOW}² on low graphics)`);
  ok(
    st.junctions > 100 && st.crossings > 10 && st.busBays >= 1 && st.doors > 5,
    `junctions ${st.junctions}, crossings ${st.crossings}, bus bays ${st.busBays}, venue doors ${st.doors}`,
  );
  for (const [k, [x, z, h, deck]] of Object.entries(GOLDEN)) {
    const got = heightAt(x, z),
      d = roads.deck.at(x, z);
    ok(Math.abs(got - h) < 1e-6 && Math.abs(d - deck) < 1e-6, `${k}: ground ${got.toFixed(3)} m, deck ${d.toFixed(3)} m (${h.toFixed(3)}, ${deck.toFixed(3)})`);
  }
} else console.log("SKIP the wear map and road heights: STREETS_ENABLED is off");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

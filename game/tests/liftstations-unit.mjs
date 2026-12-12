// Node unit checks for the open chairlift and gondola stations (src/world/lifts.ts): every deck stands clear of
// the ground under its whole footprint, people walk on its top, and no map building or piste pole crowds it.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const W = ROOT + "public/world/";

// the world modules touch the browser at load; give them inert stand-ins
const noop = () => {};
globalThis.window = globalThis;
const gradient = () => ({ addColorStop: noop });
const ctx2d = () =>
  new Proxy(
    {},
    {
      get(t, k) {
        if (k in t) return t[k];
        if (k === "getImageData") return (_x, _y, w, h) => ({ data: new Uint8ClampedArray(w * h * 4), width: w, height: h });
        if (k === "createLinearGradient" || k === "createRadialGradient" || k === "createPattern") return gradient;
        return noop;
      },
      set(t, k, v) {
        t[k] = v;
        return true;
      },
    },
  );
globalThis.document = { createElement: () => ({ width: 1, height: 1, style: {}, getContext: ctx2d }), addEventListener: noop };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };

const out = await build({
  stdin: {
    contents: `
export { Heightfield } from "./src/world/terrain.ts";
export { GlowMap } from "./src/world/lights.ts";
export { Lifts, stationBuildingIds } from "./src/world/lifts.ts";
export { liftStation } from "./src/world/spots.ts";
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
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const meta = JSON.parse(readFileSync(W + "meta.json", "utf8"));
const hb = readFileSync(W + meta.heightFile);
const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
const f = JSON.parse(readFileSync(W + "features.json", "utf8"));
const crowding = M.stationBuildingIds(f);
f.buildings = f.buildings.filter((b) => !crowding.has(b.id));
const lifts = new M.Lifts(hf, f, new M.GlowMap(meta.size / 2, 8), []);

// each station: its end of the line, the line's direction there, and its deck's size as lifts.ts builds it
const stations = [];
for (const l of f.lifts) {
  if ((l.type !== "chair_lift" && l.type !== "gondola") || l.points.length < 2) continue;
  const half = M.liftStation(l.type).halfL;
  const hw = ((l.type === "gondola" ? 3.2 : 3.0) * 2 + 6) / 2;
  const n = l.points.length;
  for (const [name, a, b] of [
    ["bottom", l.points[0], l.points[1]],
    ["top", l.points[n - 1], l.points[n - 2]],
  ]) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
    stations.push({ name: `${l.name} ${name}`, x: a[0], z: a[1], ux: (b[0] - a[0]) / len, uz: (b[1] - a[1]) / len, half, hw });
  }
}
ok(stations.length === 16, `the map has 16 open stations (${stations.length})`);
const at = (s, along, across) => [s.x + s.ux * along - s.uz * across, s.z + s.uz * along + s.ux * across];

const buried = [];
const uneven = [];
for (const s of stations) {
  const top = lifts.deckAt(s.x, s.z);
  let ground = -Infinity;
  for (let a = -s.half; a <= s.half; a += 0.5)
    for (let w = -s.hw; w <= s.hw; w += 0.5) {
      const [x, z] = at(s, a * 0.98, w * 0.98);
      ground = Math.max(ground, hf.heightAt(x, z));
      if (Math.abs(lifts.deckAt(x, z) - top) > 1e-6) uneven.push(`${s.name} (${a}, ${w})`);
    }
  if (top - ground < 0.3) buried.push(`${s.name} ${(top - ground).toFixed(2)} m`);
}
ok(!buried.length, `every deck's top stands at least 0.3 m over the highest ground under it${buried.length ? `: not ${buried.join(", ")}` : ""}`);
ok(!uneven.length, `people walk on a level deck top across the whole station${uneven.length ? `: not at ${uneven.slice(0, 4).join(", ")}` : ""}`);

let skirt = true,
  away = true;
for (const s of stations) {
  const top = lifts.deckAt(s.x, s.z);
  const [ex, ez] = at(s, -s.half - 0.25, 0);
  if (Math.abs(lifts.deckAt(ex, ez) - (top - 0.5)) > 1e-6) skirt = false;
  const [fx, fz] = at(s, -s.half - 1, 0);
  if (lifts.deckAt(fx, fz) !== -Infinity) away = false;
}
ok(skirt, "just past a deck's edge its surface slopes down to the snow");
ok(away, "a metre past a deck's edge the ground is the snow's own");

const crowded = [];
for (const b of f.buildings) {
  if (b.venueId) continue;
  for (const s of stations)
    for (const [x, z] of b.points) {
      const along = Math.abs((x - s.x) * s.ux + (z - s.z) * s.uz),
        across = Math.abs((z - s.z) * s.ux - (x - s.x) * s.uz);
      if (along <= s.half + 2.4 && across <= s.hw + 2.4) crowded.push(`${b.id} at ${s.name}`);
    }
}
ok(!crowded.length, `no map building stands within 2.4 m of a station deck${crowded.length ? `: ${[...new Set(crowded)].join(", ")}` : ""}`);
ok(
  stations.every((s) => lifts.nearDeck(...at(s, 0, s.hw + 0.9), 1) && !lifts.nearDeck(...at(s, 0, s.hw + 1.1), 1)),
  "nearDeck reaches exactly the asked distance past a deck's side",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

// Node unit checks for the steeper fell (src/world/fell.ts): the fell above the village is drawn 1.2 times steeper,
// the village and the lakes below it stay exactly as surveyed, and survey heights convert both ways.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const ROOT = new URL("..", import.meta.url).pathname;
const W = ROOT + "public/world/";

// terrain.ts pulls in modules that touch the browser at load; give them inert stand-ins.
const noop = () => {};
globalThis.window = globalThis;
globalThis.document = { createElement: () => ({ style: {}, getContext: () => null }), addEventListener: noop };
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
export { fellY, surveyM, FELL_STRETCH, FELL_FOOT } from "./src/world/fell.ts";
`,
    resolveDir: ROOT,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  plugins: [
    {
      name: "steeper-on",
      setup(b) {
        b.onLoad({ filter: /src[\\/]flags\.ts$/ }, (a) => ({
          contents: readFileSync(a.path, "utf8").replace(/STEEPER_FELL_ENABLED: boolean = false/, "STEEPER_FELL_ENABLED: boolean = true"),
          loader: "ts",
        }));
      },
    },
  ],
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;

ok(M.FELL_STRETCH === 1.2, `the fell is drawn 1.2 times steeper (${M.FELL_STRETCH})`);
let below = true;
for (let m = 150; m <= M.FELL_FOOT; m += 0.5) if (M.fellY(m) !== m) below = false;
ok(below, `nothing below ${M.FELL_FOOT} m moves: the village, the lakes and the lift bottoms stay put`);
let rising = true,
  smooth = true;
for (let m = 150; m <= 560; m += 0.25) {
  const g = (M.fellY(m + 0.01) - M.fellY(m)) / 0.01;
  if (g < 1 - 1e-6) rising = false;
  if (Math.abs(g - (M.fellY(m + 0.26) - M.fellY(m + 0.25)) / 0.01) > 0.01) smooth = false;
}
ok(rising && smooth, "the ground never gets less steep than surveyed, and the stretch eases in without a crease");
const g400 = (M.fellY(401) - M.fellY(399)) / 2;
ok(near(g400, 1.2, 1e-9), `the upper fell is 1.2 times steeper (${g400})`);
let inv = true;
for (let m = 150; m <= 560; m += 0.37) if (!near(M.surveyM(M.fellY(m)), m, 1e-6)) inv = false;
ok(inv, "surveyM undoes fellY");

const meta = JSON.parse(readFileSync(W + "meta.json", "utf8"));
const hb = readFileSync(W + meta.heightFile);
const hf = new M.Heightfield(meta, hb.buffer.slice(hb.byteOffset, hb.byteOffset + hb.byteLength));
let top = -Infinity,
  low = Infinity;
for (const h of hf.h) {
  if (h > top) top = h;
  if (h < low) low = h;
}
ok(near(top, M.fellY(meta.heightMax), 0.01), `the summit is drawn at ${top.toFixed(1)} m (survey ${meta.heightMax} m)`);
ok(near(low, meta.heightMin, 0.01), `the lowest ground stays at ${low.toFixed(1)} m`);

// A red run from the top of Levi Six drops further over the same distance.
const f = JSON.parse(readFileSync(W + "features.json", "utf8"));
const run = f.pistes.find((p) => p.id === "piste110306581");
const a = run.points[0],
  b = run.points[run.points.length - 1];
const drop = hf.heightAt(a[0], a[1]) - hf.heightAt(b[0], b[1]);
const surveyDrop = M.surveyM(hf.heightAt(a[0], a[1])) - M.surveyM(hf.heightAt(b[0], b[1]));
ok(drop > surveyDrop + 40, `run 6.2 drops ${drop.toFixed(0)} m (survey ${surveyDrop.toFixed(0)} m)`);
const lakes = f.lakes.filter((l) => M.fellY(l.level) !== l.level);
ok(
  lakes.length === 0,
  `every lake lies below the stretch, so its stored ice level still meets the ground (${lakes.map((l) => l.id).join(", ") || "none above"})`,
);

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}
console.log("all passed");

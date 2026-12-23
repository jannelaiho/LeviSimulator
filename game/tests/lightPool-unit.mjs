import { build } from "./helpers/build.mjs";

const store = new Map();
globalThis.localStorage = { getItem: (k) => store.get(k) ?? null, setItem: (k, v) => store.set(k, String(v)) };

const ROOT = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: { contents: `export * from "./src/world/lights.ts"; export * from "three";`, resolveDir: ROOT, loader: "ts" },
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

const sources = [1, 2, 3].map((i) => ({ x: i * 10, y: 0, z: 0, color: new M.Color(1, 1, 1), intensity: 10, distance: 20 }));
const scene = new M.Scene();
const pool = new M.LightPool(scene, sources, 3);
const camera = new M.PerspectiveCamera();
const lights = scene.children.filter((o) => o.isLight);
pool.update(0.3, camera);
ok(
  lights.every((l) => l.intensity > 0),
  "every slot is lit by a source",
);

const torch = { x: 5, y: 1, z: 5, color: new M.Color(1, 0.6, 0.25), intensity: 6, distance: 14 };
pool.pin(torch);
pool.update(0.3, camera);
const last = lights[2];
ok(scene.children.filter((o) => o.isLight).length === 3, "pinning adds no light to the scene");
ok(last.intensity === 6 && last.position.x === 5 && last.distance === 14, "the last slot carries the pinned light");
torch.x = 7;
pool.update(0.01, camera);
ok(last.position.x === 7, "the pinned light follows every frame");
ok(lights[0].intensity === 10 && lights[1].intensity === 10, "the other slots keep their sources");

pool.pin(null);
pool.update(0.01, camera);
ok(last.intensity === 10 && last.position.x === 30, "unpinning gives the slot back to the nearest-source search at once");

sources[1].flicker = true;
pool.mains = 0;
pool.update(0.3, camera);
ok(lights[0].intensity === 0 && lights[2].intensity === 0, "a power cut puts out every lamp near the player");
ok(lights[1].intensity > 0, "a fire burns on through a power cut");
sources[0].ownPower = true;
pool.update(0.3, camera);
ok(lights[0].intensity === 10, "a piste light has its own power and stays on");
sources[0].ownPower = false;
pool.mains = 1;
pool.update(0.3, camera);
ok(lights[0].intensity === 10, "the lamps come back with the power");

process.exit(bad ? 1 : 0);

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
ok(last.position.x === 30 && last.intensity < 1, "unpinning gives the slot back to the nearest-source search at once, still dark");
pool.update(1, camera);
ok(last.intensity === 10, "and its lamp fades in");

const row = Array.from({ length: 40 }, (_, i) => ({ x: i * 20, y: 0, z: 0, color: new M.Color(1, 1, 1), intensity: 10, distance: 20 }));
const street = new M.Scene();
const walker = new M.PerspectiveCamera();
const lamps = new M.LightPool(street, row, 4);
const lit = () => new Map(street.children.filter((l) => l.intensity > 0).map((l) => [l.position.x, l.intensity]));
walker.position.x = 200;
lamps.update(1 / 60, walker);
ok(lit().size === 4 && [...lit().values()].every((v) => v === 10), "after a far jump the nearest lamps shine at once");
let was = lit(),
  step = 0,
  dark = 0;
for (let x = 200; x < 600; x += 13 / 60) {
  walker.position.x = x;
  lamps.update(1 / 60, walker);
  const now = lit();
  for (const k of new Set([...was.keys(), ...now.keys()])) step = Math.max(step, Math.abs((now.get(k) ?? 0) - (was.get(k) ?? 0)));
  if ((now.get(Math.round(x / 20) * 20) ?? 0) < 10) dark++;
  was = now;
}
ok(step < 0.3, `driving past a row of lamps, none changes by more than a 30th in a frame (${step.toFixed(2)} of 10)`);
ok(dark === 0, "and the nearest one always shines in full");
let changes = 0;
was = lit();
for (let i = 0; i < 600; i++) {
  walker.position.x = 590 + Math.sin(i / 5);
  lamps.update(1 / 60, walker);
  const now = lit();
  if (i > 120 && [...now].some(([k, v]) => was.get(k) !== v)) changes++;
  was = now;
}
ok(changes === 0, "a camera that sways between two lamps does not make them take turns");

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

const nearestAt = () => lit().get(Math.round(walker.position.x / 20) * 20) ?? 0;
let least = 10;
for (let far = 0; far < 120; far += 10) {
  walker.position.x = 700;
  lamps.update(1 / 60, walker);
  for (let x = 100; x <= 100 + far; x += 0.5) {
    walker.position.x = x;
    lamps.update(1 / 10, walker);
  }
  lamps.pin(torch);
  for (let i = 0; i < 60; i++) {
    lamps.update(1 / 60, walker);
    least = Math.min(least, nearestAt());
  }
  lamps.pin(null);
}
ok(least === 10, `a torch lit on the way never takes the light of the nearest lamp (${least} of 10)`);

const lone = { ...row[0], x: 340 };
const end = new M.Scene();
const outskirts = new M.LightPool(end, [...row.slice(0, 3), lone], 4);
walker.position.x = 20;
outskirts.update(1 / 60, walker);
for (let x = 20; x <= 380; x += 1) {
  walker.position.x = x;
  outskirts.update(1 / 10, walker);
}
const loneAt = () => end.children.find((l) => l.position.x === 340 && l.intensity > 0)?.intensity ?? 0;
const inLast = end.children[3].position.x === 340;
outskirts.pin(torch);
outskirts.update(1 / 60, walker);
ok(inLast && loneAt() === 10, `nor of a lone lamp while other lights are free (${loneAt()} of 10)`);

process.exit(bad ? 1 : 0);

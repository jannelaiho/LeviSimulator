import { bundle } from "./helpers/bundle.mjs";

const { SceneSweep, ParkingGroup, Scene, Group, Object3D } = await bundle(
  `export { SceneSweep } from "./src/render/sceneSweep.ts"; export { ParkingGroup } from "./src/render/parking.ts"; export { Scene, Group, Object3D } from "three";`,
);

let bad = 0;
const ok = (good, what) => {
  console.log(`${good ? "PASS" : "FAIL"} ${what}`);
  if (!good) bad++;
};

const scene = new Scene();
const chunks = new ParkingGroup();
scene.add(chunks);
for (let i = 0; i < 100; i++) {
  const g = new Group();
  g.add(new Object3D(), new Object3D());
  chunks.add(g);
}
for (const o of [...chunks.children].slice(0, 60)) chunks.show(o, false);
const all = new Set();
scene.traverse((o) => all.add(o));

const visits = new Map();
let inStep = 0;
const sweep = new SceneSweep(scene, 0.5, (o) => {
  visits.set(o, (visits.get(o) ?? 0) + 1);
  inStep++;
});
const step = (dt) => {
  inStep = 0;
  sweep.step(dt);
  return inStep;
};

ok(step(0) === all.size, "the first step visits everything, also while the game stands still");
ok(
  [...all].every((o) => visits.get(o) === 1),
  "hidden chunks too, each once",
);
ok(step(0) === 0, "later nothing is visited while the game stands still");

visits.clear();
let most = 0;
for (let i = 0; i < 30; i++) most = Math.max(most, step(1 / 60));
ok(
  [...all].every((o) => visits.get(o) === 1 || visits.get(o) === 2),
  "half a second of frames visits everything",
);
ok(most <= Math.ceil(all.size / 30), `no more than its share in one frame (${most} of ${all.size})`);

visits.clear();
for (let i = 0; i < 6; i++) step(0.1);
ok(
  [...all].every((o) => visits.get(o) >= 1),
  "slow frames take larger parts",
);

step(1 / 60);
const late = new Object3D();
scene.add(late);
chunks.show(chunks.children[0], false);
visits.clear();
for (let i = 0; i < 65; i++) step(1 / 60);
ok(visits.get(late) >= 1 && [...all].every((o) => visits.get(o) >= 1), "what is added or hidden in the middle of a round is not missed");

step(1 / 60);
visits.clear();
sweep.restart();
ok(step(1 / 60) === all.size + 1, "a restart visits everything at once");

process.exit(bad ? 1 : 0);

import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld } = await import("./helpers/world.mjs");
const { CarPuffs, Group, Vector3 } = await bundleWorld(`
export { CarPuffs } from "./src/drive/puffs.ts";
export { Group, Vector3 } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 60;
const shown = (g) => g.children.filter((s) => s.visible);

for (const speed of [11, 14, 22, 30]) {
  const group = new Group();
  const puffs = new CarPuffs(group);
  const roof = new Vector3(0, 1.6, 0);
  let furthest = 0;
  let widest = 0;
  let most = 0;
  for (let i = 0; i < 120; i++) {
    roof.z -= speed * DT;
    puffs.blownOff(roof, 0, -speed);
    puffs.update(DT);
    const live = shown(group);
    most = Math.max(most, live.length);
    for (const s of live) {
      furthest = Math.max(furthest, s.position.z - roof.z);
      widest = Math.max(widest, s.scale.x);
    }
  }
  ok(most > 0 && furthest > 1, `at ${speed} m/s snow streams off behind the car (${furthest.toFixed(1)} m)`);
  ok(furthest < 4, `at ${speed} m/s it is gone before it reaches the camera`);
  ok(widest < 0.8, `at ${speed} m/s a puff stays much narrower than a car (${widest.toFixed(2)} m)`);
}

{
  const group = new Group();
  const puffs = new CarPuffs(group);
  puffs.smoke(new Vector3(), 0x2a2b2e);
  for (let i = 0; i < 80; i++) puffs.snow(new Vector3(), 0, 1, 0, 0.9);
  for (let i = 0; i < 60; i++) puffs.update(DT);
  const smoke = shown(group).filter((s) => s.material.color.getHex() === 0x2a2b2e);
  ok(smoke.length === 1 && smoke[0].scale.x > 1, "a lot of loose snow does not take the smoke of a wrecked car away or turn it white");
  for (let i = 0; i < 180; i++) puffs.update(DT);
  ok(shown(group).length === 0, "everything has gone after three seconds");
}

process.exit(bad ? 1 : 0);

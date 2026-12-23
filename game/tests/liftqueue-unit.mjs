import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Skiers } from "./src/npc/skiers.ts";
export { Frustum, Matrix4, PerspectiveCamera } from "three";
`);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const { world } = buildWorld(M);
const context = (x, z, yaw) => {
  const cam = new M.PerspectiveCamera(60, 16 / 9, 0.1, 3000);
  cam.position.set(x, world.heightAt(x, z) + 3, z);
  cam.rotation.set(0, yaw, 0);
  cam.updateMatrixWorld();
  const frustum = new M.Frustum().setFromProjectionMatrix(new M.Matrix4().multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse));
  return { world, time: 0, dt: 0.05, hour: 12, px: x, pz: z, cam: cam.position, frustum };
};

const approach = (make, groups, x, z, yaw) => {
  const skiers = new M.Skiers(world, 7);
  const made = [];
  const real = skiers[make];
  skiers[make] = function (key, life) {
    made.push(key);
    return real.call(this, key, life);
  };
  skiers.updateQueues(context(x + 5000, z, yaw), 1);
  for (let i = 0; i < 30; i++) skiers.updateQueues(context(x, z, yaw), 1);
  const watched = skiers[groups].size;
  const once = made.length > 0 && new Set(made).size === made.length;
  const waiting = made.length - watched;
  skiers.updateQueues(context(x, z, yaw + Math.PI), 1);
  return { once, waiting, shown: skiers[groups].size - watched };
};

const lift = world.features.lifts.find((l) => l.type === "gondola");
const facing = (from, [x, z]) => Math.atan2(from[0] - x, from[1] - z);
const away = ([x, z], [nx, nz], m) => {
  const d = Math.hypot(nx - x, nz - z);
  return [x - ((nx - x) / d) * m, z - ((nz - z) / d) * m];
};

for (const [what, make, groups, at, next] of [
  ["a lift queue", "makeQueue", "queues", lift.points[0], lift.points[1]],
  ["a group at the top of a lift", "makeView", "views", lift.points.at(-1), lift.points.at(-2)],
]) {
  const from = away(at, next, 150);
  const r = approach(make, groups, ...from, facing(from, at));
  check(r.waiting > 0, `${what} does not appear while the player looks at its place`);
  check(r.once, `${what} is made once, not again in every frame it waits`);
  check(r.shown > 0, `${what} is there after the player has looked away`);
}

console.log(failures ? `${failures} FAILED` : "all passed");
process.exit(failures ? 1 : 0);

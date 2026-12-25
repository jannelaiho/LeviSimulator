import { installBrowserStubs } from "./helpers/browser.mjs";
import { readVillage } from "./helpers/village.mjs";
import { bundleWorld } from "./helpers/world.mjs";

// A field that some of a crowd get later than others makes them different kinds of object to the browser. Past four kinds
// every number read from them is a new object, in every frame. So all fields are there from the start.
installBrowserStubs();
const M = await bundleWorld(`
export { Pedestrians } from "./src/npc/pedestrians.ts";
export { Skiers } from "./src/npc/skiers.ts";
export { Reindeer } from "./src/npc/reindeer.ts";
export { Vehicles } from "./src/npc/vehicles.ts";
export { Frustum, Vector3 } from "three";
`);

let failures = 0;
const world = { ...(await readVillage()).world, liftNear: () => null, venueNear: () => null };
const crowds = {
  walkers: [new M.Pedestrians(world, 1), (s) => s.peds],
  skiers: [new M.Skiers(world, 1), (s) => s.skiers],
  reindeer: [new M.Reindeer(world, 1), (s) => s.deer],
  cars: [new M.Vehicles(world, 1), (s) => [...s.list, ...s.groomers]],
};
const fieldsOf = Object.fromEntries(Object.entries(crowds).map(([name, [system, all]]) => [name, Object.keys(all(system)[0])]));

const DT = 1 / 20;
const [x, z] = world.stats.square;
const c = {
  world,
  time: 0,
  dt: DT,
  hour: 16,
  px: x,
  py: world.heightAt(x, z),
  pz: z,
  pyaw: 0,
  pmode: "walk",
  cam: new M.Vector3(x, world.heightAt(x, z) + 2, z),
  frustum: new M.Frustum(),
  bodies: [],
  obstacles: [],
  budget: 1,
  fill: true,
  say() {},
};
for (let t = 0; t < 20; t += DT) {
  c.bodies.length = c.obstacles.length = 0;
  c.time = t;
  for (const [system] of Object.values(crowds)) system.update(c);
  c.fill = false;
}

for (const [name, [system, all]] of Object.entries(crowds)) {
  const list = all(system);
  const out = list.filter((b) => b.active).length;
  const late = [...new Set(list.flatMap((b) => Object.keys(b)))].filter((key) => !fieldsOf[name].includes(key));
  const good = out >= 5 && late.length === 0 && list.every((b) => Object.keys(b).join() === fieldsOf[name].join());
  console.log(
    `${good ? "PASS" : "FAIL"} ${name}: ${out} of ${list.length} out, ${late.length ? `and got later: ${late.join(", ")}` : "all with the fields they began with"}`,
  );
  if (!good) failures++;
}
process.exit(failures ? 1 : 0);

import { installBrowserStubs } from "./helpers/browser.mjs";
import { buildWorld, bundleWorld } from "./helpers/world.mjs";

installBrowserStubs({ noisyPixels: true });
const M = await bundleWorld(`
export { outOfPlace, strayToClear } from "./src/drive/strayCars.ts";
export { applyDriveCommand, driveOf, makeVehicle } from "./src/sim/vehicle.ts";
export { newState } from "./src/sim/state.ts";
`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const { q, props } = buildWorld(M);
const CAR_ROADS = new Set(["main", "street", "service", "track"]);
const place = {
  carRoadEdge: (x, z) => q.nearestRoad(x, z, -1, CAR_ROADS)?.edge ?? Infinity,
  pathEdge: (x, z) => q.nearestRoad(x, z, -1, new Set(["path"]))?.edge ?? Infinity,
  nearBuilding: (x, z, m) => q.nearBuilding(x, z, m),
};
const homes = props.takeables();
const flat = { heightAt: () => 7, features: { spawns: [], lakes: [] } };
const alone = () => false;
const WALKWAY = { x: -1376.5, z: -1741 };

const parked = homes.filter((t) => ["car", "van", "pickup"].includes(t.kind));
const wrong = parked.filter((t) => M.outOfPlace({ ...t, yaw: t.yaw + Math.PI }, place));
console.log(`${wrong.length} of ${parked.length} parked cars stand where a left one would be cleared`);
ok(M.outOfPlace({ ...WALKWAY, yaw: 1, kind: "car" }, place), "a car on the walkway by the restaurant is out of place");
ok(M.outOfPlace({ x: -1382, z: -1741, yaw: -1, kind: "car" }, place), "so is one with its nose in the porch beside it");
ok(
  !M.outOfPlace({ x: 0, z: 0, yaw: 0, kind: "car" }, { ...place, pathEdge: () => Infinity, carRoadEdge: () => Infinity, nearBuilding: () => false }),
  "one out on the open snow is not",
);

function game(propId, at = WALKWAY) {
  const s = M.newState();
  const d = M.driveOf(s);
  d.seeded = true;
  const v = M.makeVehicle(s, "car", at.x, at.z, 1, "#1f2c44", flat, propId);
  v.entered = true;
  return { s, d, v };
}
const home = parked.map((t) => ({ t, d: Math.hypot(t.x - WALKWAY.x, t.z - WALKWAY.z) })).sort((a, b) => a.d - b.d)[0].t;
const far = { x: 0, z: 0 };
const nearHome = { x: home.x + 150, z: home.z + 150 };
const next = (g, me, friend = alone) => M.strayToClear(g.d, me, homes, place, friend);

{
  const g = game(-1);
  ok(!next(g, { x: WALKWAY.x + 60, z: WALKWAY.z }), "a car I can see stays");
  ok(!next(g, far, (x, z) => x === g.v.x && z === g.v.z), "a car a friend can see stays");
  g.v.leftBy = { key: "2:1", said: "" };
  ok(!next(g, far), "a friend's car is left to the friend's game");
  g.v.leftBy = undefined;
  g.d.current = g.v.id;
  ok(!next(g, far), "the car I drive stays");
  g.d.current = -1;
  g.v.kind = "snowmobile";
  ok(!next(g, far), "a snowmobile stays");
  g.v.kind = "car";
  const cmd = next(g, far);
  ok(cmd?.id === g.v.id && !cmd.home, "a car from traffic is cleared when nobody is near");
  M.applyDriveCommand(g.s, cmd, flat);
  ok(!g.d.vehicles.length, "and is gone");
}
{
  const road = q.roads.find((r) => r.kind === "street").points[0];
  ok(!next(game(-1, { x: road[0], z: road[1] }), { x: road[0] + 500, z: road[1] }), "a car left on a street stays");
}
{
  const g = game(home.id);
  g.d.taken.push(home.id);
  ok(!next(g, far), "a village car waits until its own place is near enough for the room to hear of it");
  ok(!next(g, { x: home.x + 60, z: home.z }), "a village car does not appear at its own place in my sight");
  ok(!next(g, nearHome, (x) => x === home.x), "nor in a friend's sight");
  const other = M.makeVehicle(g.s, "car", home.x, home.z, 0, "#ffffff", flat);
  ok(!next(g, nearHome), "it waits while another car stands in its place");
  g.d.vehicles.splice(g.d.vehicles.indexOf(other), 1);
  const cmd = next(g, nearHome);
  g.d.current = g.v.id;
  M.applyDriveCommand(g.s, cmd, flat);
  ok(g.v.x === WALKWAY.x, "a car that somebody got into meanwhile is not moved");
  g.d.current = -1;
  M.applyDriveCommand(g.s, cmd, flat);
  ok(g.v.x === home.x && g.v.z === home.z && g.v.y === 7 && g.d.taken.includes(home.id), "it stands in its own place again");
  ok(!next(g, nearHome), "and stays there");
}
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

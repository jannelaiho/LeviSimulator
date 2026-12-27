import { readFileSync } from "node:fs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { mountFeature } from "./helpers/featureCtx.mjs";
import { bundleWorld } from "./helpers/world.mjs";
import { readVillage } from "./helpers/village.mjs";

installBrowserStubs({ noisyPixels: true });
const M = await bundleWorld(`
export { carsHeard, friendMaySee, outOfPlace, strayToClear } from "./src/drive/strayCars.ts";
export { applyDriveCommand, driveOf, makeVehicle } from "./src/sim/vehicle.ts";
export { newState } from "./src/sim/state.ts";
export { default as strayFeature } from "./src/drive/straycars.late.feature.ts";
export { propsRegistry } from "./src/world/propsRegistry.ts";
export { addThinPole } from "./src/world/thinSolids.ts";
export { liftTowers } from "./src/world/lifts.ts";
export { PerspectiveCamera } from "three";
`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const village = await readVillage();
const { q, props } = village;
const features = village.world?.features ?? village.features;
const loot = JSON.parse(readFileSync(new URL("../../places/levi/loot.json", import.meta.url), "utf8"));
const CAR_ROADS = new Set(["main", "street", "service", "track"]);
const place = {
  carRoadEdge: (x, z) => q.nearestRoad(x, z, -1, CAR_ROADS)?.edge ?? Infinity,
  pathEdge: (x, z) => q.nearestRoad(x, z, -1, new Set(["path"]))?.edge ?? Infinity,
  nearBuilding: (x, z, m) => q.nearBuilding(x, z, m),
};
const homes = props.takeables();
const flat = { heightAt: () => 7, features: { spawns: [], lakes: [] } };
const WALKWAY = { x: -1376.5, z: -1741 };

const parked = homes.filter((t) => ["car", "van", "pickup"].includes(t.kind));
ok(parked.length > 400 && !parked.some((t) => M.outOfPlace({ ...t, yaw: t.yaw + Math.PI }, [], place)), "no car the village parks is out of place");
ok(M.outOfPlace({ ...WALKWAY, yaw: 1, kind: "car" }, homes, place), "a car on the walkway by the restaurant is out of place");
ok(M.outOfPlace({ x: -1382, z: -1741, yaw: -1, kind: "car" }, homes, place), "so is one with its nose in the porch beside it");
ok(
  !M.outOfPlace({ x: 0, z: 0, yaw: 0, kind: "car" }, homes, { ...place, pathEdge: () => Infinity, carRoadEdge: () => Infinity, nearBuilding: () => false }),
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
const player = (x, z, interior) => ({ cur: { x, z, interior } });
const solidInWorld = (x, z, r) => q.collide({ x, y: 0, z }, r);
const next = (
  g,
  me,
  {
    friends = [],
    hidden = () => true,
    heardAt = () => false,
    unreported = () => false,
    restsAt = () => null,
    leftAt = () => false,
    spares = [],
    solidAt = solidInWorld,
  } = {},
) =>
  M.strayToClear(
    g.d,
    me,
    homes,
    place,
    {
      hidden,
      heardAt,
      unreported,
      restsAt,
      leftAt,
      solidAt,
      friendMaySee: (x, z, shared) => M.friendMaySee(new Map(friends.map((f, i) => [i, f])), x, z, shared),
    },
    spares,
  );

{
  const g = game(-1);
  ok(!next(g, { x: WALKWAY.x + 60, z: WALKWAY.z }), "a car I can see stays");
  ok(!next(g, far, { hidden: () => false }), "also from afar while it is in my view");
  ok(!next(g, far, { friends: [player(WALKWAY.x + 200, WALKWAY.z)] }), "a car a friend can see stays");
  ok(next(g, far, { friends: [player(0, 0, "v28"), player(500, 0)] }), "friends indoors or far away do not keep my car there");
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
  ok(!next(g, far), "a village car waits until I am near enough for the room to hear of it");
  const distant = parked.find((t) => Math.hypot(t.x - WALKWAY.x, t.z - WALKWAY.z) > 700);
  const byPorch = { x: WALKWAY.x + 150, z: WALKWAY.z };
  ok(next(game(distant.id), byPorch)?.home.x === distant.x, "one from the other end of the village goes home while I am 150 m from where it was left");
  ok(!next(game(distant.id), byPorch, { friends: [player(distant.x + 380, distant.z)] }), "but not while a friend may see it come home");
  ok(!next(game(distant.id), byPorch, { unreported: (id) => id === distant.id }), "nor before the room has heard where I left it");
  ok(!next(g, { x: home.x + 60, z: home.z }), "a village car does not appear at its own place in my sight");
  ok(!next(g, nearHome, { friends: [player(home.x + 380, home.z)] }), "nor in a friend's sight");
  ok(!next(g, nearHome, { friends: [player(0, 0, "v28")] }), "a friend indoors may have just left the village car there");
  ok(!next(g, nearHome, { friends: [{ cur: null }] }), "and so may one whose place is not known yet");
  ok(!next(g, nearHome, { heardAt: (x) => x === home.x }), "it waits while a car I only heard of stands in its place");
  const pair = parked.flatMap((a) => parked.filter((b) => b !== a && Math.hypot(b.x - a.x, b.z - a.z) < 4).map((b) => [a, b]))[0];
  const n = game(pair[0].id);
  const beside = M.makeVehicle(n.s, "car", pair[1].x, pair[1].z, 0, "#ffffff", flat, pair[1].id);
  const nearPair = { x: pair[0].x + 150, z: pair[0].z + 150 };
  ok(next(n, nearPair), "a car standing in the next bay, its own, is not in the way");
  beside.x = pair[0].x + Math.sin(pair[0].yaw) * 3;
  beside.z = pair[0].z + Math.cos(pair[0].yaw) * 3;
  ok(!next(n, nearPair), "but one that sticks half out of the free bay is");
  const third = parked.find((t) => !pair.includes(t) && Math.hypot(t.x - pair[0].x, t.z - pair[0].z) > 400);
  beside.propId = third.id;
  beside.x = pair[1].x;
  beside.z = pair[1].z;
  ok(next(n, nearPair)?.home.x === pair[0].x, "nor is a car that was given the next bay in place of its own");
  const other = M.makeVehicle(g.s, "car", home.x, home.z, 0, "#ffffff", flat);
  ok(!next(g, nearHome), "it waits while a car of the traffic that nobody took stands in its place");
  other.entered = true;
  const gone = next(g, nearHome);
  ok(gone?.id === other.id && !gone.home, "a car from traffic that somebody parked in its place is cleared away for it");
  ok(!next(g, nearHome, { friends: [player(home.x + 200, home.z)] }), "but not in the sight of a friend");
  ok(next(g, nearHome, { friends: [player(0, 0, "v28")] })?.id === other.id, "a friend indoors does not keep it there");
  ok(!next(g, { x: home.x + 60, z: home.z }), "nor in mine");
  g.d.current = g.v.id;
  ok(!next(g, nearHome), "nor while I drive the village car");
  g.d.current = -1;
  ok(!next(g, nearHome, { unreported: (id) => id === home.id }), "nor before the room has heard where the village car stands");
  ok(
    !next(g, nearHome, { heardAt: (x, z, m) => x === home.x && m > 2 }),
    "nor when a car I only heard of stands there too, so the village car could not come anyway",
  );
  const sled = M.makeVehicle(g.s, "snowmobile", home.x + 1.5, home.z, 0, "#ffffff", flat);
  sled.entered = true;
  ok(!next(g, nearHome), "nor when a snowmobile stands there too");
  g.d.vehicles.splice(g.d.vehicles.indexOf(sled), 1);
  [other.x, other.z] = [home.x + Math.sin(home.yaw) * 8, home.z + Math.cos(home.yaw) * 8];
  ok(next(g, nearHome)?.id === g.v.id, "one that stands 8 m from the place stays, and the village car comes home");
  {
    const w = game(pair[0].id);
    const parkedBeside = M.makeVehicle(w.s, "car", pair[1].x, pair[1].z, 0, "#ffffff", flat);
    parkedBeside.entered = true;
    w.d.vehicles.reverse();
    const cmd = next(w, nearPair);
    ok(cmd?.id === w.v.id && cmd.home.x === pair[0].x, "one parked squarely in the next place stays, and the village car comes home beside it");
    w.d.vehicles.splice(w.d.vehicles.indexOf(w.v), 1);
    w.d.taken.length = 0;
    ok(!next(w, nearPair, { restsAt: (id) => (id === pair[0].id ? { ...WALKWAY, yaw: 1 } : null) }), "also when the village car is only heard of");
  }
  [other.x, other.z] = [home.x, home.z];
  other.leftBy = { key: "2:1", said: "" };
  ok(!next(g, nearHome), "a friend's car in its place is left to the friend's game");
  other.leftBy = undefined;
  other.kind = "snowmobile";
  ok(!next(g, nearHome), "and a snowmobile there stays");
  other.kind = "car";
  const wide = q.roads.find((r) => r.kind === "street").points[0];
  [g.v.x, g.v.z] = wide;
  ok(!next(g, nearHome), "the car in its place stays while the village car stands on a street, where it may stay");
  g.d.vehicles.splice(g.d.vehicles.indexOf(g.v), 1);
  g.d.taken.length = 0;
  const heard = (x, z) => ({ restsAt: (id) => (id === home.id ? { x, z, yaw: 1 } : null) });
  ok(next(g, nearHome, heard(WALKWAY.x, WALKWAY.z))?.id === other.id, "it is cleared also for a stray village car that I only heard of");
  ok(!next(g, nearHome, heard(wide[0], wide[1])), "but not for one heard to stand on a street");
  ok(!next(g, nearHome), "nor when the village car is not known to stand anywhere else");
  g.d.vehicles.unshift(g.v);
  g.d.taken.push(home.id);
  g.v.x = WALKWAY.x;
  g.v.z = WALKWAY.z;
  M.applyDriveCommand(g.s, gone, flat);
  ok(!g.d.vehicles.includes(other) && next(g, nearHome)?.home.x === home.x, "and then the village car comes home");
  const sameKind = parked.filter((t) => t.kind === home.kind && t !== home).map((t) => ({ t, d: Math.hypot(t.x - home.x, t.z - home.z) }));
  const spare = sameKind.filter((c) => c.d > 20 && c.d < 60).sort((a, b) => a.d - b.d);
  const [nearBay, farBay] = [spare[0].t, spare.at(-1).t];
  const stands = M.makeVehicle(g.s, "car", home.x, home.z, 0, "#ffffff", flat, farBay.id);
  ok(next(g, nearHome)?.home.x === farBay.x, "a car whose place is taken by another village car gets the place that one left free");
  ok(
    next(g, nearHome, { restsAt: (id) => (id === nearBay.id ? { x: 900, z: 900, yaw: 0 } : null) })?.home.x === nearBay.x,
    "or a nearer one whose car the room says stands elsewhere",
  );
  const builtNow = M.makeVehicle(g.s, "car", 900, 900, 0, "#ffffff", flat, nearBay.id);
  ok(next(g, nearHome, { unreported: (id) => id === nearBay.id })?.home?.x === farBay.x, "a place whose car the room has not heard of from me is left alone");
  g.d.vehicles.splice(g.d.vehicles.indexOf(builtNow), 1);
  ok(!next(g, nearHome, { friends: [player(farBay.x + 380, farBay.z)] }), "but not in the sight of a friend");
  ok(!next(g, nearHome, { hidden: (x) => x !== farBay.x }), "nor in mine");
  const inSpare = M.makeVehicle(g.s, "car", farBay.x, farBay.z, 0, "#ffffff", flat);
  ok(!next(g, nearHome), "nor when the free place is taken as well");
  g.d.vehicles.splice(g.d.vehicles.indexOf(inSpare), 1);
  g.d.current = stands.id;
  ok(!next(g, nearHome), "the place of a car that I drive is kept for it");
  g.d.current = -1;
  const street = q.roads.find((r) => r.kind === "street").points[0];
  [g.v.x, g.v.z] = street;
  ok(
    !next(g, { x: street[0] + 150, z: street[1] }, { restsAt: () => ({ x: 900, z: 900, yaw: 0 }) }),
    "a car left on a street does not take a place that is not its own",
  );
  g.v.x = WALKWAY.x;
  g.v.z = WALKWAY.z;
  M.applyDriveCommand(g.s, next(g, nearHome), flat);
  ok(g.v.x === farBay.x && g.v.z === farBay.z && !next(g, nearHome), "it stands there and stays");
  {
    const aside = sameKind.filter((c) => c.d > 62 && c.d < 80).map((c) => c.t);
    const [low, high] = [aside[0], aside.find((b) => Math.hypot(b.x - aside[0].x, b.z - aside[0].z) > 8)].sort((a, b) => a.id - b.id);
    const t = game(low.id, farBay);
    const second = M.makeVehicle(t.s, "car", farBay.x, farBay.z, 0, "#ffffff", flat, high.id);
    const mover = next(t, nearHome);
    ok(mover?.id === second.id && mover.home.x === high.x, "of two cars given the same place, the one with the higher number goes on, home when that is free");
    t.d.vehicles.splice(t.d.vehicles.indexOf(second), 1);
    ok(!next(t, nearHome), "a car alone in a place that is not its own stays");
    const nextDoor = parked
      .filter((b) => b !== farBay)
      .sort((a, b) => Math.hypot(a.x - farBay.x, a.z - farBay.z) - Math.hypot(b.x - farBay.x, b.z - farBay.z))[0];
    const neighbour = M.makeVehicle(t.s, "car", nextDoor.x, nextDoor.z, 0, "#ffffff", flat, nextDoor.id);
    ok(!next(t, nearHome), `also with a car in the next place, ${Math.hypot(nextDoor.x - farBay.x, nextDoor.z - farBay.z).toFixed(1)} m off`);
    t.d.vehicles.splice(t.d.vehicles.indexOf(neighbour), 1);
    const passing = M.makeVehicle(t.s, "car", farBay.x, farBay.z, 0, "#ffffff", flat, high.id);
    passing.speed = passing.vx = 3;
    ok(!next(t, nearHome), "a car moving through the place does not count as standing in it");
    t.d.vehicles.splice(t.d.vehicles.indexOf(passing), 1);
    const twice = (id) => ({ heardAt: (x, z, m, but) => x === farBay.x && m < 2 && !but(id, farBay.x, farBay.z) });
    ok(!next(t, nearHome, twice(high.id)), "the lower one stays when the other is only heard of");
    t.v.propId = high.id;
    ok(next(t, nearHome, twice(low.id))?.id === t.v.id, "and the higher one goes on when the lower is only heard of");
    ok(next(t, nearHome, twice(-1))?.id === t.v.id, "or when a friend's car is heard to stand there");
    ok(!next(t, nearHome, { ...twice(low.id), friends: [player(farBay.x + 380, farBay.z)] }), "but not while a friend may see it go");
    const sameBay = parked.filter((b) => b.id > Math.max(low.id, high.id) && b.kind === low.kind && Math.hypot(b.x - home.x, b.z - home.z) > 400)[0];
    const u = game(low.id, sameBay);
    M.makeVehicle(u.s, "car", sameBay.x, sameBay.z, 0, "#ffffff", flat, sameBay.id);
    ok(next(u, { x: sameBay.x + 150, z: sameBay.z + 150 })?.id === u.v.id, "a car gives way to the place's own car whatever its number");
  }
  g.v.x = WALKWAY.x;
  g.v.z = WALKWAY.z;
  g.d.vehicles.splice(g.d.vehicles.indexOf(stands), 1);
  const cmd = next(g, nearHome);
  g.d.current = g.v.id;
  M.applyDriveCommand(g.s, cmd, flat);
  ok(g.v.x === WALKWAY.x, "a car that somebody got into meanwhile is not moved");
  g.d.current = -1;
  g.v.sink = 0.4;
  M.applyDriveCommand(g.s, cmd, flat);
  ok(g.v.x === home.x && !g.v.sink && g.v.z === home.z && g.v.y === 7 && g.d.taken.includes(home.id), "it stands in its own place again");
  ok(!next(g, nearHome), "and stays there");
}
{
  const spares = props.spareBays;
  const along = (b, p) => Math.abs((p.x - b.x) * Math.sin(b.yaw) + (p.z - b.z) * Math.cos(b.yaw));
  const across = (b, p) => Math.abs((p.x - b.x) * Math.cos(b.yaw) - (p.z - b.z) * Math.sin(b.yaw));
  const fixed = [...homes, ...features.spawns, ...(features.taxiStands ?? []), ...(features.busStops ?? []), ...loot.spots];
  const inUse = spares.filter((b) => fixed.some((p) => along(b, p) < 2.6 && across(b, p) < 1.2));
  ok(spares.length > 1000 && !inUse.length, `nothing the village puts up stands in a spare place (${inUse.length} of ${spares.length})`);
  const clear = (b) => ![-2, -1, 0, 1, 2].some((k) => solidInWorld(b.x + Math.sin(b.yaw) * 0.9 * k, b.z + Math.cos(b.yaw) * 0.9 * k, 1.15));
  const free = spares.filter(clear);
  const reach = Math.max(...parked.map((t) => Math.min(...free.map((b) => Math.hypot(b.x - t.x, b.z - t.z)))));
  const corners = (b) =>
    [
      [-0.95, -2.3],
      [0.95, -2.3],
      [0.95, 2.3],
      [-0.95, 2.3],
    ].map(([a, l]) => ({ x: b.x + Math.sin(b.yaw) * l + Math.cos(b.yaw) * a, z: b.z + Math.cos(b.yaw) * l - Math.sin(b.yaw) * a }));
  const reaches = (b, o) =>
    corners(o)
      .concat(o)
      .some((p) => along(b, p) < 2.3 && across(b, p) < 0.95);
  let overlaps = 0;
  for (let i = 0; i < spares.length; i++)
    for (let j = i + 1; j < spares.length; j++)
      if (Math.hypot(spares[i].x - spares[j].x, spares[i].z - spares[j].z) < 5 && (reaches(spares[i], spares[j]) || reaches(spares[j], spares[i]))) overlaps++;
  ok(!overlaps, `no car in a spare place reaches into another spare place (${overlaps})`);
  ok(free.length > spares.length * 0.95 && reach < 150, `every parked car has a clear spare place within 150 m (${reach.toFixed(0)} m)`);
  ok(
    !free.some((b) => M.outOfPlace({ x: b.x, z: b.z, yaw: b.yaw + Math.PI, kind: "van" }, homes, place)),
    "and none of them is a place a car is cleared away from",
  );

  const byHome = free.map((b) => ({ b, d: Math.hypot(b.x - home.x, b.z - home.z) })).sort((a, c) => a.d - c.d);
  const tooNear = byHome.filter((c) => c.d <= 12).length;
  const [first, second] = [byHome[tooNear].b, byHome[tooNear + 1].b];
  const g = game(home.id);
  const sled = M.makeVehicle(g.s, "snowmobile", home.x, home.z, 0, "#ffffff", flat);
  ok(!next(g, nearHome), "with a snowmobile in its place and no other place free, a stray car once stayed where it was");
  const to = next(g, nearHome, { spares });
  ok(
    to?.id === g.v.id && to.home.x === first.x && to.home.z === first.z && to.home.yaw === first.yaw + Math.PI,
    `now it goes to the nearest spare place over 12 m off, where every game draws it (${tooNear} nearer)`,
  );
  ok(next(g, nearHome, { spares, hidden: (x) => x !== first.x })?.home.x === second.x, "a spare place in my sight is passed over");
  const inFirst = (along, across) => ({
    x: first.x + Math.sin(first.yaw) * along + Math.cos(first.yaw) * across,
    z: first.z + Math.cos(first.yaw) * along - Math.sin(first.yaw) * across,
  });
  for (const [where, along, across] of [
    ["in the middle", 0, 0],
    ["at its front", 2.1, 0],
    ["at its back", -2.1, 0],
    ["at its side", 0.7, 0.85],
  ]) {
    const thing = inFirst(along, across);
    const solidAt = (x, z, r) => Math.hypot(x - thing.x, z - thing.z) < r + 0.1;
    ok(next(g, nearHome, { spares, solidAt })?.home.x === second.x, `a spare place with something solid ${where} is passed over`);
  }
  const clearOf = inFirst(0, 2.5);
  ok(
    next(g, nearHome, { spares, solidAt: (x, z, r) => Math.hypot(x - clearOf.x, z - clearOf.z) < r + 0.1 })?.home.x === first.x,
    "but not for a thing that stands clear of it",
  );
  ok(
    !next(g, nearHome, { spares, leftAt: (x, z, m) => Math.hypot(x - home.x, z - home.z) < m }),
    "the car waits while a friend's left car is what stands in its place: the friend's game knows whether that stays",
  );
  {
    const out = { x: first.x - home.x, z: first.z - home.z };
    const len = Math.hypot(out.x, out.z);
    const friend = player(first.x + (out.x / len) * 395, first.z + (out.z / len) * 395);
    const sees = (o) => Math.hypot(o.x - friend.cur.x, o.z - friend.cur.z) < 400;
    const got = next(g, nearHome, { spares, friends: [friend] });
    ok(
      sees(first) && !sees(home) && !sees(g.v) && got?.id === g.v.id && !sees(got.home),
      "a spare place that a friend may see is passed over, though the friend sees neither the car nor its own place",
    );
  }
  {
    g.d.vehicles.splice(g.d.vehicles.indexOf(sled), 1);
    const at = (o) => [{ x: o.x, z: o.z }];
    const none = () => [];
    const never = () => false;
    const withSled = M.carsHeard(
      none,
      () => at(home),
      () => null,
    );
    ok(next(g, nearHome, { spares, ...withSled })?.home.x === first.x, "a friend's own snowmobile in the car's place sends it to a spare place in my game too");
    const sledInFirst = M.carsHeard(
      none,
      () => at(first),
      () => null,
    );
    ok(
      next(g, nearHome, { spares, heardAt: (x, z, m, but) => sledInFirst.heardAt(x, z, m, but) || Math.hypot(x - home.x, z - home.z) < m })?.home.x ===
        second.x,
      "and one in a spare place keeps the car out of it",
    );
    const withLeft = M.carsHeard(
      () => at(home),
      none,
      () => null,
    );
    ok(
      withLeft.heardAt(home.x, home.z, 5, never) && withLeft.leftAt(home.x, home.z, 5, never) && !next(g, nearHome, { spares, ...withLeft }),
      "a friend's left car is both heard and left, so the car waits",
    );
    ok(withSled.heardAt(home.x, home.z, 5, never) && !withSled.leftAt(home.x, home.z, 5, never), "a friend's snowmobile is heard but never left: it stays");
    ok(
      !withLeft.heardAt(home.x, home.z, 5, () => true) && !withSled.heardAt(home.x, home.z, 5, () => true),
      "one that stands squarely in the next place is ignored, as my own would be",
    );
    const room = M.carsHeard(none, none, () => ({ heardAt: (x, z, m, but) => !but(77, x, z) }));
    ok(
      room.heardAt(0, 0, 5, never) && !room.heardAt(0, 0, 5, (id) => id === 77) && !room.leftAt(0, 0, 5, never),
      "what the room says of parked cars is asked as well",
    );
    g.d.vehicles.push(sled);
  }
  const traffic = M.makeVehicle(g.s, "car", home.x + 1.5, home.z, 0, "#ffffff", flat);
  traffic.entered = true;
  g.d.vehicles.splice(g.d.vehicles.indexOf(sled), 1);
  ok(next(g, nearHome, { spares })?.id === traffic.id, "and while only a car from traffic stands there, that one goes, not the stray car to a spare place");
  g.d.vehicles.splice(g.d.vehicles.indexOf(traffic), 1);
  g.d.vehicles.push(sled);
  ok(
    next(g, nearHome, { spares, heardAt: (x, z, m, but) => Math.hypot(x - first.x, z - first.z) < m && !but(9999, first.x, first.z) })?.home.x === second.x,
    "and so is one where a car is heard to stand",
  );
  const parkedInFirst = M.makeVehicle(g.s, "car", first.x, first.z, first.yaw + Math.PI, "#ffffff", flat);
  ok(next(g, nearHome, { spares })?.home.x === second.x, "a spare place with a car in it is passed over");
  g.d.vehicles.splice(g.d.vehicles.indexOf(parkedInFirst), 1);
  {
    const beside = parked.map((t) => ({ t, b: free.find((b) => Math.hypot(b.x - t.x, b.z - t.z) < 4.5) })).find((c) => c.b && c.t.kind === "car");
    const n = game(beside.t.id);
    const me = { x: beside.t.x + 150, z: beside.t.z + 150 };
    M.makeVehicle(
      n.s,
      "car",
      beside.b.x,
      beside.b.z,
      beside.b.yaw + Math.PI,
      "#ffffff",
      flat,
      parked.find((t) => Math.hypot(t.x - beside.t.x, t.z - beside.t.z) > 500).id,
    );
    ok(next(n, me, { spares })?.home.x === beside.t.x, "a car standing squarely in the spare place beside a car's own place does not keep it out");
    ok(!next(n, me), "as it would if that were no place at all");
  }
  const freeBay = parked.find((t) => t.kind === home.kind && t !== home && Math.hypot(t.x - home.x, t.z - home.z) > 20);
  ok(
    next(g, nearHome, { spares, restsAt: (id) => (id === freeBay.id ? { x: 900, z: 900, yaw: 0 } : null) })?.home.x === freeBay.x,
    "a real place left free still comes first",
  );
  M.applyDriveCommand(g.s, to, flat);
  ok(g.v.x === first.x && g.v.z === first.z, "it stands in the spare place");
  ok(!next(g, nearHome, { spares }) && !next(g, { x: first.x + 150, z: first.z + 150 }, { spares }), "and stays there");
  g.d.vehicles.splice(g.d.vehicles.indexOf(sled), 1);
  ok(!next(g, nearHome, { spares }), "also when its own place is free again");

  const other = parked.find((t) => t.id > home.id && Math.hypot(t.x - home.x, t.z - home.z) > 400);
  const lower = M.makeVehicle(g.s, "car", first.x, first.z, first.yaw + Math.PI, "#ffffff", flat, other.id);
  const nearFirst = { x: first.x + 150, z: first.z + 150 };
  M.makeVehicle(g.s, "snowmobile", other.x, other.z, 0, "#ffffff", flat);
  ok(next(g, nearFirst, { spares })?.home.x === home.x, "of two cars given one spare place, one moves on to the free place of the other");
  M.makeVehicle(g.s, "snowmobile", home.x, home.z, 0, "#ffffff", flat);
  const on = next(g, nearFirst, { spares });
  const nearOther = free
    .map((b) => ({ b, d: Math.hypot(b.x - other.x, b.z - other.z) }))
    .sort((a, c) => a.d - c.d)
    .find((c) => c.d > 12);
  ok(
    on?.id === lower.id && nearOther.d === Math.hypot(on.home.x - other.x, on.home.z - other.z),
    "with no place free, the one with the higher number goes to the spare place nearest its own",
  );
  g.d.vehicles.splice(g.d.vehicles.indexOf(lower), 1);
  const heardBoth = (id) => ({ spares, heardAt: (x, z, m, but) => Math.hypot(x - first.x, z - first.z) < m && !but(id, first.x, first.z) });
  ok(!next(g, nearFirst, heardBoth(other.id)), "the lower one stays when the other is only heard of");
  g.v.propId = other.id;
  ok(next(g, nearFirst, heardBoth(home.id))?.id === g.v.id, "and the higher one goes on when the lower is only heard of");
}
{
  const spares = props.spareBays;
  const [low, high] = parked.filter((t) => t.kind === "car" && Math.hypot(t.x - home.x, t.z - home.z) > 400);
  const bay = parked.find(
    (t) => t.kind === "car" && t !== low && t !== high && Math.hypot(t.x - low.x, t.z - low.z) > 300 && Math.hypot(t.x - home.x, t.z - home.z) > 300,
  );
  const g = game(high.id, bay);
  M.makeVehicle(g.s, "car", bay.x, bay.z, 0, "#ffffff", flat, low.id);
  M.makeVehicle(g.s, "snowmobile", high.x, high.z, 0, "#ffffff", flat);
  M.makeVehicle(g.s, "snowmobile", low.x, low.z, 0, "#ffffff", flat);
  const me = { x: bay.x + 150, z: bay.z + 150 };
  ok(!next(g, me), "two cars given one place, with their own taken and no place free, once stayed together");
  const cmd = next(g, me, { spares });
  ok(cmd?.id === g.v.id && spares.some((b) => b.x === cmd.home.x && b.z === cmd.home.z), "now the later one goes to a spare place");
}
{
  const spares = props.spareBays;
  const clear = (b) => ![-2, -1, 0, 1, 2].some((k) => solidInWorld(b.x + Math.sin(b.yaw) * 0.9 * k, b.z + Math.cos(b.yaw) * 0.9 * k, 1.15));
  const g = game(home.id);
  M.makeVehicle(g.s, "snowmobile", home.x, home.z, 0, "#ffffff", flat);
  const fromHome = (b) => Math.hypot(b.x - home.x, b.z - home.z);
  const first = spares.filter((b) => clear(b) && fromHome(b) > 12).sort((a, b) => fromHome(a) - fromHome(b))[0];
  const TOLD_M = 290;
  let me = null;
  for (let a = 0; a < 360 && !me; a += 5) {
    const at = { x: home.x + Math.cos((a * Math.PI) / 180) * 300, z: home.z + Math.sin((a * Math.PI) / 180) * 300 };
    const from = (o) => Math.hypot(o.x - at.x, o.z - at.z);
    if (from(first) > TOLD_M + 5 && from(g.v) > TOLD_M + 5 && spares.some((b) => clear(b) && from(b) < TOLD_M - 20 && from(b) > 130)) me = at;
  }
  const got = me && next(g, me, { spares });
  ok(
    got?.id === g.v.id && Math.hypot(got.home.x - me.x, got.home.z - me.z) <= TOLD_M && got.home.x !== first.x,
    "a spare place too far from me for the room to hear of is passed over for one that is near enough",
  );
}
{
  const spares = props.spareBays;
  const g = game(home.id);
  Object.assign(g.s.player, nearHome);
  const camera = new M.PerspectiveCamera(60, 16 / 9, 0.1, 2000);
  const lookFrom = (to) => {
    camera.position.set(nearHome.x, 40, nearHome.z);
    camera.lookAt(to.x, 40, to.z);
    camera.updateMatrixWorld(true);
  };
  const away = { x: nearHome.x + 100, z: nearHome.z + 100 };
  lookFrom(away);
  const known = { world: [], boulders: [] };
  const within = (list, x, z, r) => list.some((t) => Math.hypot(x - t.x, z - t.z) < r + 0.1);
  const friends = new Map();
  const left = new Map();
  const sleds = new Map([[1, { x: home.x, z: home.z }]]);
  const parkedCars = { heardAt: () => false, unreported: () => false, restsAt: () => null, restate: () => true };
  const queued = [];
  const village = { takeables: () => homes, knockables: () => [], spareBays: spares };
  M.propsRegistry.current = village;
  const { run } = mountFeature(M.strayFeature, g.s, {
    own: {
      camera,
      world: {
        heightAt: () => 7,
        collide: (p, r) => within(known.world, p.x, p.z, r),
        placement: { ...place, boulderNear: (x, z, r) => within(known.boulders, x, z, r) },
      },
      drive: { queueDrive: (cmd) => queued.push(cmd) },
    },
    handles: { net: { remotes: { map: friends } }, leftcars: { others: left }, ownsled: { others: sleds }, impacts: { crash: { parked: parkedCars } } },
  });
  const check = (over) => {
    queued.length = 0;
    run(2.2, 0.1, over);
    return queued.at(-1);
  };
  const isSpare = (cmd) => spares.find((b) => b.x === cmd?.home?.x && b.z === cmd.home.z && cmd.home.yaw === b.yaw + Math.PI);
  const fromHome = (b) => Math.hypot(b.x - home.x, b.z - home.z);
  const a = isSpare(check());
  ok(a && fromHome(a) > 12, "the feature file sends a stray car to a spare place while a friend's snowmobile stands in its own");
  M.propsRegistry.current = { ...village, spareBays: [] };
  ok(!check(), "and nowhere when the village has no spare places");
  M.propsRegistry.current = village;
  sleds.clear();
  ok(check()?.home.x === home.x, "without the snowmobile the car goes home");
  sleds.set(1, { x: home.x, z: home.z });

  const passed = [a];
  const moved = (what) => {
    const to = isSpare(check());
    ok(to && !passed.includes(to) && fromHome(to) >= fromHome(passed.at(-1)), `a spare place with ${what} in it is passed over`);
    if (to) passed.push(to);
  };
  known.world.push(a);
  moved("something that only the world's own solids know");
  const aside = passed.at(-1);
  M.addThinPole(aside.x + Math.cos(aside.yaw), aside.z - Math.sin(aside.yaw), 0.1);
  moved("a pole that only the thin solids know");
  M.liftTowers.push(passed.at(-1).x, passed.at(-1).z, 0.5);
  moved("a lift pylon, which stands among the trees' trunks,");
  known.boulders.push(passed.at(-1));
  const last = passed.at(-1);
  moved("a boulder");
  ok(passed.length === 5, "each of the four kinds of solid thing was asked in turn");
  known.boulders.length = 0;
  ok(isSpare(check()) === last, "and the place is taken again when the boulder is gone");

  left.set(1, { x: home.x, z: home.z });
  ok(!check(), "the car waits while a friend's left car stands in its place");
  left.clear();
  friends.set(1, player(g.v.x + 300, g.v.z));
  ok(!check(), "and while a friend 300 m off may have left the village car there");
  friends.clear();
  lookFrom(home);
  ok(!check(), "and while it is in my camera's view");
  lookFrom(away);
  parkedCars.unreported = (id) => id === home.id;
  ok(!check(), "and until the room has heard where I left it");
  parkedCars.unreported = () => false;
  parkedCars.restate = () => false;
  ok(!check(), "and when the room cannot be told of the move");
  parkedCars.restate = () => true;
  parkedCars.heardAt = (x, z, m, but) => Math.hypot(x - last.x, z - last.z) < m && !but(9999, last.x, last.z);
  const on = isSpare(check());
  ok(on && on !== last, "a spare place where the room says a car stands is passed over");
  parkedCars.heardAt = () => false;
  const freed = parked.find((t) => t.kind === home.kind && t !== home && Math.hypot(t.x - home.x, t.z - home.z) > 20);
  parkedCars.restsAt = (id) => (id === freed.id ? { x: 900, z: 900, yaw: 0 } : null);
  ok(check()?.home.x === freed.x, "and a real place whose car the room says rests elsewhere comes first");
  parkedCars.restsAt = () => null;
  ok(!check({ paused: true }), "nothing is cleared while the game is paused");
  g.s.interior = "v28";
  ok(!check(), "nor while I am indoors");
  g.s.interior = null;
  ok(isSpare(check()) === last, "and afterwards the car is sent on as before");
  M.propsRegistry.current = null;
}
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

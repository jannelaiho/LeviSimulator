import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { crimeSpots } from "./src/player/crimeSpots.ts";
export { liftEntrySpot } from "./src/world/spots.ts";
export { MARKET_R } from "./src/world/marketArea.ts";
export { distToWalkway, walkways, walkwayLines, WALKWAY_HALF_W } from "./src/world/walkways.ts";
export { treesShown } from "./src/season/mount.ts";
export { marketLoop } from "./src/season/marketLoop.ts";
export { marketSolids } from "./src/season/marketSolids.ts";
export { clerkPlace, HUT_HALF_D, HUT_HALF_W, RocketHut } from "./src/season/rocketHut.ts";
export { Raycaster } from "three";
export { Rng } from "./src/npc/rng.ts";
export { settleWatchers, watcherPlaces } from "./src/events/watchers.ts";
export { MARKET_SOLIDS } from "./src/season/marketSolids.ts";
export { elfStep, ELF_MPS } from "./src/season/elfWalk.ts";
export { Path } from "./src/events/path.ts";
export { setThinSolids } from "./src/world/thinSolids.ts";
export { touchesSolid } from "./src/world/standingRoom.ts";
export { crowdPlaces } from "./src/season/newYear.ts";
export { signSpot, signViewLast, showSites } from "./src/season/newYear.ts";
export { thinPoles } from "./src/world/thinSolids.ts";
export { findPitch } from "./src/minigames/molkkyPitch.ts";
export { pitchGround } from "./src/minigames/molkkyGround.ts";
`);
const { f, q, props, places, season, world, keepClear } = buildWorld(M);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
const nearest = (p, list) => Math.min(...list.map((o) => far(p, o)));
const atSquare = (p) => far(p, places.square) < 32;

const TREE_R = 1.3;
const STALL_R = 1.7;
const SCULPTURE_R = 2.6;
const { trees, stalls, stand } = season;
const near = trees.filter(atSquare);
ok(near.length >= 3 && near.length <= 6, `a few trees frame the market (${near.length})`);
ok(
  near.every((t) => far(t, places.santa) > 6 + TREE_R),
  "no tree in Santa's sleigh or its reindeer",
);
ok(stalls.length >= 5, `the market has its stalls (${stalls.length})`);
ok(places.sculptures.length >= 3, `the sculptures stand (${places.sculptures.length})`);
ok(
  places.sculptures.every(([x, z]) => !q.collide(new M.WorldVector3(x, 0, z), 3.4)),
  "no sculpture stands in the ice bar or against anything else",
);
const torch = places.torch.path;
const [top, base] = [torch.at(0), places.torch.base];
const up = world.heightAt(top[0], top[1]) > world.heightAt(base[0], base[1]);
const SIGN = M.signSpot(
  places.square,
  M.showSites(places.square, (along) => torch.at(torch.total * (up ? along : 1 - along))),
);
for (const [when, xmas] of [
  ["advent", 0.75],
  ["Christmas", 1],
  ["New Year", 0.6],
]) {
  const drawn = M.signViewLast(trees, places.square, SIGN).slice(0, M.treesShown(trees.length, xmas)).filter(atSquare).length;
  ok(drawn >= (xmas === 0.6 ? 2 : near.length), `the trees frame the market in ${when} (${drawn})`);
}
ok(M.treesShown(trees.length, 0) === 0, "no Christmas trees out of season");
for (const [name, list, r] of [
  ["tree", trees, TREE_R],
  ["stall", stalls, STALL_R],
])
  ok(
    list.every((p) => nearest(p, places.sculptures) > SCULPTURE_R + r),
    `no ${name} touches a sculpture`,
  );
ok(
  near.every((t) => nearest(t, [...stalls, stand]) > STALL_R + TREE_R),
  "no tree touches a stall",
);
ok(
  trees.every(([x, z]) => !q.collide(new M.WorldVector3(x, 0, z), TREE_R + 0.5)),
  "no tree stands against a lamp, a wall or a car",
);

const cars = props.takeables().filter((t) => ["car", "van", "pickup", "mound"].includes(t.kind) && far([t.x, t.z], places.square) < M.MARKET_R);
ok(cars.length === 0, `no car is parked in the market${cars.length ? `: ids ${cars.map((c) => c.id).join(", ")}` : ""}`);
ok(!props.parkingBays.some((b) => far([b.x, b.z], places.square) < M.MARKET_R), "no parking bay is drawn in the market");

const ways = M.walkways(f);
const clearOfWays = ([x, z], r) => M.distToWalkway(ways, x, z) > M.WALKWAY_HALF_W + r;
ok(ways.length === 3, "the walkway runs along the shops and on to both lifts");
ok(
  [...trees, ...stalls, ...places.sculptures, stand].every((p) => clearOfWays(p, 1.3)),
  "no tree, stall or sculpture on the walkway",
);
const blocked = [];
for (const line of ways)
  for (let i = 1; i < line.length; i++) {
    const [a, b] = [line[i - 1], line[i]];
    const n = Math.ceil(far(a, b));
    for (let k = 0; k <= n; k++) {
      const x = a[0] + ((b[0] - a[0]) * k) / n,
        z = a[1] + ((b[1] - a[1]) * k) / n;
      if (q.obstacleNear(x, z, 1) || q.nearBuilding(x, z, 1)) blocked.push([x.toFixed(1), z.toFixed(1)]);
    }
  }
const posts = props.knockables().map((k) => [k.x, k.z]);
for (let i = 0; i + 2 < M.thinPoles.length; i += 3) posts.push([M.thinPoles[i], M.thinPoles[i + 1]]);
const onWay = posts.filter((p) => !clearOfWays(p, 0));
ok(onWay.length === 0, `no post or sign on the walkway ${onWay.map((p) => p.map((n) => n.toFixed(1))).join(" ")}`);
const own = f.roads.findIndex((r) => r.id === "r27702751");
ok(
  props.walkwayLanterns.length >= 10 && props.walkwayLanterns.every(([x, z]) => (q.nearestRoad(x, z, own)?.edge ?? 1) > 0.5),
  `the lanterns stand beside the walkway, never on a street or another path (${props.walkwayLanterns.length})`,
);
ok(blocked.length === 0, `nothing solid on the walkway ${blocked.join(" ")}`);
ok(
  M.walkwayLines.slice(0, 2).every((line) => nearest(line[0], ways[0].concat(M.walkwayLines[0])) < 0.1),
  "each part starts where another ends",
);
const queues = f.lifts.filter((l) => l.type === "gondola" || l.type === "chair_lift").map((l) => M.liftEntrySpot(l));
for (const line of M.walkwayLines) {
  const d = nearest(
    line.at(-1),
    queues.map((s) => [s.x, s.z]),
  );
  ok(d < 18, `a walkway ends at a lift's queue (${d.toFixed(1)} m)`);
}

const { elfLoop } = season;
ok(elfLoop.length > 60 && far(elfLoop[0], elfLoop.at(-1)) < 0.01, `the elves have a way all round the market (${elfLoop.length} points)`);
const steps = elfLoop
  .slice(1)
  .flatMap((b, i) => [0.25, 0.5, 0.75, 1].map((k) => [elfLoop[i][0] + (b[0] - elfLoop[i][0]) * k, elfLoop[i][1] + (b[1] - elfLoop[i][1]) * k]));
ok(
  steps.every(
    (p) => nearest(p, stalls) > STALL_R + 0.3 && nearest(p, trees) > TREE_R + 0.3 && far(p, places.santa) > 6 && nearest(p, places.sculptures) > SCULPTURE_R,
  ),
  "no elf walks through a stall, a tree, the sleigh or a sculpture",
);
ok(
  steps.every(([x, z]) => !q.collide(new M.WorldVector3(x, 0, z), 0.3)),
  "no elf walks through a bench, a fire or the ice bar",
);
ok(M.marketLoop([0, 0], (x, z) => !(z > 0 && Math.abs(x) < 3)).length === 0, "no way round when something bars it");
const bent = M.marketLoop([0, 0], (x, z) => Math.hypot(x - 12, z) > 3);
ok(bent.length > 60 && bent.every((p) => far(p, [12, 0]) > 3), "the way bends round what stands on it");

const elfLoopPath = new M.Path(elfLoop);
let [slow, backwards, turnedAway] = [0, 0, 0];
let closest = Infinity;
for (let t = 0; t < 200; t += 0.5)
  for (let i = 0; i < 4; i++) {
    const a = M.elfStep(elfLoopPath, 1.8e9 + t, i, places.square, {});
    const b = M.elfStep(elfLoopPath, 1.8e9 + t + 0.5, i, places.square, {});
    for (let j = 0; j < i; j++)
      closest = Math.min(closest, far([a.x, a.z], Object.values(M.elfStep(elfLoopPath, 1.8e9 + t, j, places.square, {})).slice(0, 2)));
    const [fx, fz] = [-Math.sin(a.yaw), -Math.cos(a.yaw)];
    if (a.walking && b.walking) {
      const pace = far([a.x, a.z], [b.x, b.z]) / 0.5;
      if (pace < M.ELF_MPS * 0.7 || pace > M.ELF_MPS * 1.05) slow++;
      if (fx * (b.x - a.x) + fz * (b.z - a.z) <= 0) backwards++;
    } else if (!a.walking && fx * (places.square[0] - a.x) + fz * (places.square[1] - a.z) <= 0) turnedAway++;
  }
ok(!slow && !backwards && !turnedAway, `the elves walk forwards at their pace and wave to the square (${slow}, ${backwards}, ${turnedAway})`);
ok(closest > 5, `no elf walks through another (${closest.toFixed(1)} m)`);

const putUp = (withStalls, withTrees) => {
  const solids = M.marketSolids(stand, withStalls ? stalls : [], withTrees ? trees : [], (x, z) => world.heightAt(x, z));
  M.setThinSolids(M.MARKET_SOLIDS, solids.list, solids.heights);
};
const stops = ([x, z], up = 0) => M.collideDyn({ x, z }, 0.3, world.heightAt(x, z) + up);
putUp(true, true);
ok(
  [stand, ...stalls, ...trees].every((p) => stops(p)),
  "every stall, tree and the fireworks hut stops who walks into it",
);
ok(![stand, ...stalls, ...trees].some((p) => stops(p, 6)), "nothing stops what flies over them");
const front = ([x, z, yaw]) => [x + Math.sin(yaw) * 1.6, z + Math.cos(yaw) * 1.6];
ok(![stand, ...stalls].some((p) => stops(front(p))), "there is room to stand in front of every counter");

const WATCHERS = 16;
const RING = { cx: places.square[0], cz: places.square[1], rIn: 9, rOut: 20 };
const solid = (x, z, r) => M.touchesSolid(world, x, z, r);
const ring = (crowd, isSolid = solid) => M.watcherPlaces(crowd, WATCHERS, RING, isSolid);
const crowdOf = (night) => {
  const r = new M.Rng(night + 1);
  return Array.from({ length: WATCHERS }, () => ({ seed: r.next() * 100 }));
};
const nights = Array.from({ length: 200 }, (_, n) => crowdOf(n));
const bare = nights.map((c) => ring(c, () => false));
const settled = nights.map((c) => ring(c));
const at = (p) => [p.x, p.z];
const inSolid = (p) => solid(p.x, p.z, 0.38);
const meets = (p, isSolid) => {
  const n = Math.ceil(far([p.fromX, p.fromZ], at(p)) / 0.25);
  return Array.from({ length: n }, (_, i) => i / n).some((k) => isSolid([p.fromX + (p.x - p.fromX) * k, p.fromZ + (p.z - p.fromZ) * k]));
};
ok(
  settled.every((night) => night.length === WATCHERS),
  "every watcher has a place",
);
ok(bare.flat().filter(inSolid).length > 300, `on an empty ring many would stand in something (${bare.flat().filter(inSolid).length} of ${bare.flat().length})`);
ok(!settled.flat().some(inSolid), `no fireworks watcher stands in a stall, a tree, a fire or the ice bar (${settled.flat().filter(inSolid).length})`);
const moved = (p, o) => far(at(p), at(o)) > 0.01;
const hemmedIn = settled.flat().filter((p, i) => moved(p, bare.flat()[i]) && !solid(bare.flat()[i].x, bare.flat()[i].z, 0.45)).length;
ok(hemmedIn < 10, `only those in something, or with no way in, move along the ring (${hemmedIn} with no way in)`);
ok(
  settled.every((night, n) => night.every((p, i) => !moved(p, bare[n][i]) || night.every((o, j) => i === j || far(at(p), at(o)) > 0.75))),
  "none of them moves into another watcher",
);
const viaStall = settled.flat().filter((p) => meets(p, (w) => stops(w))).length;
const viaSolid = settled.flat().filter((p) => meets(p, ([x, z]) => solid(x, z, 0.25))).length;
ok(viaStall === 0, `nobody walks in through a stall, a tree or the fireworks hut (${viaStall})`);
ok(viaSolid === 0, `nor through anything else (${viaSolid})`);

{
  const show = nights[0].map(({ seed }) => ({ seed }));
  const own = bare[0].find((p) => !inSolid(p));
  let asked = 0;
  let propUp = false;
  const withProp = (x, z, r) => {
    asked++;
    return solid(x, z, r) || (propUp && far([x, z], at(own)) < 0.8 + r);
  };
  const market = [];
  const frame = (k, m = market) => M.settleWatchers(show, k, WATCHERS, ...places.square, RING.rIn, RING.rOut, m, withProp);
  const spots = (k) => show.slice(0, k).map((w) => at(w.watching.place).join());
  frame(10);
  propUp = true;
  frame(10);
  ok(!show.slice(0, 10).some((w) => inSolid(w.watching.place) || withProp(...at(w.watching.place), 0.38)), "nobody stands in what the show itself puts up");
  const ten = spots(10);
  asked = 0;
  frame(10);
  ok(asked === 0 && spots(10).join() === ten.join(), "their places are worked out once");
  frame(WATCHERS);
  ok(spots(10).join() === ten.join() && !show.some((w) => inSolid(w.watching.place)), "those who join later leave the others where they stand");
  const crowds = nights.map((c) => c.map(({ seed }) => ({ seed })));
  const settle = (crowd, k) => M.settleWatchers(crowd, k, WATCHERS, ...places.square, RING.rIn, RING.rOut, market, solid);
  for (const crowd of crowds) for (const k of [10, 10, WATCHERS]) settle(crowd, k);
  ok(
    crowds.every((c) => c.slice(10).every((w) => c.slice(0, 10).every((o) => far(at(w.watching.place), at(o.watching.place)) > 0.75))),
    "nor stand inside them",
  );
  frame(10);
  asked = 0;
  frame(WATCHERS);
  ok(asked === 0, "and keep their own place when they come back");
  frame(WATCHERS, [1]);
  ok(asked > 0, "all are placed again when the market changes");
}

for (const [when, withStalls, withTrees] of [
  ["with the market up", true, true],
  ["with the stalls put away", false, true],
]) {
  putUp(withStalls, withTrees);
  const crowd = M.crowdPlaces(places.square, solid);
  ok(crowd.length === 30 && !crowd.some(inSolid), `nobody in the New Year crowd stands in a fire, the ice bar or a tree ${when}`);
}
putUp(false, false);
ok(stops(stand) && ![...stalls, ...trees].some((p) => stops(p)), "stalls and trees that are put away stop nobody");

const [hutX, hutZ, hutYaw] = stand;
const clerk = M.clerkPlace(hutX, 0, hutZ, hutYaw);
const [toSquareX, toSquareZ] = [Math.sin(hutYaw), Math.cos(hutYaw)];
const hut = new M.RocketHut().group;
hut.position.set(hutX, 0, hutZ);
hut.rotation.y = hutYaw;
hut.updateMatrixWorld(true);
const CLERK_R = 0.35;
ok(far([clerk.x, clerk.z], stand) + CLERK_R < Math.min(M.HUT_HALF_D, M.HUT_HALF_W), "the rocket seller stands inside the hut");
ok(-Math.sin(clerk.yaw) * toSquareX - Math.cos(clerk.yaw) * toSquareZ > 0.99, "the rocket seller faces the square");
const face = new M.WorldVector3(clerk.x, clerk.y + 1.6, clerk.z);
const seesClerk = (ahead, aside) => {
  const eye = new M.WorldVector3(hutX + toSquareX * ahead + toSquareZ * aside, 1.6, hutZ + toSquareZ * ahead - toSquareX * aside);
  const way = face.clone().sub(eye);
  const ray = new M.Raycaster(eye, way.clone().normalize(), 0, way.length() - 0.15);
  return ray.intersectObject(hut, true).length === 0;
};
for (const [ahead, aside] of [
  [1.4, 0],
  [2, 1.2],
  [2, -1.2],
  [12, 0],
])
  ok(seesClerk(ahead, aside), `the rocket seller is seen from ${ahead} m in front and ${aside} m aside`);
ok(!seesClerk(-3, 0), "the back wall hides the rocket seller");

const jobs = M.crimeSpots(world).driveways;
ok(jobs.length >= 10, `there is snow to shovel (${jobs.length})`);
ok(
  jobs.every((d) => !keepClear.hit(d.x, d.z, 1.7) && !q.isOnRoad(d.x, d.z) && clearOfWays([d.x, d.z], 1.7)),
  "no heap to shovel in front of a door, on a road or on the walkway",
);

const { crowd, door } = places.karaoke;
ok(
  !q.isOnRoad(...crowd) && f.venues.every((v) => far(crowd, v.door) > 5) && far(crowd, door) < 11,
  "the karaoke crowd stands beside the bar, off every doorway and the lane",
);
ok(nearest(crowd, trees) > 3.5, "no tree in the karaoke crowd");

const pitch = M.findPitch(M.pitchGround(world, false), ...places.square);
ok(pitch && far([pitch.x, pitch.z], places.square) > M.MARKET_R, "the mölkky pitch stays out of the market");

process.exit(bad ? 1 : 0);

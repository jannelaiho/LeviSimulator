import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Actors } from "./src/events/actors.ts";
export { crowdPlaces } from "./src/season/newYear.ts";
export { bannerSpot, doorFront } from "./src/events/places.ts";
export { MARKET_SOLIDS, marketSolids } from "./src/season/marketSolids.ts";
export { setThinSolids } from "./src/world/thinSolids.ts";
export { touchesSolid } from "./src/world/standingRoom.ts";
export { Frustum } from "three";
`);
const { places, season, world } = buildWorld(M);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const far = (a, b) => Math.hypot(a.x - b.x, a.z - b.z);
const solid = (x, z, r) => M.touchesSolid(world, x, z, r);
const [cx, cz] = places.square;
const DT = 1 / 30;

const put = M.marketSolids(season.stand, season.stalls, season.trees, (x, z) => world.heightAt(x, z));
M.setThinSolids(M.MARKET_SOLIDS, put.list, put.heights);

const drawn = [];
const seesAll = { intersectsSphere: () => true };
const ctx = {
  world,
  batch: { add: (x, _y, z) => drawn.push({ x, z }) },
  cam: { x: cx, y: 0, z: cz },
  frustum: seesAll,
  bodies: [],
  dt: DT,
  time: 0,
  px: cx + 3,
  pz: cz + 5,
};
const frame = (actors) => {
  ctx.bodies.length = drawn.length = 0;
  ctx.time += DT;
  actors.draw(ctx);
};

{
  const actors = new M.Actors();
  const crowd = M.crowdPlaces(places.square, solid);
  ok(!crowd.some((p, i) => crowd.some((o, j) => j < i && far(p, o) < 0.75)), "the New Year crowd stands apart");
  actors.begin();
  crowd.forEach(({ x, z }, i) => actors.set(actors.get(`ny:${i}`, "street", "tourist"), x, 0, z, i, "cheer"));
  actors.end();
  frame(actors);
  actors.begin();
  actors.end();
  let [inside, touching, onPlayer, steps] = [0, 0, 0, 0];
  for (let t = 0; t < 20; t += DT) {
    frame(actors);
    steps += drawn.length;
    inside += drawn.filter((p) => solid(p.x, p.z, 0.2)).length;
    onPlayer += drawn.filter((p) => far(p, { x: ctx.px, z: ctx.pz }) < 0.5).length;
    touching += drawn.filter((p, i) => drawn.some((o, j) => j < i && far(p, o) < 0.4)).length;
  }
  const went = drawn.filter((p, i) => far(p, crowd[i]) > 8).length;
  ok(steps >= crowd.length * 590, `the whole New Year crowd is there while it leaves (${steps})`);
  ok(inside === 0, `nobody who leaves walks into a tree, a stall or a fire (${inside} of ${steps} steps)`);
  ok(touching < steps * 0.001, `nor through each other (${touching})`);
  ok(onPlayer === 0, `nor through the player (${onPlayer})`);
  ok(went > crowd.length * 0.8, `and they do get away (${went} of ${crowd.length})`);

  const [one] = actors.map.values();
  let reads = 0;
  let { x } = one;
  Object.defineProperty(one, "x", { get: () => (reads++, x), set: (v) => (x = v), configurable: true });
  const readsOf = (frames) => {
    reads = 0;
    for (const a of actors.map.values()) a.looks = 0;
    for (let i = 0; i < frames; i++) frame(actors);
    return reads;
  };
  const usual = readsOf(12);
  ctx.dt = 0;
  for (let i = 0; i < 500; i++) {
    ctx.bodies.length = drawn.length = 0;
    actors.draw(ctx);
  }
  ctx.dt = DT;
  const after = readsOf(12);
  Object.defineProperty(one, "x", { value: x, writable: true, configurable: true });
  ok(after < usual * 2, `a paused game piles nobody up (${usual} looks at one person before, ${after} after)`);

  for (let t = 0; t < 45; t += DT) {
    frame(actors);
    ctx.px = one.x + 6;
    ctx.pz = one.z;
  }
  ok(drawn.length > 0 && drawn.every((p) => far(p, { x: ctx.px, z: ctx.pz }) < 47), `nobody vanishes beside the player after a minute (${drawn.length})`);
  ctx.px = cx + 200;
  for (let t = 0; t < 60; t += DT) frame(actors);
  ok(drawn.length === 0, `and they too are gone in time (${drawn.length})`);
}

{
  const v = places.foam;
  const at = M.bannerSpot(v, (x, z) => world.isOnRoad(x, z), solid);
  const [ox, oz] = M.doorFront(v, 1);
  const line = [-3, -2, -1, 0, 1, 2, 3].map((o) => [at[0] + (ox - v.door[0]) * o, at[1] + (oz - v.door[1]) * o]);
  ok(!line.some(([x, z]) => solid(x, z, 0.4)), "the foam party's banner hangs clear of the season's trees");
  ok(!world.isOnRoad(...line[0]) && !world.isOnRoad(...line[6]), "with its posts off the road");
  ok(
    M.bannerSpot(
      v,
      () => false,
      () => true,
    ) !== null,
    "and it hangs even when nowhere is clear",
  );
}

{
  const actors = new M.Actors();
  const cam = { ...ctx.cam };
  actors.begin();
  for (const [key, x] of [
    ["inside", cx + 0.4],
    ["near", cx + 2],
  ])
    actors.set(actors.get(key, "street", "tourist"), x, 0, cz, 0, "cheer");
  actors.end();
  Object.assign(ctx.cam, { x: cx, y: 1.7, z: cz });
  frame(actors);
  ok(drawn.length === 1 && ctx.bodies.length === 2, `somebody the camera is inside of is not drawn, but still stands there (${drawn.length} drawn)`);
  const player = { px: ctx.px, pz: ctx.pz };
  Object.assign(ctx, { px: cx - 0.2, pz: cz });
  frame(actors);
  ok(drawn.length === 2, "seen with the player's own eyes, somebody that close is still there");
  Object.assign(ctx, player);
  actors.get("inside", "street", "tourist").act = "hurt";
  frame(actors);
  ok(drawn.length === 2, "and so is somebody lying below the camera");
  actors.get("inside", "street", "tourist").act = "cheer";
  ctx.cam.y = 6;
  frame(actors);
  ok(drawn.length === 2, "a camera high above them sees both");
  Object.assign(ctx.cam, cam);
}

{
  const actors = new M.Actors();
  const by = { solid, heightAt: () => 0, market: put.list, dt: DT };
  const [x, z] = season.trees[0];
  const show = (act, given = () => [x, z]) => {
    actors.begin();
    const all = Array.from({ length: 6 }, (_, i) => {
      const a = actors.get(`d${i}`, "street", "partier");
      actors.setClear(a, ...given(i), 0, act, act === "walk" ? 1.3 : 0, by);
      return a;
    });
    actors.end();
    return all;
  };
  let all = [];
  for (let i = 0; i < 4; i++) all = show("dance");
  ok(!all.some((a) => solid(a.x, a.z, 0.4)), "nobody dances in the tree they were given as their place");
  ok(!all.some((a, i) => all.some((b, j) => j < i && far(a, b) < 0.75)), "and six with the same place stand apart");
  ok(
    all.every((a) => far(a, { x, z }) < 4.1),
    "close to it",
  );
  all[0].fight = {};
  const y = all[0].y;
  actors.begin();
  for (let i = 0; i < 5; i++) actors.setClear(all[0], x, z, 0, "dance", 0, by, 0.35);
  ok(all[0].y === y, "somebody in a fight does not sink into the foam");
  all[0].fight = null;
  const before = all.map((a) => ({ x: a.x, z: a.z }));
  show("dance");
  ok(
    all.every((a, i) => far(a, before[i]) < 1e-9),
    "they stay where they are",
  );
  let step = 0;
  for (let i = 0; i < 150; i++) {
    const was = all.map((a) => ({ x: a.x, z: a.z }));
    show("walk");
    step = Math.max(step, ...all.map((a, k) => far(a, was[k])));
  }
  ok(step < 0.05 && all.every((a) => far(a, { x, z }) < 1e-6), `they walk back to their way without a jump (${step.toFixed(3)} m a frame)`);
  let slid = 0;
  for (let i = 0; i < 150; i++) {
    const was = all.map((a) => ({ x: a.x, z: a.z }));
    show("dance");
    slid += all.filter((a, k) => a.act !== "walk" && far(a, was[k]) > 0.045).length;
  }
  ok(slid === 0 && all.every((a) => a.act === "dance" && !solid(a.x, a.z, 0.4)), `they walk to their spot and then dance (${slid} slides)`);
}

process.exit(bad ? 1 : 0);

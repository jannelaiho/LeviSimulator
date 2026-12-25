import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld, buildWorld } from "./helpers/world.mjs";

installBrowserStubs();
const M = await bundleWorld(`
export { Actors } from "./src/events/actors.ts";
export { crowdPlaces } from "./src/season/newYear.ts";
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
}

process.exit(bad ? 1 : 0);

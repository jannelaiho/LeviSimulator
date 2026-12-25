import { strict as assert } from "node:assert";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { installBeasts } from "./helpers/beasts.mjs";
import fs from "node:fs";

installBrowserStubs();
const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: `
export { Reindeer } from "./src/npc/reindeer.ts";
export { bendInto, followBend, teamBend } from "./src/npc/beast/bend.ts";
export { newBeastPose } from "./src/npc/beast/pose.ts";
export { ToursGlue } from "../places/levi/content/tours/index.ts";
export { ReindeerRide } from "./src/player/reindeerRide.ts";
export { dogTurn, turnNear } from "./src/huskyrun/sim.ts";
export { Path } from "./src/events/path.ts";
export { BEASTS } from "./src/npc/beast/list.ts";
export { installBeast } from "./src/npc/beast/data.ts";
`,
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBeasts(M);

const DT = 1 / 60;
const features = JSON.parse(fs.readFileSync(root + "public/world/features.json", "utf8"));
const world = { features, heightAt: () => 0, isOnRoad: () => false, collide: () => false, pisteAt: () => null };
const apart = (a, b) => Math.abs(Math.atan2(Math.sin(a - b), Math.cos(a - b)));

const herd = new M.Reindeer(world, 7);
const far = { dt: DT, px: 1e6, pz: 1e6, bodies: [], obstacles: [] };
herd.placeHerd(0, 9e5, 9e5, 6);
herd.herdX[0] = herd.herdZ[0] = 9e5;
let turned = 0,
  jump = 0,
  lay = 0,
  slid = 0,
  walked = 0;
for (let i = 0; i < 60 * 90; i++) {
  far.bodies.length = far.obstacles.length = 0;
  for (const d of herd.deer) {
    if (!d.active) continue;
    const { yaw, v } = d;
    herd.stepDeer(far, d);
    turned = Math.max(turned, apart(d.yaw, yaw) / DT);
    jump = Math.max(jump, Math.abs(d.v - v) / DT);
    walked = Math.max(walked, d.v);
    lay = Math.max(lay, d.rest);
    if (d.rest > 0.16) slid = Math.max(slid, d.v);
  }
}
assert.ok(walked > 0.4, "the herd still wanders");
assert.ok(turned < 1.2, `a grazing reindeer walks round into its turn (${turned.toFixed(2)} rad/s)`);
assert.ok(jump < 1, `and eases into its walk (${jump.toFixed(2)} m/s2)`);

assert.equal(lay, 1, "some of a resting herd lie down");
assert.ok(slid < 0.05, `and none of them moves while it lies (${slid.toFixed(2)} m/s)`);

const d = herd.deer[0];
const put = (rest) => Object.assign(d, { yaw: 0, face: 0, v: 0, x: 9e5, z: 9e5, spookT: 0, walking: false, graze: 0, t: 99, lying: rest > 0, rest });
const near = (m, seconds) => {
  const c = { ...far, px: d.x, pz: d.z - m };
  let dipped = 0;
  for (let i = 0; i < seconds * 60; i++) {
    herd.stepDeer(c, d);
    if (d.rest > 0.1) dipped = Math.max(dipped, d.graze);
  }
  return dipped;
};
put(0);
herd.spook(d, 4);
near(3, 1);
assert.ok(d.v > 6, `a frightened one is at full speed within a second (${d.v.toFixed(1)})`);
assert.ok(d.z > 9e5 + 1, "and gets away from what frightened it");
put(1);
herd.spook(d, 4);
near(3, 1.5);
assert.ok(d.rest === 0 && d.v > 5 && d.z > 9e5 + 1, "one that lies leaps up and gets away as well");
put(1);
near(20, 3);
assert.equal(d.rest, 1, "a resting one minds nobody far away");
const dipped = near(7, 3);
assert.equal(d.rest, 0, "but gets up when somebody comes close");
assert.ok(dipped < 0.01, `without its head in the snow while it rises (${dipped.toFixed(2)})`);

const road = new M.Reindeer({ ...world, isOnRoad: () => true }, 7);
road.placeHerd(0, 9e5, 9e5, 30);
assert.ok(
  road.deer.every((q) => !q.lying),
  "none lies on a road",
);

const beast = { yaw: 0 };
const bend = (rate, seconds) => {
  let b = 0;
  for (let i = 0; i < seconds * 60; i++) {
    beast.yaw += rate * DT;
    b = M.followBend(beast, DT);
  }
  return b;
};
assert.equal(bend(0, 1), 0, "an animal going straight is straight");
assert.ok(bend(1, 1) > 0.5 && bend(-1, 2) < -0.5, "it bends to the side it turns to");
assert.ok(Math.abs(bend(0, 2)) < 0.01, "and straightens after the turn");
beast.yaw += 2;
assert.ok(Math.abs(M.followBend(beast, DT)) < 0.01, "one that is moved elsewhere does not twist");
assert.equal(M.followBend(beast, 0), M.followBend(beast, 0), "a paused game holds the pose");

const paddock = { sites: { reindeer: { paddock: { x: 0, z: 0 } } } };
const fed = {
  x: 0,
  z: 0,
  yaw: 0,
  faced: 0,
  bend: 1,
  v: 0,
  phase: 0,
  graze: 0,
  tx: 0,
  tz: 0,
  t: 9,
  fed: true,
  spook: 0,
  eatT: 6,
  lying: false,
  rest: 0,
  scale: 1,
};
const visitor = { player: { x: 2, z: 0, vx: 0, vz: 0, mode: "walk" } };
for (let i = 0; i < 120; i++) M.ToursGlue.prototype.moveDeer.call(paddock, [fed], DT, visitor, null);
assert.ok(Math.abs(fed.bend) < 0.01, "a farm reindeer straightens its neck while it eats");

const farm = Object.assign(Object.create(M.ToursGlue.prototype), { ...paddock, herd: [], boarders: [] });
const resident = (x, z, more = {}) => ({ ...fed, x, z, tx: x, tz: z, eatT: 0, bend: 0, t: 0, ...more });
const away = { player: { x: 60, z: 0, vx: 0, vz: 0, mode: "walk" } };
const run = (seconds, who, tour = null, each = () => {}) => {
  for (let i = 0; i < seconds * 60; i++) {
    farm.moveDeer(farm.herd, DT, who, tour);
    farm.herd.forEach(each);
  }
};
farm.herd.push(...[0, 1, 2, 3, 4].map((k) => resident(k * 3 - 6, 0)));
let mostLying = 0,
  crept = 0,
  buried = 0,
  rises = 0;
run(300, away, null, (q) => {
  if (q.wasDown && q.rest === 0) rises++;
  q.wasDown = q.rest > 0;
  mostLying = Math.max(mostLying, farm.herd.filter((o) => o.rest === 1).length);
  if (q.rest > 0.16) crept = Math.max(crept, q.v);
  if (q.rest > 0.1) buried = Math.max(buried, q.graze);
});
assert.ok(mostLying >= 1, "some of the farm's reindeer lie down when they are left alone");
assert.ok(rises > 0, "and get up again by themselves");
assert.ok(mostLying <= 3, "but never all of them at once");
assert.ok(crept < 0.05, `none of them moves while it lies (${crept.toFixed(2)} m/s)`);
assert.ok(buried < 0.25, `or lies down with its head in the snow (${buried.toFixed(2)})`);

const lie = () => farm.herd.forEach((q, k) => Object.assign(q, resident(k * 3 - 6, 0, { lying: true, rest: 1, t: 90, fed: k === 0 })));
const lichen = { kind: "reindeer", phase: "farm", lichen: 4 };
const byTheFence = { player: { x: 0, z: 9, vx: 0, vz: 0, mode: "walk" } };
lie();
run(3, byTheFence);
assert.ok(
  farm.herd.every((q) => q.rest === 1),
  "resting ones mind nobody standing at the fence",
);
run(2, byTheFence, lichen);
assert.ok(
  farm.herd.every((q) => q.rest === 0),
  "all of them get up for lichen, the fed one too",
);
run(20, byTheFence, lichen);
assert.ok(
  farm.herd.every((q) => q.rest === 0),
  "and stay up while there is some",
);

lie();
const ride = Object.assign(Object.create(M.ReindeerRide.prototype), {
  o: { npcs: { rideDeer: { mountable: () => null } }, tours: { feeding: false, herd: farm.herd, boarders: [] } },
});
assert.equal(ride.find(0, 1), null, "nobody mounts a reindeer that lies");
run(2, { player: { x: 0, z: 1, vx: 0, vz: 0, mode: "walk" } });
assert.equal(farm.herd[2].rest, 0, "it gets up for somebody who walks up to it");
assert.equal(ride.find(farm.herd[2].x, farm.herd[2].z + 1)?.ref, farm.herd[2], "and can then be ridden");
lie();
run(1.5, { player: { x: 0, z: 2, vx: 0, vz: -4, mode: "walk" } });
assert.ok(farm.herd[2].rest === 0 && farm.herd[2].v > 1, "a frightened one leaps up and runs");

const bendOf = (pts, dist, v = 6) => M.teamBend(M.dogTurn(new M.Path(pts), 0, dist, 0), v);
const straight = [
  [0, 0],
  [0, -200],
];
const round = (side) =>
  Array.from({ length: 80 }, (_, k) => {
    const a = (k * 2) / 15;
    return [side * 15 * (Math.cos(a) - 1), -15 * Math.sin(a)];
  });
assert.ok(Math.abs(bendOf(straight, 50)) < 1e-6, "a dog team on a straight road is straight");
assert.ok(bendOf(round(1), 60) > 0.2 && bendOf(round(-1), 60) < -0.2, "and bends to the side the road turns to");
assert.equal(Math.abs(bendOf(round(1), 60, 0)), 0, "but not while it stands");
const turnsAt = Array.from({ length: 340 }, (_, d) => d).find((d) => Math.abs(M.turnNear(new M.Path(straight), 0, d)) < 0.5);
assert.equal(bendOf(straight, turnsAt), 1, "it bends to the left round the curve where it turns back");

const p = M.bendInto(M.newBeastPose(), 1);
assert.ok(p.neckYaw > p.chestYaw && p.chestYaw > 0, "the neck leads and the chest follows");
console.log("deer-turn-unit: ok");

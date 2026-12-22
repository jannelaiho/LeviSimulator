import { planRoute } from "./e2e/helpers/route.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const samples = (from, points) =>
  points.flatMap(([x, z], i) => {
    const [fx, fz] = i ? points[i - 1] : from;
    return Array.from({ length: 21 }, (_, k) => [fx + ((x - fx) * k) / 20, fz + ((z - fz) * k) / 20]);
  });
const length = (from, points) => points.reduce((sum, [x, z], i) => sum + Math.hypot(x - (points[i - 1] ?? from)[0], z - (points[i - 1] ?? from)[1]), 0);
const from = [3.2, -7.7];

const clear = planRoute({ from, to: [23.2, -7.7], free: () => true });
ok(clear.short === 0 && Math.abs(length(from, clear.points) - 20) < 0.5, "open ground: straight to the goal");
ok(clear.points.at(-1)[0] === 23.2 && clear.points.at(-1)[1] === -7.7, "the last point is the goal itself");

const wall = (x, z) => !(Math.abs(x - 13) < 1 && z > -30 && z < 5);
const round = planRoute({ from, to: [23.2, -7.7], free: wall });
ok(
  round.short === 0 && samples(from, round.points).every(([x, z]) => wall(x, z) || Math.abs(Math.abs(x - 13) - 1) < 0.1),
  "a wall: goes round it, never through",
);
ok(length(from, round.points) < 40, `and takes the near end (${length(from, round.points).toFixed(1)} m)`);

const queue = [0, 1, 2, 3].map((i) => [16 + i * 0.7, -7.7]);
const nobody = (x, z) => !queue.some(([px, pz]) => Math.hypot(px - x, pz - z) < 0.9);
const door = planRoute({ from, to: [20, -7.7], free: nobody, cell: 0.6, stop: 1.4 });
ok(
  door.short === 0 && samples(from, door.points.slice(0, -1)).every(([x, z]) => queue.every(([px, pz]) => Math.hypot(px - x, pz - z) > 0.7)),
  "a queue at a door: walks beside it",
);

const solid = (x) => x < 20;
const shut = planRoute({ from, to: [23, -7.7], free: solid, stop: 1.2, pad: 10 });
ok(shut.short > 1.2 && shut.short < 5 && shut.points.at(-1)[0] < 20, "a goal nobody can reach: stops at the nearest place and says how far off it is");
ok(planRoute({ from, to: [22, -7.7], free: solid, stop: 4 }).short === 0, "a door in a wall counts as reached from in front of it");
ok(planRoute({ from, to: [23, -7.7], free: () => false }).points === null, "a walled-in player gets no route");
ok(planRoute({ from, to: [3.5, -7.7], free: () => false }).points.length === 1, "a player already there has one step to go");
let far = "";
try {
  planRoute({ from, to: [9000, 9000], free: () => true });
} catch (e) {
  far = e.message;
}
ok(/too far/.test(far), "a goal across the map is refused in words");
// play.mjs sends the planner to the page as text
ok(
  JSON.stringify(new Function(`return ${planRoute}`)()({ from, to: [23.2, -7.7], free: wall })) === JSON.stringify(round),
  "the planner works from its source alone",
);

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

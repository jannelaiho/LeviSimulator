import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/npc/beast/apart.ts"; export { Surroundings } from "./src/npc/steerClear.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
});
const { deerOverlap, giveWay, PUSH, Surroundings } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const deer = (x, z, yaw = 0) => ({ x, z, yaw, scale: 1 });
const open = { collide: () => false };
{
  check(!deerOverlap(deer(0, 0), deer(0.7, 0)), "reindeer side by side do not touch");
  check(deerOverlap(deer(0, 0), deer(0, 1.4)), "one with its head in another's back does");
  const a = deer(0, 0),
    b = deer(0.2, 0.3, 0.8);
  let steps = 0;
  for (; steps < 200 && deerOverlap(a, b); steps++) giveWay(open, b, PUSH.x, PUSH.z, 0.05);
  check(steps < 60, `it is out of the other in ${steps} small steps`);
  const wall = { collide: (p, r) => (p.x > 1 - r ? ((p.x = 1 - r), true) : false) };
  const c = deer(0.5, 0);
  giveWay(wall, c, 1, 0, 0.1);
  check(c.x <= 0.55 + 1e-9, "and never pushed into a wall");
}

const person = (x, z, over = {}) => ({ x, y: 0, z, yaw: 0, r: 0.35, moving: 0, ...over });
const look = (me, others, walkers = 0, wide = 0) => {
  const s = new Surroundings();
  s.clear();
  others.forEach((o, i) => s.add(o, i < walkers));
  s.done();
  return s.aside(me, 0, 0, 0, -1, wide, 0, 9);
};
{
  const me = person(0, 0, { moving: 1.3 });
  check(look(me, []) === 0 && look(me, [person(0, 1.5)]) === 0, "nobody ahead, no step aside");
  check(look(me, [person(0, -5)]) === 0, "nor for somebody far ahead");
  const round = look(me, [person(0, -2)]);
  check(round > 0.7 && round < 1.2, `somebody in the way is passed on the right (${round.toFixed(2)} m)`);
  check(look(me, [person(0.3, -2)]) < 0, "or on the left when that is nearer");
  const both = look(me, [person(0, -2), person(0.9, -2)]);
  check(both < 0, "a gap too narrow to walk through is not taken");
  check(look(me, [person(0, -2, { moving: 1.3 })], 1) === 0, "somebody walking on at the same speed is not overtaken");
  const friends = [me];
  me.friends = friends;
  check(look(me, [person(0, -2, { friends })]) === 0, "one's own company is not in the way");
}

if (failures) process.exit(1);
console.log("ALL OK");

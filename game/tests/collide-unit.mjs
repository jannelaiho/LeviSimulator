import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { WorldQueries } from "./src/world/queries.ts"; export { RoadDeck } from "./src/world/roadDeck.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { WorldQueries, RoadDeck } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let seed = 5;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;

const HOUSE = {
  id: "h",
  kind: "house",
  points: [
    [20, 20],
    [34, 20],
    [34, 27],
    [27, 27],
    [27, 34],
    [20, 34],
  ],
};
const OTHER = {
  id: "o",
  kind: "house",
  points: [
    [-60, 70],
    [-50, 70],
    [-50, 76],
    [-60, 76],
  ],
};
const world = () => {
  const q = new WorldQueries({ buildings: [OTHER, HOUSE], roads: [], pistes: [], lifts: [], venues: [], lakes: [], spawns: [] }, 200);
  q.groundAt = () => 0;
  return q;
};
const BOX = { x: -20, z: 8, hw: 6, hd: 6, yaw: Math.PI / 4 };
const POST = { x: 3, z: -5, r: 0.5 };
const boxGap = (x, z) => {
  const c = Math.cos(BOX.yaw),
    s = Math.sin(BOX.yaw);
  const rx = x - BOX.x,
    rz = z - BOX.z;
  return Math.hypot(Math.max(0, Math.abs(rx * c - rz * s) - BOX.hw), Math.max(0, Math.abs(rx * s + rz * c) - BOX.hd));
};
const inHouse = (x, z) => x > 20 && z > 20 && ((x < 34 && z < 27) || (x < 27 && z < 34));
const toEdge = (x, z) => {
  let d = Infinity;
  HOUSE.points.forEach(([ax, az], i) => {
    const [bx, bz] = HOUSE.points[(i + 1) % HOUSE.points.length];
    const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
    d = Math.min(d, Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t));
  });
  return d;
};
const gap = (x, z) => Math.min(boxGap(x, z), Math.max(0, Math.hypot(x - POST.x, z - POST.z) - POST.r), inHouse(x, z) ? 0 : toEdge(x, z));

{
  const q = world();
  q.addCircle(POST.x, POST.z, POST.r);
  q.addBox(BOX.x, BOX.z, BOX.hw, BOX.hd, BOX.yaw);
  let hits = 0,
    wrong = 0,
    inside = 0;
  for (let i = 0; i < 60000; i++) {
    const pos = { x: -30 + rnd() * 70, y: 0, z: -12 + rnd() * 52 };
    const r = [0.3, 0.45, 1.5][i % 3];
    const far = gap(pos.x, pos.z);
    if (Math.abs(far - r) < 1e-6) continue;
    const hit = q.collide(pos, r);
    if (hit) hits++;
    if (hit !== far < r) wrong++;
    if (hit && gap(pos.x, pos.z) < r - 1e-6) inside++;
  }
  ok(hits > 3000 && wrong === 0, `a wall, a post and a house stop exactly those within reach (${hits} hits, ${wrong} wrong)`);
  ok(inside === 0, `everybody stopped ends up clear of them (${inside} not)`);
}

{
  const q = world();
  q.addCircle(-40, -40, 1);
  q.addBox(0, 0, 1, 1, 0);
  const at = (x, z) => q.collide({ x, y: 0, z }, 0.4);
  ok(at(1.2, 0), "a solid thing stops people");
  q.moveObstacle(1, 60, 30);
  ok(!at(1.2, 0) && at(61.2, 30), "moved, it stops them at its new place only");
  const o = q.obstacleAt(1);
  const [hw, hd] = [o.hw, o.hd];
  o.hw = o.hd = -100;
  ok(!at(61.2, 30), "taken away, it stops nobody");
  o.hw = hw;
  o.hd = hd;
  ok(at(61.2, 30), "put back, it stops them again");
  q.dropObstacle(1);
  ok(!at(61.2, 30), "dropped, it is gone");
}

{
  const q = world();
  q.addCircle(-40, -40, 1);
  q.addBox(0, 0, 2, 0.5, 0.4, 1.2);
  q.addCircle(-9, 4, 0.4, 0.8);
  q.addCircle(9, 4, 2);
  q.addTop(-15, 0, 1, 1, 0, 2);
  const out = [];
  const found = (x, z, r) => out.slice(0, q.climbShapes(x, z, r, out)).map((s) => (s.poly ? "house" : s.h));
  ok(found(1, 0, 0).join() === "1.2" && found(-9, 4, 0).join() === "0.8" && found(-15, 0, 0).join() === "2", "tops to stand on are found");
  ok(found(-9, 5.5, 0).length === 0 && found(-9, 5.5, 1.5).join() === "0.8", "a top is found within reach");
  ok(found(9, 4, 0).length === 0, "a tree's crown is no top");
  ok(
    found(25, 25, 0).join() === "house" && found(19, 25, 0).length === 0 && found(19, 25, 1.5).join() === "house",
    "a house is found over it and within reach",
  );
  q.moveObstacle(1, 60, 30);
  ok(found(1, 0, 0).length === 0 && found(60, 30, 0).join() === "1.2", "a moved top is found at its new place only");
}

{
  const deck = new RoadDeck(200);
  const roads = Array.from({ length: 60 }, () => [
    rnd() * 380 - 190,
    rnd() * 380 - 190,
    rnd() * 380 - 190,
    rnd() * 380 - 190,
    1 + rnd() * 4,
    0.02 + rnd() * 0.1,
  ]);
  for (const r of roads) deck.segment(...r);
  const slow = (x, z) => {
    let top = 0;
    for (const [ax, az, bx, bz, hw, lift] of roads) {
      const t = Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (z - az) * (bz - az)) / ((bx - ax) ** 2 + (bz - az) ** 2)));
      const e = Math.hypot(x - ax - (bx - ax) * t, z - az - (bz - az) * t) - hw;
      if (e < 0.15) top = Math.max(top, e <= -0.15 ? lift : (lift * (0.15 - e)) / 0.3);
    }
    return top;
  };
  let wrong = 0,
    on = 0;
  for (let i = 0; i < 20000; i++) {
    const x = rnd() * 400 - 200,
      z = rnd() * 400 - 200;
    const h = deck.at(x, z);
    if (h > 0) on++;
    if (Math.abs(h - slow(x, z)) > 1e-9) wrong++;
  }
  ok(on > 2000 && wrong === 0, `the height of a cleared road is the highest of the roads there (${on} on a road, ${wrong} wrong)`);
}

process.exit(bad ? 1 : 0);

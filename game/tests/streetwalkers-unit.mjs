import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { Pedestrians } from "./src/npc/pedestrians.ts"; export { Vehicles } from "./src/npc/vehicles.ts"; export { RoadNet } from "./src/npc/roads.ts"; export { TeamWay } from "./src/npc/teamWay.ts"; export { Rng } from "./src/npc/rng.ts"; export { FreshPick, ambientLine } from "./src/npc/talk.ts"; export * as THREE from "three";`,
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
const noop = () => {};
globalThis.window = globalThis;
globalThis.document = { createElement: () => ({ style: {}, getContext: () => null }), addEventListener: noop, documentElement: { classList: { add: noop } } };
globalThis.localStorage = { getItem: () => null, setItem: noop };
globalThis.location = { search: "", href: "http://localhost/" };
globalThis.addEventListener = noop;
globalThis.matchMedia = () => ({ matches: false });
Object.defineProperty(globalThis, "navigator", { value: { userAgent: "node", maxTouchPoints: 0 }, configurable: true });
globalThis.screen = { width: 1920, height: 1080 };

const { Pedestrians, Vehicles, RoadNet, Rng, TeamWay, FreshPick, ambientLine, THREE } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const X = -1450,
  Z = -1800;
/** Boxes as [x0, z0, x1, z1]; a point inside is pushed out through the nearest side, as the game does. */
function makeWorld({ boxes = [], venues = [], roads }) {
  return {
    heightAt: () => 0,
    isOnRoad: () => true,
    collide(p, r) {
      for (const [x0, z0, x1, z1] of boxes) {
        const l = p.x - x0 + r,
          rt = x1 + r - p.x,
          t = p.z - z0 + r,
          b = z1 + r - p.z;
        if (l <= 0 || rt <= 0 || t <= 0 || b <= 0) continue;
        const m = Math.min(l, rt, t, b);
        if (m === l) p.x = x0 - r;
        else if (m === rt) p.x = x1 + r;
        else if (m === t) p.z = z0 - r;
        else p.z = z1 + r;
        return true;
      }
      return false;
    },
    features: { roads, venues, buildings: [], pistes: [], areas: [], lifts: [], busStops: [] },
  };
}
const cam = new THREE.PerspectiveCamera(60, 1.6, 0.1, 1000);
const ctx = (over = {}) => ({
  dt: 0.05,
  time: 0,
  hour: 12,
  px: X + 300,
  py: 0,
  pz: Z,
  pyaw: 0,
  pmode: "walk",
  cam: new THREE.Vector3(X + 300, 2, Z),
  frustum: new THREE.Frustum().setFromProjectionMatrix(cam.projectionMatrix),
  bodies: [],
  obstacles: [],
  budget: 1,
  fill: false,
  say: noop,
  ...over,
});
const street = {
  id: "s",
  kind: "street",
  width: 6,
  points: [
    [X - 100, Z],
    [X, Z],
    [X + 100, Z],
  ],
};
const bar = { id: "v900", name: "Bar", kind: "bar", x: X, z: Z + 30, door: [X, Z + 14] };

{
  const DT = 0.05;
  const scene = (put) => {
    const p = new Pedestrians(makeWorld({ roads: [street], venues: [] }), 3);
    p.team = new TeamWay();
    const c = ctx({ budget: 0, px: X + 60, cam: new THREE.Vector3(X + 60, 2, Z) });
    p.update(c);
    const ped = p.adopt(X, Z, 0, p.peds[0].look);
    put(p, ped);
    let nearest = Infinity,
      fastest = 0,
      beside = 0,
      furthest = -Infinity;
    const step = (lead) => {
      p.team.clear();
      if (lead !== null) for (let x = lead - 14; x <= lead + 20; x += 1.5) p.team.add(x, Z);
      const was = [ped.x, ped.z];
      p.update(c);
      fastest = Math.max(fastest, Math.hypot(ped.x - was[0], ped.z - was[1]) / DT);
      if (lead !== null && ped.x < lead && ped.x > lead - 14) {
        beside = ped.z - Z;
        nearest = Math.min(nearest, Math.abs(beside));
      }
      furthest = Math.max(furthest, ped.z - Z);
    };
    step(null);
    fastest = 0;
    for (let x = X - 30; x < X + 40; x += 8 * DT) step(x);
    for (let t = 0; t < 12; t += DT) step(null);
    return { nearest, fastest, beside, furthest };
  };
  const mid = scene((p, ped) => p.headFor(ped, 2, X + 30, Z));
  check(
    mid.nearest > 1.4 && mid.beside > 3 && mid.beside < 5,
    `somebody in the middle of the road steps aside for the runaway team, past the lane where cars go by (waits ${mid.beside.toFixed(2)} m from its middle)`,
  );
  check(mid.fastest < 2.5, `at a walk or a trot (${mid.fastest.toFixed(1)} m/s)`);
  const crossing = scene((p, ped) => {
    ped.z = Z - 3.5;
    p.headFor(ped, 2, X, Z + 9);
  });
  check(crossing.nearest > 1.4 && crossing.beside < 0, `somebody about to cross waits for it (${crossing.nearest.toFixed(2)} m)`);
  check(crossing.furthest > 5, "and crosses once it has passed");
}

{
  const world = makeWorld({ roads: [street], venues: [bar], boxes: [[X - 30, Z + 6, X + 30, Z + 8]] });
  const p = new Pedestrians(world, 3);
  const c = ctx();
  p.lastCtx = c;
  const ped = p.adopt(X, Z + 2, 0, p.peds[0].look);
  check(!p.wayClear(ped, ...bar.door), "a door behind a wall is not one to walk to");
  p.headFor(ped, 1, ...bar.door);
  let t = 0;
  for (; t < 60 && ped.mode === 1; t += 0.05) p.stepWalker(c, ped, 300, false, 0.05, 12);
  check(ped.active && ped.mode === 0 && t < 30, "a walker held up by a wall gives up on the door and walks on");
}

{
  const boxes = [
    [X - 12, Z + 6, X + 12, Z + 8],
    [X - 12, Z + 6, X - 10, Z + 20],
    [X + 10, Z + 6, X + 12, Z + 20],
  ];
  const p = new Pedestrians(makeWorld({ roads: [street], venues: [], boxes }), 3);
  const c = ctx();
  p.lastCtx = c;
  let out = 0;
  for (let n = 0; n < 10; n++) {
    const ped = p.adopt(X, Z + 10, 0, p.peds[0].look);
    for (let t = 0; t < 240 && Math.abs(ped.z - Z) > 5; t += 0.05) p.stepWalker(c, ped, 300, false, 0.05, 12);
    if (Math.abs(ped.z - Z) <= 5) out++;
    ped.active = false;
  }
  check(out >= 8, `a walker in a yard with a house between them and the road finds the way out (${out} of 10)`);
}

{
  const world = makeWorld({ roads: [street], venues: [bar] });
  const p = new Pedestrians(world, 3);
  const c = ctx();
  p.lastCtx = c;
  const a = p.adopt(X, Z + 2, 0, p.peds[0].look);
  const b = p.adopt(X + 1, Z, 0, p.peds[0].look);
  b.leader = a;
  a.friends = b.friends = [a, b];
  p.headFor(a, 1, ...bar.door);
  let left = null;
  for (let t = 0; t < 60 && (a.active || b.active); t += 0.05) {
    if (a.active) p.stepWalker(c, a, 300, false, 0.05, 12);
    if (b.active && b.leader) p.stepFollower(c, b, a, 0.05);
    else if (b.active) p.stepWalker(c, b, 300, false, 0.05, 12);
    if (b.active) left = [b.x, b.z];
  }
  check(
    !a.active && !b.active && Math.hypot(left[0] - bar.door[0], left[1] - bar.door[1]) < 0.7,
    "a friend follows in through the door instead of vanishing outside",
  );
}

{
  const through = {
    id: "p",
    kind: "path",
    width: 2,
    points: [
      [X, Z],
      [X, Z + 40],
      [X, Z + 80],
    ],
  };
  const boxes = [[X - 5, Z + 50, X + 5, Z + 60]];
  const net = new Pedestrians(makeWorld({ roads: [street, through], venues: [], boxes }), 3).net;
  const beside = net.nearest(X, Z + 70, 60);
  check(beside.r === 1 && beside.i === 0, "somebody beside the closed piece is led to the open one");
  check(net.isShut(1, 1) && !net.isShut(1, 0) && !net.isShut(0, 0), "only the piece of a path that runs through a building is closed");
  const cur = { r: 1, i: 0, dir: 1, t: 0 };
  const at = [0, 0, 0, 0];
  let deepest = 0;
  const rng = new Rng(5);
  for (let i = 0; i < 4000; i++) {
    net.advance(cur, 0.5, rng);
    net.sample(cur, at);
    if (Math.abs(at[0] - X) < 0.01) deepest = Math.max(deepest, at[1] - Z);
  }
  check(deepest > 30 && deepest <= 40.5, "walkers turn round where the building starts");
  check(!new RoadNet([street, through], ["street", "path"]).isShut(1, 1), "a net without walls has no closed pieces");
}

{
  const p = new Pedestrians(makeWorld({ roads: [street], venues: [] }), 9);
  const count = (hour, adult) => {
    let drunk = 0,
      kids = 0;
    for (let i = 0; i < 3000; i++) {
      const q = p.peds[0];
      p.dress(q, hour, adult);
      if (q.role === "drunk") drunk++;
      if (q.role === "kid") kids++;
    }
    return [drunk / 3000, kids / 3000];
  };
  check(count(8, false)[0] < 0.04, "few are drunk at breakfast");
  check(count(12, true)[0] < 0.04, "few in a company are drunk at noon");
  check(count(0, false)[0] > 0.3 && count(0, false)[1] === 0, "many are drunk at midnight, and no child is out");
  check(count(12, false)[1] > 0.09, "children are out at noon");
}

{
  const club = { id: "v901", name: "Club", kind: "club", x: X, z: Z + 40, door: [X, Z + 25] };
  const next = { id: "v902", name: "Next door", kind: "restaurant", x: X + 5, z: Z + 40, door: [X + 5, Z + 25] };
  const world = makeWorld({ roads: [street], venues: [bar, club, next], boxes: [[X - 40, Z + 25.5, X + 40, Z + 60]] });
  const p = new Pedestrians(world, 9);
  const c = ctx({ px: X, pz: Z, hour: 23.5, fill: true });
  p.updateGroups(c);
  const all = [...p.groups].flatMap(([k, g]) => g.map((s) => [k, s]));
  let clash = 0;
  for (const [k, a] of all) for (const [q, b] of all) if (k < q && Math.hypot(a.x - b.x, a.z - b.z) < 0.4) clash++;
  check(all.length > 12 && clash === 0, `no two crowds stand in each other (${all.length} people)`);
  check(![...p.groups.keys()].some((k) => k.split(":")[1] === "2"), "two doors side by side share one crowd");
  check(!all.some(([k, s]) => k.startsWith("chat") && Math.abs(s.z - Z) < 3), "nobody chats in the middle of the street");
  const cold = new Pedestrians(world, 77);
  cold.net.shut.clear();
  check(
    JSON.stringify(cold.chatSpots(0, 2, 23)) === JSON.stringify(p.chatSpots(0, 2, 23)),
    "a crowd stands at the door also when the roads round it are looked up for the first time",
  );
  const other = new Pedestrians(world, 1234);
  other.updateGroups(ctx({ px: X + 20, pz: Z, hour: 23.9, fill: true }));
  const spots = (w) => JSON.stringify([...w.groups].map(([k, g]) => [k, g.map((s) => [s.x, s.z])]).sort());
  check(spots(p) === spots(other), "two players see the crowds at the same spots");
}

{
  const p = new Pedestrians(makeWorld({ roads: [street], venues: [] }), 9);
  const reach = (car, room = 4.3) => {
    const all = Vehicles.prototype.reachPast.call(
      { list: [], props: [{ active: true, box: [0.9, 2.2, 2.4], v: 6, ...car }] },
      2,
      room,
      X + 20,
      Z,
      0,
      1,
      X + 20,
      Z + 2,
      1,
      0,
    );
    return all;
  };
  const along = Math.atan2(-1, 0);
  check(Math.abs(reach({ x: X + 14, z: Z + 1.5, yaw: along }) - 3.05) < 0.01, "a car coming along my side reaches past my line");
  check(reach({ x: X + 14, z: Z - 1.5, yaw: along }) === 0, "a car on the other side does not");
  check(reach({ x: X + 60, z: Z + 1.5, yaw: along }) === 0, "nor one far away");
  check(reach({ x: X + 18, z: Z + 1.5, yaw: 0 }) === 0, "nor one that crosses");
  check(reach({ x: X + 14, z: Z + 4.5, yaw: along }) === 0, "nor one on the street beside my path");
  check(reach({ x: X + 14, z: Z + 2.7, yaw: along }, 2.55) === 0, "nor one a narrow path leaves no room to get round");
  check(Math.abs(reach({ x: X + 14, z: Z + 1.5, yaw: along }, 2.75) - 2.75) < 0.01, "a car is cleared with a little less room than usual");
  check(Math.abs(reach({ x: X + 14, z: Z + 1.9, yaw: along }, 2.55) - 2.55) < 0.01, "a walker on its far side already steps as far as there is room");
  const bus = { box: [1.28, 6.5, 6.1], z: Z + 1.5, v: 9 };
  check(Math.abs(reach({ ...bus, x: X - 15, yaw: along }) - 3.73) < 0.01, "people let a bus by from further off, and with more room");
  check(reach({ x: X - 15, z: Z + 1.5, yaw: along, v: 9 }) === 0, "not a car");
  check(reach({ ...bus, x: X + 45, yaw: along }) === 0 && reach({ ...bus, x: X + 25, yaw: along }) > 3, "and only until it has gone by");
  const c = ctx({ px: X, pz: Z + 60 });
  p.lastCtx = c;
  const ped = p.adopt(X, Z + 2, Math.atan2(-1, 0), p.peds[0].look);
  ped.edge = 1;
  ped.inset = 1;
  p.cars = { reachPast: () => 3.05 };
  for (let i = 0; i < 60; i++) p.stepWalker(c, ped, 60, false, 0.05, 12);
  check(Math.abs(Math.abs(ped.z - Z) - 3.05) < 0.2, "a walker steps out to let a car by");
  const path = { ...street, id: "p", kind: "path", width: 2.5 };
  const narrow = new Pedestrians(makeWorld({ roads: [path], venues: [] }), 9);
  narrow.lastCtx = c;
  const stepped = (z) => {
    const w = narrow.adopt(X, Z + 0.65, Math.atan2(-1, 0), narrow.peds[0].look);
    w.edge = 1;
    w.inset = 0.6;
    let far = 0;
    for (let i = 0; i < 60; i++) {
      const car = { active: true, box: [0.9, 2.2, 2.4], v: 6, yaw: along, x: w.x - 6, z: Z + z };
      narrow.cars = { reachPast: (...a) => Vehicles.prototype.reachPast.call({ list: [], props: [car] }, ...a) };
      narrow.stepWalker(c, w, 60, false, 0.05, 12);
      far = Math.max(far, w.z - Z);
    }
    w.active = false;
    return far;
  };
  check(stepped(2) < 0.8, `a walker on a narrow path stays clear of a car they cannot get round (${stepped(2).toFixed(2)} m out)`);
  check(stepped(0.5) > 1.7, `and steps off it for one they can (${stepped(0.5).toFixed(2)} m out)`);
  p.cars = { reachPast: () => 0 };
  for (let i = 0; i < 120; i++) p.stepWalker(c, ped, 60, false, 0.05, 12);
  check(Math.abs(Math.abs(ped.z - Z) - 2) < 0.2, "and back when it has gone");
}

{
  const nearest = (setUp) => {
    const p = new Pedestrians(makeWorld({ roads: [street], venues: [] }), 9);
    const c = ctx({ px: X, pz: Z + 30 });
    p.lastCtx = c;
    const ped = p.adopt(X, Z + 2, Math.atan2(-1, 0), p.peds[0].look);
    ped.edge = ped.inset = 1;
    const at = setUp(p, c);
    let least = Infinity;
    for (let i = 0; i < 500; i++) {
      p.lookRound(c);
      p.stepWalker(c, ped, 60, false, 0.05, 12);
      p.keepApart(c);
      least = Math.min(least, at(ped));
    }
    return { least, gone: Math.abs(ped.x - X) };
  };
  const stranger = (x, z) => ({ x, z, y: 0, r: 0.35, yaw: 0, look: {} });
  const guests = [stranger(X + 6, Z + 2), stranger(X + 6, Z + 1.4), stranger(X - 6, Z + 2), stranger(X - 6, Z + 1.4)];
  const crowd = nearest((p) => {
    p.meet(guests);
    return (w) => Math.min(...guests.map((g) => Math.hypot(w.x - g.x, w.z - g.z)));
  });
  check(crowd.least > 0.45 && crowd.gone > 10, `a walker goes round people who stand in the way (${crowd.least.toFixed(2)} m from them)`);
  const parked = [stranger(X + 6, Z + 2), stranger(X - 6, Z + 2)].map((v) => ({ ...v, yaw: Math.atan2(-1, 0), v: 0 }));
  const car = nearest((p) => {
    p.cars = {
      reachPast: () => 0,
      around: (_x, _z, _r, cars, feet) => {
        cars.splice(0, cars.length, ...parked);
        feet.splice(0, feet.length, [0.9, 2.2, 2.2], [0.9, 2.2, 2.2]);
      },
    };
    return (w) => Math.min(...parked.map((v) => Math.max(Math.abs(w.x - v.x) - 2.2, Math.abs(w.z - v.z) - 0.9)));
  });
  check(car.least > 0.1 && car.gone > 12, `and round a stopped car (${car.least.toFixed(2)} m from it)`);
  const p = new Pedestrians(makeWorld({ roads: [street], venues: [], boxes: [[X - 5, Z + 10, X + 5, Z + 14]] }), 9);
  const kept = p.settle([
    { x: X, z: Z + 10.1 },
    { x: X, z: Z + 0.5 },
    { x: X + 9, z: Z + 9 },
  ]);
  check(kept.length === 2 && kept[0].z < Z + 9.7 && kept[1].x === X + 9, "a crowd stands neither in a wall nor on a street with cars");
}

{
  const p = new Pedestrians(makeWorld({ roads: [street], venues: [bar] }), 9);
  const c = ctx({ px: X + 40, pz: Z, hour: 1 });
  p.lastCtx = c;
  p.startTrain(c, "conga");
  const line = p.peds.filter((q) => q.active && q.conga);
  const L = line.find((q) => !q.leader);
  check(line.length > 8 && L.friends.length === 1, "only the first of a conga line is out of the door at the start");
  let unseen = false,
    least = Infinity;
  for (let i = 0; i < 700; i++) {
    p.stepWalker(c, L, 60, false, 0.05, 1);
    for (const q of line) if (q !== L) p.stepFollower(c, q, L, 0.05);
    const out = line.filter((q) => !q.indoors);
    unseen ||= L.friends.length !== out.length || L.friends.some((q) => q.indoors);
    for (const q of out) if (q !== L) for (const w of out) if (w !== q) least = Math.min(least, Math.hypot(w.x - q.x, w.z - q.z));
  }
  check(!unseen, "nobody still inside is one of the company, who fight for each other");
  check(L.friends.length === line.length && line.every((q) => q.friends === L.friends), `all ${line.length} have come out`);
  check(least > 0.3, `one by one (${least.toFixed(2)} m apart)`);
  p.deactivate(L);
  check(
    line.every((q) => !q.active && !q.indoors),
    "a line that ends leaves nobody indoors",
  );
}

{
  const rng = new Rng(4);
  const f = new FreshPick(60);
  const lines = ["a", "b", "c", "d"];
  const got = Array.from({ length: 40 }, () => f.pick(rng, lines));
  check(
    got.every((l, i) => !got.slice(Math.max(0, i - 3), i).includes(l)),
    "a line comes back only after all the others",
  );
  check(f.pick(rng, ["only"]) === "only" && f.pick(rng, ["only"]) === "only", "a single line can always be said");
  const said = Array.from({ length: 300 }, () => ambientLine(rng));
  check(!said.some((l, i) => l === said[i - 1] || l === said[i - 2]), "passers-by do not repeat what was just said");
}

if (failures) process.exit(1);
console.log("ALL OK");

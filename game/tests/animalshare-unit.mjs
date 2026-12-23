import { build } from "./helpers/build.mjs";
import { bodiesNear } from "./helpers/bodiesNear.mjs";
import { installBeasts } from "./helpers/beasts.mjs";

const out = await build({
  stdin: {
    contents: `export { ForestLife } from "./src/npc/forestLife.ts"; export { NpcSystem } from "./src/npc/index.ts"; export { Bears } from "./src/npc/bear.ts"; export { MooseHerd } from "./src/npc/moose.ts"; export { BEASTS } from "./src/npc/beast/list.ts"; export { installBeast } from "./src/npc/beast/data.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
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

const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`).catch((e) => {
  console.log(`FAIL load: ${String(e).slice(0, 300)}`);
  process.exit(1);
});

installBeasts(m);

let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};

const world = { heightAt: () => 0, collide: () => false, features: [] };
const copies = (f) => {
  let n = 0;
  f.eachMirror(() => n++);
  return n;
};

const f = new m.ForestLife(world, 7);
f.lastCtx = { pyaw: 0, px: 0, pz: 0, dt: 0.016, cam: { x: 0, y: 0, z: 0 }, bodies: [] };
const adopted = [];
f.onAdopt = (key) => adopted.push(key);
f.mirror(1 * 256 + 3, "hare", 5, 0, 5, 0, 0, 0, 1, 0, true);
check(copies(f) === 1, "a copy is registered");
f.mirrorBodies[0].react.strike(0.01, 1, 0);
check(copies(f) === 0, "a hit takes the copy off the screen as a copy");
check(adopted.length === 1 && adopted[0] === 259, "the keeper's key is announced for the take");
const mine = f.animals.filter((a) => a.active);
check(mine.length === 1 && mine[0].kind === "hare" && mine[0].amb, "the hitter now has it as a live ambient animal");
check(mine[0].state !== "dead", "a weak hit leaves it alive");

const h = new m.ForestLife(world, 11);
h.onAdopt = () => {};
h.mirror(2 * 256 + 1, "hare", 3, 0, 3, 0, 0, 0, 1, 0, true);
h.mirrorBodies[0].react.strike(9, 1, 0);
const dead = h.animals.find((a) => a.active);
check(dead?.state === "dead" && !dead.amb, "a lethal hit on a copy gives a carcass");

const frame = (life) => {
  const ctx = { ...f.lastCtx, dt: 0, hour: 10, pmode: "walk", bodies: [], obstacles: [], say: noop, cam: { x: 0, y: 0, z: 0 }, world: life.world };
  life.sitesBuilt = true;
  life.zoneOf = () => "none";
  life.cam = { distanceTo: () => 5, copy: noop };
  life.update(ctx);
  return ctx.bodies;
};

const own2 = new m.ForestLife(world, 12);
const taken = [];
own2.onTake = (k) => taken.push(k.kind);
own2.lastCtx = f.lastCtx;
own2.cam = { distanceTo: () => 5 };
own2.remoteKill("hare", 3, 3);
const theirs = own2.animals.find((a) => a.active);
own2.take(theirs);
check(theirs?.state === "dead" && theirs.active && taken.length === 0, "a carcass another player shot is not mine to take");
check(
  frame(own2).some((b) => b.role === "game" && b.noTalk),
  "another player's carcass is a kill nobody here is asked to take",
);
const prompted = (life) => !!m.NpcSystem.prototype.nearestTalkable.call({ bodiesNear: bodiesNear(frame(life)), close: [] }, 3, 4, 0);
check(!prompted(own2) && prompted(h), "only the one who shot it is asked to take it");
h.onTake = (k) => taken.push(k.kind);
h.take(dead);
h.take(dead);
check(taken.length === 1 && !dead.active, "my own kill is taken once");

const roads = { ...world, isOnRoad: () => false, features: { roads: [] } };
for (const [name, herd] of [
  ["bear", new m.Bears(roads, 3)],
  ["moose", new m.MooseHerd(roads, 3)],
]) {
  const walk = name === "bear" ? 0 : 1;
  herd.mirror(515, 0, 0, 0, 0.4, 0, walk, 1);
  herd.mirror(515, 0, 0, 0, 1.2, 0, walk, 1);
  for (let i = 0; i < 120; i++) herd.stepMirror(herd.mirrors[0], herd.aims[0], 1 / 30);
  const shot = herd.list[0];
  shot.active = true;
  shot.state = "killed";
  const ctx = { ...f.lastCtx, dt: 0, hour: 10, pmode: "walk", bodies: [], obstacles: [], world: roads };
  herd.update(ctx);
  check(ctx.bodies.includes(shot) && shot.role === null, `a dead ${name} has nothing to say`);
  check(Math.abs(Math.sin((herd.mirrors[0].yaw - 1.2) / 2)) < 0.02, `a copied ${name} turns to face the way it walks`);
}

const g = new m.ForestLife(world, 9);
g.onAdopt = () => {};
g.mirror(4 * 256 + 2, "hare", 3, 0, 3, 0, 0, 0, 1, 0, true);
check(g.mirrorBodies[0].react.launch(1, 0, 1) === true && copies(g) === 0, "a launched thing takes a copy over too");
const own = g.animals.find((a) => a.active);
g.spook(own.body);
check(!own.amb, "a spooked animal is no longer shared");

const hu = new m.ForestLife(world, 21);
hu.lastCtx = { pyaw: 0, px: 0, pz: 0, dt: 0.016, cam: { x: 0, y: 0, z: 0 }, bodies: [], hour: 10, frustum: null, say: noop };
const scene = hu.startScene(hu.lastCtx, "hunters", true);
const sent = { people: 0, dogs: 0 };
hu.shareableHunters(
  (b, look) => {
    if (look && b.role === "hunter") sent.people++;
  },
  (a) => {
    if (a.kind === "dog") sent.dogs++;
  },
);
check(scene && sent.people >= 2 && sent.dogs === 1, "a hunting party shares its hunters and its dog");
const partyDog = hu.animals.find((q) => q.active && q.kind === "dog");
partyDog.amb = true;
hu.spook(partyDog.body);
check(partyDog.amb, "a take of a party dog does not spook it");
const beforeScene = new m.ForestLife(world, 22);
let none = 0;
beforeScene.shareableHunters(
  () => none++,
  () => none++,
);
check(none === 0, "no party, nothing to share");
const dogCopy = new m.ForestLife(world, 23);
dogCopy.onAdopt = () => {};
dogCopy.mirror(5 * 256 + 1, "dog", 3, 0, 3, 0, 0, 0, 1, 0, true);
dogCopy.mirrorBodies[0].react.strike(9, 1, 0);
check(copies(dogCopy) === 1 && dogCopy.mirrorBodies[0].react.launch(1, 0, 1) === false, "a party's dog copy is not hittable");

function scene2members() {
  const out = [];
  hu.shareableHunters(
    (b, look) => out.push({ x: b.x, z: b.z, yaw: b.yaw, look }),
    () => {},
  );
  return out;
}
const ownDog = hu.animals.find((q) => q.active && q.kind === "dog");
check(!hu.isJoinedHunter(hu.people.find((q) => q.active).body), "an unjoined party is not joined");
const given = scene2members();
const person = hu.people.find((q) => q.active).body;
const gone = hu.releaseHunt(person);
check(gone && gone.length === given.length + 1 && !ownDog.active && scene2members().length === 0, "releasing a party ends it and names its people and dog");
check(hu.releaseHunt(person) === null, "a released party cannot be released twice");
const heir = new m.ForestLife(world, 24);
heir.lastCtx = hu.lastCtx;
const heirBody = heir.adoptHunt(given, given[0].x, given[0].z);
let heirPeople = 0;
heir.shareableHunters(
  (b, look) => {
    if (look && b.role === "hunter") heirPeople++;
  },
  () => {},
);
check(heirBody && heirBody.role === "hunter" && heirPeople === given.length, "an adopted party has every hunter of the copies");
check(heir.joinHunt(given[0].x, given[0].z, true), "a hunter of an adopted party can be joined");
check(heir.isJoinedHunter(heirBody), "a joined party's hunters say so");
check(heir.releaseHunt(heirBody) === null, "a joined party cannot be released");
check(new m.ForestLife(world, 25).adoptHunt([], 0, 0) === null, "no copies, no party");

const full = new m.ForestLife(world, 26);
full.lastCtx = hu.lastCtx;
let made = 0;
for (let i = 0; i < 6; i++) if (full.adoptHunt(given, given[0].x, given[0].z)) made++;
check(made >= 2 && made < 6, "adopted parties respect the scene cap");
const dogs = new m.ForestLife(world, 27);
dogs.mirror(5 * 256 + 1, "dog", 3, 0, 3, 0, 0, 0, 1, 0, true);
dogs.mirror(6 * 256 + 1, "dog", 3, 0, 3, 0, 0, 0, 1, 0, true);
dogs.dropDogMirrors(5, 3, 3, 25);
check(copies(dogs) === 1, "a taken party's dog copy goes, another player's stays");

const sc = new m.ForestLife(world, 24);
sc.lastCtx = { pyaw: 0, px: 0, pz: 0, dt: 0.016, cam: { x: 0, y: 0, z: 0 }, bodies: [], hour: 10, frustum: null, say: noop };
const other = sc.startScene(sc.lastCtx, "photographers", true) || sc.startScene(sc.lastCtx, "snowshoe", true);
const seen = { people: 0, hunters: 0 };
sc.shareableScenes((b) => {
  seen.people++;
  if (!sc.isSceneBody(b)) seen.hunters++;
});
check(other && seen.people >= 1 && seen.hunters === 0, "a non-hunting forest scene shares its people, flagged as scene bodies");
const lostIn = new m.ForestLife(world, 28);
lostIn.lastCtx = sc.lastCtx;
const lost = lostIn.startScene(lostIn.lastCtx, "lost", true);
const lostSeen = [];
lostIn.shareableScenes((b) => lostSeen.push(b));
check(
  lost && lost.people[0].mode === "wave" && lostSeen.length === 1 && lostSeen[0] === lost.people[0].body,
  "a lost skier waving for help is shared before anyone leads them",
);
let huntSeen = 0;
hu.shareableScenes(() => huntSeen++);
check(huntSeen === 0, "a hunting party is not shared as a scene");

const herd = new m.ForestLife(world, 25);
Object.assign(herd.deer[0], { active: true, x: 4, z: 4, tint: 1 });
const view = { ...hu.lastCtx, time: 1, budget: 1, frustum: { intersectsSphere: () => true }, batch: { add: noop, addCounter: noop, drawnNear: () => false } };
const drawnDeer = () => herd.group.getObjectByName("forest-reindeer").children.reduce((n, k) => n + (k.visible ? k.geometry.instanceCount : 0), 0);
herd.render(view);
const first = drawnDeer();
herd.render(view);
check(first === 1 && drawnDeer() === 1, "a herder's reindeer is drawn once, frame after frame");
herd.paused = true;
herd.render(view);
check(drawnDeer() === 0, "a paused forest hides its reindeer");

const BIRDS = ["ptarmigan", "jay", "raven", "capercaillie", "owl"];
const sky = new m.ForestLife(world, 26);
view.dt = 0.05;
BIRDS.forEach((kind, i) => sky.mirror(256 + i, kind, 4, 0, i, 0, 6, 5, 1, kind === "owl" ? 1 : 0, true));
sky.render(view);
const calls = (kind) => sky.group.getObjectByName(`forest-${kind}`).children.filter((k) => k.visible).length;
check(
  BIRDS.every((kind) => calls(kind) === 1),
  "every bird is drawn, one draw call for each species",
);
check(
  sky.mirrors.filter((a) => a.active).every((a) => a.wings === 1),
  "a copy that appears in the air has its wings open",
);
BIRDS.forEach((kind, i) => sky.mirror(256 + i, kind, 4, 0, i, 0, 0, 0, 1, 0, true));
for (let i = 0; i < 40; i++) sky.render(view);
check(
  sky.mirrors.filter((a) => a.active).every((a) => a.wings < 0.01),
  "on the ground it folds them",
);

if (failures) {
  console.log(`animalshare-unit: ${failures} failed`);
  process.exit(1);
}
console.log("animalshare-unit: ok");

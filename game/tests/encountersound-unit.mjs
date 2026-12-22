import { readdirSync, readFileSync } from "node:fs";
import { build } from "esbuild";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await build({
  stdin: {
    contents: [
      `export { audio, ROTOR } from "./src/audio/index.ts";`,
      `export { hasSfx } from "./src/audio/sfx.ts";`,
      `export { Repeat } from "./src/audio/repeat.ts";`,
      `export { Rescue } from "./src/rescue/rescue.feature.ts";`,
      `export { PATROL_WAIT_S, TEND_S, LEAVE_S } from "./src/rescue/rules.ts";`,
      `export { Impostor } from "./src/impostor/impostor.feature.ts";`,
      `export { FLEE_S } from "./src/impostor/rules.ts";`,
      `export { FallenTree } from "./src/fallentree/fallentree.feature.ts";`,
      `export { WORK } from "./src/fallentree/rules.ts";`,
      `export { HuskyNoise } from "./src/huskyrun/noise.ts";`,
      `export { BoltNoise } from "./src/reindeerbolt/noise.ts";`,
      `export { BoltGlue } from "./src/reindeerbolt/reindeerbolt.feature.ts";`,
      `export { newBolter } from "./src/reindeerbolt/sim.ts";`,
      `export { seedDay } from "./src/events/schedule.ts";`,
      `export { Actors } from "./src/events/actors.ts";`,
      `export { Group } from "three";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const FOLDERS =
  "droneShow fusebox frozencar rescue impostor liftStall weddingCake whiteout lostTourist strandedGuide fallentree pikefrenzy yeti huskyrun reindeerbolt".split(
    " ",
  );
const files = FOLDERS.flatMap((d) => readdirSync(new URL(`../src/${d}`, import.meta.url)).map((f) => new URL(`../src/${d}/${f}`, import.meta.url)));
files.push(new URL("../../places/levi/content/ufo.feature.ts", import.meta.url));
const asked = new Set();
const silent = new Set(FOLDERS);
for (const f of files) {
  const src = readFileSync(f, "utf8");
  if (!/^import .*"[./a-z]*\/audio"/m.test(src)) continue;
  for (const d of silent) if (f.pathname.includes(`/${d}/`)) silent.delete(d);
  for (const m of src.matchAll(/(?:playOutdoors|audio\.play|sound|riderSound|atCamp|this\.at)\((?:st, )?([^,)]+)/g))
    for (const name of m[1].matchAll(/(?<!=== )"([a-zA-Z]+)"/g)) asked.add(name[1]);
  for (const name of src.match(/const CROWD = \[(.*)\]/)?.[1].matchAll(/"([a-zA-Z]+)"/g) ?? []) asked.add(name[1]);
}
ok(silent.size === 0, `every encounter plays a sound (silent: ${[...silent]})`);
const missing = [...asked].filter((n) => !M.hasSfx(n));
ok(asked.size > 20 && missing.length === 0, `each of the ${asked.size} sounds asked for exists (missing: ${missing})`);

const rep = new M.Repeat(2, 3);
ok(!rep.tick(0) && rep.tick(0.1) && !rep.tick(1.9), "a repeat stands still while paused, starts at once and then waits its gap");
ok(rep.tick(1.2), "a repeat comes round again within its longest gap");

const heard = [];
M.audio.play = (name, pos) => heard.push({ name, ...pos });
M.audio.playOutdoors("hail", 100, 0, 0, { ref: 5 });
M.audio.playOutdoors("hail", 200, 0, 0, { ref: 5 });
ok(heard.length === 1 && heard[0].x === 100, "a sound out of earshot takes no voice");
M.audio.indoors = true;
M.audio.playOutdoors("hail", 10, 0, 0);
ok(heard.length === 1, "nothing outdoors is heard indoors");
M.audio.indoors = false;
heard.length = 0;
const names = () => heard.map((h) => h.name);

const engine = { active: true, type: M.ROTOR, x: 1, y: 0, z: 0, v: 5 };
M.audio.motors.push(engine);
const slot = () => ({ eng: { set() {} }, tyre: { set() {} }, ref: null });
const driven = [];
M.audio.veh = [slot(), slot(), slot()];
M.audio.driveSlot = (_slot, v) => driven.push(v);
const walker = { player: { x: 0, z: 0, mode: "walk" } };
const quietL = { siren: { set() {} } };
M.audio.L = quietL;
M.audio.still = true;
M.audio.trafficSounds(0.1, walker, null);
ok(driven.length === 0, "an encounter's engine is silent while the game is paused");
M.audio.still = false;
M.audio.trafficSounds(0.1, walker, null);
ok(driven[0] === engine, "and is heard when it goes on");
M.audio.motors.length = 0;

const beds = {};
M.audio.L = Object.fromEntries(["hiss", "hissF", "scrape", "scrapeF", "chatter", "powder"].map((k) => [k, { set: (v) => (beds[k] = v) }]));
const skier = { player: { x: 0, z: 0, mode: "ski", speed: 18, steer: 0.4, grounded: true, pisteId: null, yaw: 0, vx: 0, vz: 18 } };
M.audio.slideSounds(0.1, skier, undefined, false);
ok(beds.hiss > 0 && beds.powder > 0, "snow hisses under the skis on a run");
M.audio.still = true;
M.audio.slideSounds(0.1, skier, undefined, false);
ok(beds.hiss === 0 && beds.powder === 0, "and not while the map is open and the skier stands still");
M.audio.still = false;

const runner = { player: { x: 0, y: 0, z: 0, mode: "walk", speed: 5, walkPhase: 0 } };
const run = () => {
  heard.length = 0;
  for (let t = 0; t < 10; t += 0.05) M.audio.footstepSounds(0.05, runner, {}, false);
  return heard.filter((h) => h.name === "breath").length;
};
ok(run() > 5, "a runner pants");
M.audio.still = true;
ok(run() === 0, "and not while the map is open");

M.audio.L = { mach: { set: (v) => (beds.mach = v) }, machPan: null };
M.audio.stations = [{ x: 5, y: 0, z: 0, type: "chair_lift" }];
const rider = { player: { x: 0, y: 0, z: 0, mode: "lift", liftS: 0 } };
heard.length = 0;
for (let t = 0; t < 20; t += 0.05) M.audio.liftSounds(0.05, rider, "chair_lift");
ok(heard.length === 0 && beds.mach === 0, "a lift neither hums nor creaks while the map is open");
M.audio.still = false;
M.audio.stations = [];
M.audio.L = quietL;

const actors = new M.Actors();
const rescue = new M.Rescue({
  heightAt: () => 0,
  base: () => ({ x: 60, z: 0 }),
  pay() {},
  addStanding: () => false,
  actors,
  scene: new M.Group(),
});
rescue.force(20, 0);
for (let t = 0; t < 30; t += 0.1) rescue.update(0.1, 0, 0, 0, 0, false);
ok(names().includes("groan") && names().includes("hail") && heard.every((h) => h.x === 20), "the injured skier groans and calls from where they lie");
const calls = heard.length;
for (let i = 0; i < 300; i++) rescue.update(0, 0, 0, 0, 0, false);
ok(heard.length === calls, "the skier is quiet while the game is paused");
rescue.call();
rescue.update(0.1, 0, 0, 0, 0, false);
const from = rescue.motor.x;
for (let t = 0; t < 10; t += 0.1) rescue.update(0.1, 0, 0, 0, 0, false);
ok(rescue.motor.active && rescue.motor.x !== from && rescue.motor.v > 0, "the patrol's engine moves with the snowmobile");
for (let t = 0; t < M.PATROL_WAIT_S + M.TEND_S + M.LEAVE_S; t += 0.1) rescue.update(0.1, 0, 0, 0, 0, false);
ok(!rescue.motor.active, "the engine stops when the patrol is gone");
heard.length = 0;
for (let t = 0; t < 30; t += 0.1) rescue.update(0.1, 0, 0, 0, 0, false);
ok(heard.length === 0, "nothing sounds once the skier is safe");

const santas = new M.Impostor({ heightAt: () => 0, square: () => [0, 0], free: () => true, pay() {}, say() {} });
santas.force(0, 0);
const fake = santas.santas.findIndex((s) => s.fake);
const at = santas.santas[fake];
santas.update(0.1, 0, at.x + 1, at.z);
santas.update(0.1, 0.1, at.x + 1, at.z);
ok(names().filter((n) => n === "hoho").length === 1, "a Santa laughs once when walked up to");
santas.accuse(fake);
for (let t = 0; t < M.FLEE_S + 1; t += 0.1) santas.update(0.1, t, 0, 0);
ok(names().filter((n) => n === "step").length > 10, "the fake Santa is heard running off");
heard.length = 0;
for (let t = 0; t < 5; t += 0.1) santas.update(0.1, t, 0, 0);
ok(heard.length === 0, "the square is quiet once he is gone");

const makeTree = () =>
  new M.FallenTree({
    scene: new M.Group(),
    height: () => 0,
    tangent: () => [0, 1],
    fixed: [],
    players: new Map(),
    send: () => true,
    say() {},
    pay() {},
  });
const late = makeTree();
const old = late.force(10, 0, 100);
late.update(0.1, null, 100);
late.receive(7, "a", "prog", [M.seedDay(old), 4]);
late.receive(7, "a", "done", [M.seedDay(old)]);
ok(late.job.cleared && heard.length === 0, "a tree cleared before a player joined falls silently for them");
const tree = makeTree();
const h = tree.force(10, 0, 100);
tree.update(0.1, null, 100);
ok(heard.length === 0, "a tree already on the road makes no sound of its own");
tree.receive(7, "a", "prog", [M.seedDay(h), 1]);
ok(heard.length === 0, "sawing done before a player joined is not heard again");
tree.receive(7, "a", "prog", [M.seedDay(h), 2]);
ok(names().includes("saw") && heard[0].x === 10, "a friend's saw is heard at the tree");
tree.receive(7, "a", "prog", [M.seedDay(h), M.WORK]);
ok(names().includes("treeCrack") && names().includes("crunch"), "the last stroke breaks the trunk");

heard.length = 0;
const pack = { on: true, x: 30, z: 5, speed: 9 };
const musher = { on: false, x: 0, z: 0, act: "idle" };
const husky = new M.HuskyNoise(() => 2);
const runTeam = (secs) => {
  heard.length = 0;
  for (let t = 0; t < secs; t += 0.1) husky.update(0.1, pack, musher);
};
runTeam(10);
ok(names().includes("dogTeam") && names().includes("dogBark") && !names().includes("pant"), "a loose dog team is heard running and barking");
ok(
  heard.every((h) => h.x === 30 && h.z === 5 && h.y > 2),
  "from where the leader is",
);
heard.length = 0;
for (let i = 0; i < 300; i++) husky.update(0, pack, musher);
ok(heard.length === 0, "the dogs are quiet while the game is paused");
pack.speed = 0;
Object.assign(musher, { on: true, x: 60, act: "walk" });
runTeam(5);
ok(names().includes("pant") && !names().includes("dogTeam"), "caught dogs only pant");
ok(names().filter((n) => n === "hail").length === 1 && heard.find((h) => h.name === "hail").x === 60, "the musher calls once on the way");
pack.on = musher.on = false;
runTeam(10);
ok(heard.length === 0, "nothing is heard once the team is gone");

const deer = M.newBolter();
const bolt = new M.BoltNoise(() => 0);
const runDeer = (secs) => {
  heard.length = 0;
  for (let t = 0; t < secs; t += 0.05) bolt.update(0.05, "loose", deer, 7, 0);
};
const hooves = () => names().filter((n) => n === "hoof").length;
runDeer(3);
ok(hooves() === 0, "a reindeer standing still makes no steps");
deer.v = 2;
runDeer(10);
const walking = hooves();
deer.v = 8;
runDeer(10);
ok(walking > 5 && hooves() > walking * 2 && hooves() < 60, "its hooves are heard in step with its speed");
deer.v = 0;
deer.mood = "panic";
bolt.update(0.05, "loose", deer, 7, 0);
ok(names().at(-1) === "snort", "a scared reindeer snorts");
heard.length = 0;
bolt.shout(0, 1, 2, 3);
ok(heard.length === 0, "the handler does not shout while the game is paused");
bolt.shout(0.1, 1, 2, 3);
ok(names()[0] === "hail", "the handler's shout is heard otherwise");

const race = new M.BoltGlue();
race.force(1000);
const today = race.pick([], 1000);
const chase = (happening, secs) => {
  heard.length = 0;
  for (let t = 0; t < secs; t += 0.05) {
    race.update(happening, 1000 + t / 2, 0.05, null);
    bolt.update(0.05, race.stage, race.deer, 7, 0);
  }
};
chase(today, 5);
ok(hooves() > 5, "the loose reindeer is heard running");
chase(null, 20);
ok(race.deer.v > 0 && heard.length === 0, "and is silent once the encounter is gone, even if that cut it off mid-run");
process.exit(bad ? 1 : 0);

// Every sound of the player's own movement has to end with the movement: the real step function moves the player and the
// real sound code listens.
import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
const out = await build({
  stdin: {
    contents: `export { audio } from "./src/audio"; export { step } from "./src/sim/index.ts"; export { newState } from "./src/sim/state.ts"; export { driveOf, exitVehicle, makeVehicle } from "./src/sim/vehicle.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env": '{"DEV":false}', "import.meta.glob": "__noModules" },
  banner: { js: "const __noModules = () => ({});" },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 60;
const SLIDING = ["hiss", "scrape", "chatter", "powder", "rush"];
const MOVING = ["step", "breath", "pole"];

function scene({ mode = "walk", road = false, piste = false, wallZ = -Infinity, ice = false } = {}) {
  const world = {
    features: { spawns: [], lifts: [], venues: [], lakes: [], pistes: [], roads: [], buildings: [] },
    heightAt: () => 0,
    normalAt: (_x, _z, q) => Object.assign(q, { x: 0, y: 1, z: 0 }),
    pisteAt: () => (piste ? { id: "p", name: "p" } : null),
    isOnRoad: () => road,
    collide: (p) => {
      if (p.z >= wallZ) return false;
      p.z = wallZ;
      return true;
    },
    liftPath: () => null,
  };
  const s = M.newState(0, 0, 7);
  Object.assign(s.player, { mode, x: 0, y: 0, z: 0, yaw: 0, grounded: true });
  s.stats.hasSkis = true;
  if (ice) s.ice = { lakeId: "l", holes: [], swim: null, rescue: null };
  const a = Object.create(Object.getPrototypeOf(M.audio));
  Object.assign(a, M.audio);
  const levels = {};
  a.L = new Proxy({}, { get: (_t, name) => ({ set: (v) => (levels[name] = v) }) });
  a.lastMode = mode;
  let now = 0;
  const heard = [];
  a.play = (name) => heard.push({ name, at: now });
  const input = (o) => ({ forward: 0, right: 0, run: false, jump: false, jumpHeld: false, camYaw: 0, ...o });
  return {
    s,
    world,
    a,
    heard,
    get now() {
      return now;
    },
    play(seconds, keys = {}, { paused = false, indoors = 0 } = {}) {
      for (let i = 0; i < seconds * 60; i++) {
        now += DT;
        s.stats.energy = 100;
        if (indoors) s.interior.z -= indoors * DT;
        else if (!paused) M.step(s, input(keys), [], world, DT);
        a.still = paused;
        const inside = s.player.mode === "inside";
        a.windBeds(s.player, inside, 12, undefined);
        a.playerSounds(DT, s, inside, undefined);
        a.lastMode = s.player.mode;
      }
    },
    loud: () => SLIDING.filter((n) => levels[n] > 0.001),
    since: (t) => heard.filter((h) => h.at > t && MOVING.includes(h.name)),
  };
}

const SETTLE = 0.6;
function silentAfter(what, sc, seconds = 20, keys = {}, how = {}, settle = SETTLE) {
  const from = sc.now;
  ok(sc.since(0).length || sc.sliding, `  ${what}: there was something to hear`);
  sc.play(seconds, keys, how);
  const late = sc.since(from + settle);
  const last = late.at(-1);
  ok(!late.length, `${what}: silent within ${settle} s${last ? `, but "${last.name}" was still heard after ${(last.at - from).toFixed(1)} s` : ""}`);
  ok(!sc.loud().length, `  ${what}: no sliding or wind of speed left ${sc.loud()}`);
}

for (const [ground, o] of Object.entries({ snow: {}, road: { road: true }, piste: { piste: true }, ice: { ice: true } }))
  for (const run of [false, true]) {
    const sc = scene(o);
    sc.play(60, { forward: 1, run });
    silentAfter(`${run ? "running" : "walking"} on ${ground}, key let go`, sc, 40, {}, {}, ground === "ice" ? 1.5 : SETTLE);
  }
for (const run of [false, true]) {
  const how = run ? "running" : "walking";
  const wall = scene({ road: true, wallZ: run ? -300 : -100 });
  wall.play(60, { forward: 1, run });
  silentAfter(`${how} against a wall, key held`, wall, 20, { forward: 1, run });

  const menu = scene({ road: true });
  menu.play(30, { forward: 1, run });
  silentAfter(`${how}, then a menu`, menu, 20, {}, { paused: true });
  silentAfter(`${how}, then the menu closed`, menu);

  const car = scene({ road: true });
  car.play(30, { forward: 1, run });
  const p = car.s.player;
  const v = M.makeVehicle(car.s, "car", p.x, p.z, 0, "#fff", car.world);
  M.driveOf(car.s).current = v.id;
  p.mode = "drive";
  silentAfter(`${how}, then driving off in a car`, car, 5, { forward: 1 });
  ok(p.mode === "drive" && v.speed > 3, `  ${how}: it was a real drive (${v.speed.toFixed(1)} m/s)`);
  v.vx = v.vz = v.speed = 0;
  M.exitVehicle(car.s, v, car.world);
  silentAfter(`${how}, then out of the car and standing`, car, 10);
  ok(p.mode === "walk", `  ${how}: out of the car`);
}
{
  const sc = scene();
  sc.play(60, { forward: 1, run: true });
  const from = sc.now;
  sc.play(10, { forward: 1 });
  ok(!sc.since(from + SETTLE).some((h) => h.name === "breath"), "running, then walking on: the panting ends");
  ok(
    sc.since(from + SETTLE).some((h) => h.name === "step"),
    "and the steps go on",
  );
}
{
  const sc = scene();
  sc.play(3, { forward: 1 });
  sc.a.stepPhase = 0.4;
  sc.play(1, { forward: 1 });
  const from = sc.now;
  sc.play(2, { forward: 1 });
  ok(!sc.since(from).length, "no step is heard while the drawn feet are still in the air");
  sc.a.stepPhase = Math.PI + 0.01;
  sc.play(0.1, { forward: 1 });
  ok(sc.since(from).filter((h) => h.name === "step").length === 1, "one step is heard when the drawn foot lands");
}
{
  const sc = scene();
  sc.play(3, { forward: 1 });
  sc.play(2);
  const from = sc.now;
  for (let i = 0; i < 300; i++) {
    sc.s.player.z -= 8 / 60;
    sc.a.stepPhase = i * 0.16;
    sc.play(1 / 60);
  }
  const steps = sc.since(from).filter((h) => h.name === "step").length;
  ok(steps <= 1, `somebody carried by a bus, a roof or a reindeer makes no footsteps (${steps})`);
}
{
  const sc = scene();
  sc.s.player.mode = "inside";
  sc.s.interior = { id: "v", x: 0, z: 0 };
  sc.play(30, {}, { indoors: 5 });
  silentAfter("running about indoors", sc, 20, {}, { indoors: 1e-9 });
}
{
  const sc = scene({ mode: "ski", piste: true });
  sc.s.player.vz = -12;
  sc.play(1);
  sc.sliding = sc.loud().length > 0;
  for (let i = 0; i < 120 && sc.s.player.speed > 0.05; i++) sc.play(1);
  ok(sc.s.player.speed <= 0.05, `  the skis came to rest (${sc.s.player.speed.toFixed(2)} m/s)`);
  silentAfter("skiing, then standing on the skis", sc);
}
{
  const sc = scene();
  sc.play(60, { forward: 1, run: true });
  ok(
    sc.heard.some((h) => h.name === "breath"),
    "a long run is still heard in the breath",
  );
}

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);

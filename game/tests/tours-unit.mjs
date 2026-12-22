import { readFileSync } from "node:fs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld, WORLD_DIR } = await import("./helpers/world.mjs");
const { questNet } = await import("./helpers/questNet.mjs");
const g = await bundleWorld(`
export { ToursGlue } from "../places/levi/content/tours/index.ts";
export { toursOf } from "../places/levi/content/tours/state.ts";
export { ReindeerRide } from "./src/player/reindeerRide.ts";
export { applyDriveCommand, driveOf } from "./src/sim/vehicle.ts";
export { current } from "./src/player/actions.ts";
export { newState, serialize, deserialize } from "./src/sim/state.ts";
export { Object3D, PerspectiveCamera, Scene } from "three";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DT = 1 / 60;
let wall = 0;
performance.now = () => (wall += 1000);
const offers = (s) => {
  g.current("E", s);
  return g.current("E", s);
};
const world = {
  features: JSON.parse(readFileSync(`${WORLD_DIR}features.json`, "utf8")),
  stats: { square: [0, 0] },
  heightAt: () => 0,
  collide: () => false,
  isOnRoad: () => false,
  pisteAt: () => null,
  keepClear: { hit: () => false },
};
const drives = (s, commands) => {
  for (const c of commands.splice(0)) if (c.type === "drive") g.applyDriveCommand(s, c.cmd, world);
};

function open(s = g.newState()) {
  s.stats.money = 500;
  s.time = 10 * 60;
  s.player.mode = "walk";
  s.interior = null;
  const said = [];
  const commands = [];
  const avatar = { emote: null, root: new g.Object3D() };
  const shared = {
    scene: new g.Scene(),
    world,
    net: { ...questNet(), selfId: 1, emoteBits: null, remotes: { map: new Map() }, sendQuest: () => true },
    npcs: { bubbles: { say: () => {} }, forest: null, rideDeer: { mountable: () => null } },
    avatar,
    commands,
    getState: () => s,
    toast: (t) => said.push(t),
  };
  const tours = new g.ToursGlue({ ...shared, events: {}, camera: new g.PerspectiveCamera(), lastShot: () => null, closePhone: () => {}, choice: {} });
  new g.ReindeerRide({ ...shared, busy: () => tours.riding, tours });
  const stand = (x, z) => Object.assign(s.player, { x, z, vx: 0, vz: 0, speed: 0 });
  const at = (id) => {
    const p = tours.startOf(id);
    stand(p.x, p.z);
  };
  const run = (seconds, until = () => false) => {
    for (let t = 0; t < seconds && !until(); t += DT) {
      tours.tick(s, DT);
      drives(s, commands);
    }
  };
  const press = () => {
    const a = offers(s);
    a?.run(s);
    drives(s, commands);
    return a?.id;
  };
  return { s, tours, said, stand, at, run, press };
}

function rideToFarm(t) {
  t.at("reindeer");
  t.press();
  t.run(200, () => t.tours.active?.phase === "farm");
}

{
  const t = open();
  t.at("reindeer");
  ok(t.press() === "tours:start:reindeer" && t.s.stats.money === 480, "the sleigh ride is paid at the farm");
  t.run(3);
  ok(
    ["E", "Q", "C"].every((k) => g.current(k, t.s)?.id.startsWith("tours:")),
    "in the sleigh no key rolls snowballs, punches or puts skis on",
  );
  t.run(200, () => t.tours.active?.phase === "farm");
  ok(g.toursOf(t.s).done.reindeer === 1, "the ride reaches the farm again");

  const feed = t.tours.sites.reindeer.feed;
  t.stand(feed.x, feed.z);
  ok(t.press() === "tours:lichen", "lichen is taken by the fence");
  for (const d of t.tours.herd) {
    t.stand(d.x + 0.8, d.z);
    t.press();
  }
  ok(t.tours.herd.every((d) => d.fed) && g.toursOf(t.s).best.reindeer !== undefined, "with lichen in hand E feeds each reindeer instead of mounting it");
  for (const d of t.tours.herd) d.eatT = 0;
  ok(offers(t.s)?.id === "ride:mount", "with empty hands the same reindeer can be ridden");
}
{
  const t = open();
  rideToFarm(t);
  const e = t.tours.sites.entrance;
  t.stand(e.x, e.z);
  ok(offers(t.s)?.id === "tours:home", "the shuttle home waits right after the sleigh ride");
  t.at("safari");
  ok(t.press() === "tours:start:safari" && t.tours.active.kind === "safari", "another tour can start without feeding the herd first");
}
{
  const t = open();
  t.at("safari");
  t.press();
  const run = t.tours.active.run;
  const sled = g.driveOf(t.s).vehicles.find((v) => v.id === t.tours.active.vehId);
  const { loop, stopS } = t.tours.sites.safari;
  const i = Math.round(((stopS - 9) / loop.len) * loop.xs.length);
  Object.assign(sled, { x: loop.xs[i], z: loop.zs[i], speed: 1, vx: 0.7, vz: 0.7 });
  Object.assign(run, { phase: "out", ps: stopS - 9 });
  Object.assign(run.guide, { s: stopS - 0.1, v: 0 });
  t.tours.tick(t.s, DT);
  ok(run.phase === "break" && sled.vx === 0 && sled.vz === 0, "the rental stands still at the sausage break instead of rolling off");
}
for (const id of ["husky", "safari", "reindeer"]) {
  const t = open();
  t.at(id);
  t.press();
  t.run(1);
  const back = open(g.deserialize(g.serialize(t.s)));
  back.run(DT);
  const kept = g.toursOf(back.s);
  ok(kept.booked?.id === id && !kept.riding && kept.rideHome, `${id}: a tour cut short by a reload gives the ticket and the shuttle back`);
  back.run(5);
  ok(back.said.filter((x) => /ticket is good/.test(x)).length === 1, `${id}: and says so once`);
}
{
  const t = open();
  rideToFarm(t);
  const back = open(g.deserialize(g.serialize(t.s)));
  back.run(DT);
  ok(!g.toursOf(back.s).booked, "a finished ride gives no second ticket");
}

if (bad) process.exit(1);

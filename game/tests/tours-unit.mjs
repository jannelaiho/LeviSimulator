import { readFileSync } from "node:fs";
import { installBrowserStubs, installStorageStub } from "./helpers/browser.mjs";
installStorageStub();
installBrowserStubs?.();
const { bundleWorld, WORLD_DIR } = await import("./helpers/world.mjs");
const { questNet } = await import("./helpers/questNet.mjs");
const g = await bundleWorld(`
export { ToursGlue } from "../places/levi/content/tours/index.ts";
export { TourRemotes } from "../places/levi/content/tours/remote.ts";
export { book, toursOf } from "../places/levi/content/tours/state.ts";
export { ReindeerRide } from "./src/player/reindeerRide.ts";
export { applyDriveCommand, driveOf } from "./src/sim/vehicle.ts";
export { current, PRIORITY, registerAction } from "./src/player/actions.ts";
export { buttSlide } from "./src/player/builtinActions.ts";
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

function open(s = g.newState(), hour = 10) {
  s.stats.money = 500;
  s.time = hour * 60;
  s.player.mode = "walk";
  s.interior = null;
  const said = [];
  const commands = [];
  const avatar = { emote: null, root: new g.Object3D() };
  const shared = {
    scene: new g.Scene(),
    world,
    net: { ...questNet(), selfId: 1, emoteBits: null, remotes: { map: new Map(), list: [] }, sendQuest: () => true },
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
  const lost = (why) => {
    run(1);
    const kept = g.toursOf(s);
    ok(!tours.active && !kept.booked && !kept.riding && !said.some((x) => /ticket is good/.test(x)), `${why} uses up the ticket`);
  };
  return { s, tours, commands, said, stand, at, run, press, lost };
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
  const rivals = [
    ["E", g.PRIORITY.vehicle],
    ["Q", g.PRIORITY.hands],
    ["C", g.PRIORITY.skis],
  ].map(([key, priority]) => g.registerAction({ id: `rival:${key}`, key, priority, label: () => "Rival", run: () => {} }));
  ok(
    ["E", "Q", "C"].every((k) => g.current(k, t.s)?.id.startsWith("tours:")),
    "in the sleigh no key rolls snowballs, punches or puts skis on",
  );
  for (const drop of rivals) drop();
  g.buttSlide(t.s, t.commands);
  t.tours.steer(t.s, {});
  ok(!t.commands.length, "nor does a butt-slide throw you out");
  t.run(200, () => t.tours.active?.phase === "farm");
  ok(g.toursOf(t.s).done.reindeer === 1, "the ride reaches the farm again");
  t.run(1);
  ok(offers(t.s)?.id !== "tours:start:reindeer", "one more E as the sleigh stops does not buy a second ride");

  const feed = t.tours.sites.reindeer.feed;
  t.stand(feed.x, feed.z);
  ok(t.press() === "tours:lichen", "lichen is taken by the fence");
  t.run(DT);
  t.at("reindeer");
  ok(offers(t.s)?.id === "tours:start:reindeer", "coming back to the sleigh offers another ride");
  for (const d of t.tours.herd) {
    t.stand(d.x + 0.8, d.z);
    t.press();
  }
  ok(t.tours.herd.every((d) => d.fed) && g.toursOf(t.s).best.reindeer !== undefined, "with lichen in hand E feeds each reindeer instead of mounting it");
  for (const d of t.tours.herd) Object.assign(d, { eatT: 0, rest: 0 });
  ok(offers(t.s)?.id === "ride:mount", "with empty hands the same reindeer can be ridden");
}
{
  const t = open();
  rideToFarm(t);
  const e = t.tours.sites.entrance;
  t.stand(e.x, e.z);
  ok(offers(t.s)?.id === "tours:home", "the shuttle home waits right after the sleigh ride");
  const home = open(t.s);
  home.tours.active = t.tours.active;
  home.stand(e.x + 1000, e.z);
  ok(home.tours.shuttleHome(home.s) && home.s.player.mode === "drive", "and it drives off");
}
{
  const t = open();
  rideToFarm(t);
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
for (const [id, hour, sled] of [
  ["husky", 10],
  ["safari", 10],
  ["reindeer", 10],
  ["aurora", 20, true],
  ["aurora", 20, false],
]) {
  const name = sled === false ? "aurora by minibus" : id;
  const t = open(undefined, hour);
  g.book(t.s, id, sled);
  const ticket = JSON.stringify(g.toursOf(t.s).booked);
  if (sled === false) t.tours.shuttleToTour(t.s);
  else {
    t.at(id);
    t.press();
  }
  t.run(1);
  ok(t.tours.active?.kind === id && !g.toursOf(t.s).booked, `${name}: the tour starts with the ticket`);
  const back = open(g.deserialize(g.serialize(t.s)), hour);
  back.run(DT);
  const kept = g.toursOf(back.s);
  ok(JSON.stringify(kept.booked) === ticket && !kept.riding && kept.rideHome, `${name}: a tour cut short by a reload gives the ticket and the shuttle back`);
  back.run(5);
  ok(back.said.filter((x) => /ticket is good/.test(x)).length === 1, `${name}: and says so once`);
}
{
  const t = open();
  t.at("safari");
  t.press();
  t.run(1);
  g.driveOf(t.s).vehicles.find((v) => v.id === t.tours.active.vehId).damage = 100;
  t.run(10, () => !t.tours.active);
  t.lost("a wrecked rental");
}
{
  const t = open();
  t.at("husky");
  t.press();
  t.run(1);
  Object.assign(t.tours.active.run, { phase: "off", offT: 151 });
  t.lost("leaving the dogs");
}
{
  const t = open();
  t.at("reindeer");
  t.press();
  t.run(1);
  t.s.player.mode = "crashed";
  t.run(DT);
  t.stand(t.s.player.x + 500, t.s.player.z);
  t.lost("coming off the sleigh");
}
{
  const t = open();
  t.at("husky");
  t.press();
  t.run(1);
  t.s.blackout = {};
  t.tours.tick(t.s, DT);
  t.s.blackout = null;
  t.lost("a blackout");
}
{
  const first = open();
  first.at("husky");
  first.press();
  first.run(1);
  const second = g.newState();
  g.toursOf(second).riding = { id: "safari", paid: 40 };
  first.tours.tick(second, DT);
  ok(!first.tours.active && g.toursOf(second).booked?.id === "safari", "playing another character does not carry the first one's tour over");
}
{
  const t = open();
  rideToFarm(t);
  const back = open(g.deserialize(g.serialize(t.s)));
  back.run(DT);
  ok(!g.toursOf(back.s).booked, "a finished ride gives no second ticket");
}

{
  const r = new g.TourRemotes();
  const path = { xs: [0, 1000], zs: [0, 0], cum: [0, 1000], len: 1000, closed: false };
  const waits = (secs) => {
    for (let i = 0; i < secs; i++) {
      r.receive(5, "prog", [10, 0, 0, 0, 0, 0, 0]);
      r.update(1, path, 500, 1000, () => true);
    }
    return r.startBusy();
  };
  ok(waits(60), "a friend's convoy at the start keeps mine waiting");
  ok(!waits(240), "but not for ever");
  r.receive(5, "leave", [10]);
  ok(!waits(1), "nor by leaving and coming back");
  r.receive(5, "leave", [10]);
  for (let i = 0; i < 400; i++) r.update(1, path, 500, 1000, () => true);
  ok(waits(5), "their next tour much later counts again");
}

if (bad) process.exit(1);

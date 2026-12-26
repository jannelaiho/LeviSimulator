import { bundle } from "./helpers/bundle.mjs";

const M = await bundle(`
export { newState, day } from "./src/sim/state.ts";
export { applyBrawlCommand, stepBrawl, BUST_CUFF, BUST_TALK, BUST_RELEASE } from "./src/sim/brawl.ts";
export { brawlState } from "./src/sim/brawlState.ts";
export { wantedOf, wantedStars, tickWanted, SEARCH_AT } from "./src/sim/wanted.ts";
export { applyDriveCommand, driveOf, licenceBanned, makeVehicle, tickDrive, LICENCE_BAN_MIN, NO_LICENCE_FINE } from "./src/sim/vehicle.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0, collide: () => false, isOnRoad: () => true, pisteAt: () => null, features: { venues: [], spawns: [] } };
const DT = 0.1;
const STILL = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };

const arrested = (stars, money = 1000) => {
  const s = M.newState(0, 0, 7);
  s.player.mode = "walk";
  s.stats.money = money;
  const w = M.wantedOf(s);
  w.phase = "chase";
  w.level = stars;
  M.brawlState(s).heat = 60;
  M.applyBrawlCommand(s, { a: "arrested" }, world);
  return s;
};
const serve = (s) => {
  for (let t = 0; t < M.BUST_CUFF + M.BUST_TALK + M.BUST_RELEASE + 1; t += DT) M.stepBrawl(s, world, DT);
};

{
  const s = arrested(2);
  ok(s.stats.money === 1000 && !!s.wanted.bust, "being caught costs nothing before the talk");
  serve(s);
  ok(s.stats.money === 700, `a two-star arrest takes €300 (€${s.stats.money} of €1000 left)`);
  ok(!s.wanted.bust && s.wanted.phase === "none" && s.brawl.heat === 0 && M.wantedStars(s) === 0, "after the release nobody is looking for the player");
  ok(s.wanted.arrests === 1, "and one arrest is on record");
}
{
  const s = arrested(3);
  serve(s);
  ok(s.stats.money === 600, `three stars cost €100 more (€${s.stats.money} left)`);
  s.wanted.phase = "chase";
  s.wanted.level = 3;
  M.applyBrawlCommand(s, { a: "arrested" }, world);
  serve(s);
  ok(s.stats.money === 150, `the second arrest costs €50 more than the first (€${s.stats.money} left)`);
}
{
  const s = arrested(3, 40);
  serve(s);
  ok(s.stats.money === 0, `a fine takes no more than the wallet holds (€${s.stats.money})`);
}

{
  const s = M.newState(0, 0, 7);
  s.player.mode = "walk";
  const w = M.wantedOf(s);
  Object.assign(w, { phase: "chase", level: 2, spotted: true });
  M.brawlState(s).heat = 60;
  const run = (seconds) => {
    for (let t = 0; t < seconds; t += DT) M.tickWanted(s, world, DT);
  };
  run(M.SEARCH_AT - 1);
  ok(w.phase === "chase", "a chase goes on for a few seconds after they lose sight");
  run(2);
  ok(w.phase === "search", "then they search");
  run(120);
  ok((w.phase === "lost" || w.phase === "none") && w.level === 0, `whoever stays hidden for two minutes is let go (${w.phase})`);
  ok(M.wantedStars(s) === 0, "without stars");
}

const breathTest = (intox, money = 1000, { banned = false, kind = "car", heat = 0, stolen = false, snow = 0 } = {}) => {
  const s = M.newState(0, 0, 7);
  s.stats.money = money;
  s.stats.intox = intox;
  const d = M.driveOf(s);
  d.seeded = true;
  const v = M.makeVehicle(s, kind, 0, 0, 0, "#334455", world);
  v.snow = v.screen = snow;
  v.stolen = stolen;
  d.heat = heat;
  if (banned) d.licenceUntil = s.time + 60;
  d.current = v.id;
  s.player.mode = "drive";
  d.police = {
    phase: "stop",
    x: 6,
    z: 0,
    yaw: 0,
    speed: 0,
    idx: 0,
    t: 0,
    stopT: 0,
    seq: { stage: "walk", t: 0, walk: 1, impound: -1, carX: 0, carZ: 0, carYaw: 0 },
  };
  for (let t = 0; t < 5; t += DT) M.tickDrive(s, STILL, world, DT);
  return { s, d, v };
};
{
  const { s, d, v } = breathTest(0);
  ok(s.stats.money === 1000 && !v.impounded && d.licenceBanDay !== M.day(s), "a sober driver goes on, unfined");
}
{
  const { s, d, v } = breathTest(40);
  ok(s.stats.money === 300, `a drunk driver pays at once what the fine takes, at most 70% of the wallet (€${s.stats.money} of €1000 left)`);
  ok(d.licenceBanDay === M.day(s), "loses the licence for the day");
  ok(v.impounded, "and the car");
  ok(M.licenceBanned(s), "from now on the licence is gone");
  s.time += M.LICENCE_BAN_MIN - 1;
  M.tickDrive(s, STILL, world, DT);
  ok(M.licenceBanned(s), "it is gone for the whole time");
  s.time += 1;
  s.events.length = 0;
  M.tickDrive(s, STILL, world, DT);
  ok(!M.licenceBanned(s) && s.events.length === 1, "then it is back and the player is told once");
  M.tickDrive(s, STILL, world, DT);
  ok(s.events.length === 1, "and not again");
}
{
  const { s, d, v } = breathTest(0, 1000, { banned: true });
  ok(d.police.seq?.noLicence === true, "the officer talks about the licence");
  ok(s.stats.money === 1000 - M.NO_LICENCE_FINE && !v.impounded, `driving without a licence costs one fine and the car stays (€${s.stats.money} left)`);
  ok(M.licenceBanned(s), "and the licence is still gone");
}
ok(breathTest(0, 30.5, { banned: true }).s.stats.money === 0.5, "a fine takes no more than the wallet holds");
{
  const { s, d } = breathTest(0, 1000, { banned: true, kind: "kicksled" });
  ok(s.stats.money === 1000 && !d.police.seq?.noLicence, "a kick sled needs no licence");
}
ok(!M.licenceBanned(breathTest(40, 1000, { kind: "kicksled" }).s), "and nobody loses the licence on one");
ok(breathTest(0, 1000, { banned: true, snow: 1 }).s.stats.money === 1000 - M.NO_LICENCE_FINE, "snow on the windows adds no second fine");
{
  const { s, v } = breathTest(0, 1000, { banned: true, stolen: true, heat: 60 });
  ok(v.impounded && s.stats.money === 800, "a hot stolen car is still taken away");
}
{
  const s = M.newState(0, 0, 7);
  M.driveOf(s).licenceBanDay = M.day(s);
  ok(!M.licenceBanned(s), "a save from before the ban counted is not punished");
}
{
  const s = M.newState(0, 0, 7);
  const d = M.driveOf(s);
  d.seeded = true;
  d.licenceUntil = s.time + 60;
  s.player.mode = "walk";
  M.applyDriveCommand(s, { a: "enterProp", propId: 1, kind: "car", x: 1, z: 0, yaw: 0, color: "#334455" }, world);
  ok(s.player.mode === "drive", "a player without a licence can still take a car");
}
const driveFor = (minutes, { banned, road = true, seed = 7 }) => {
  const s = M.newState(0, 0, seed);
  s.stats.money = 1000;
  const d = M.driveOf(s);
  d.seeded = true;
  const w = { ...world, isOnRoad: () => road };
  const v = M.makeVehicle(s, "car", 0, 0, 0, "#334455", w);
  v.snow = v.screen = 0;
  d.current = v.id;
  s.player.mode = "drive";
  let stops = 0;
  let x = 0;
  let before = null;
  for (let t = 0; t < minutes * 60; t += DT) {
    if (banned) d.licenceUntil = s.time + 60;
    if (!d.police) x += 15 * DT;
    v.x = s.player.x = x;
    v.speed = v.vx = d.police ? 0 : 15;
    M.tickDrive(s, STILL, w, DT);
    if (d.police?.phase === "stop" && before !== "stop") stops++;
    before = d.police?.phase ?? null;
    if (before === "leave") d.police = null;
  }
  return { stops, money: s.stats.money };
};
{
  const runs = [1, 2, 3, 4, 5].map((seed) => driveFor(12, { banned: true, seed }));
  const stops = runs.map((r) => r.stops);
  ok(Math.min(...stops) >= 1, `police stop a driver without a licence during a ban (${stops} stops in 12 minutes)`);
  ok(Math.max(...stops) <= 4, "but leave time to drive between two stops");
  ok(
    runs.every((r) => r.money === 1000 - r.stops * M.NO_LICENCE_FINE),
    `each stop is one fine (€${runs.map((r) => r.money)} left)`,
  );
  const free = [1, 2, 3, 4, 5].reduce((n, seed) => n + driveFor(12, { banned: false, seed }).stops, 0);
  const wild = [1, 2, 3, 4, 5].reduce((n, seed) => n + driveFor(12, { banned: true, road: false, seed }).stops, 0);
  const all = stops.reduce((n, k) => n + k, 0);
  ok(free < all / 2 && wild < all / 2, `with a licence, or off the roads, they mostly leave the driver alone (${free} and ${wild} against ${all})`);
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

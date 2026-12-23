import { bundle } from "./helpers/bundle.mjs";

const M = await bundle(`
export { newState, day } from "./src/sim/state.ts";
export { applyBrawlCommand, stepBrawl, BUST_CUFF, BUST_TALK, BUST_RELEASE } from "./src/sim/brawl.ts";
export { brawlState } from "./src/sim/brawlState.ts";
export { wantedOf, wantedStars, tickWanted, SEARCH_AT } from "./src/sim/wanted.ts";
export { driveOf, makeVehicle, tickDrive } from "./src/sim/vehicle.ts";
`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0, collide: () => false, isOnRoad: () => true, pisteAt: () => null, features: { venues: [], spawns: [] } };
const DT = 0.1;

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

const breathTest = (intox, money = 1000) => {
  const s = M.newState(0, 0, 7);
  s.stats.money = money;
  s.stats.intox = intox;
  const d = M.driveOf(s);
  d.seeded = true;
  const v = M.makeVehicle(s, "car", 0, 0, 0, "#334455", world);
  v.snow = v.screen = 0;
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
  const input = { forward: 0, right: 0, run: false, jump: false, camYaw: 0 };
  for (let t = 0; t < 5; t += DT) M.tickDrive(s, input, world, DT);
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
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

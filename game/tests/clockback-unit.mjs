// Joining a room sets the trip's clock to the room's, sometimes hours back (src/net/worldClock.ts): waits must not grow by those hours.
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { WorldClock, worldMinutes, worldShift } from "./src/net/worldClock.ts";
      export { newState, skipTime } from "./src/sim/state.ts";
      export { sleep } from "./src/sim/stats.ts";
      export { bannedAt, brawlState, thrownOutOf } from "./src/sim/brawl.ts";
      export { applyBumCommand, bumOf } from "./src/sim/bum.ts";
      export { crimeOf, spawnTaken } from "./src/sim/crime.ts";
      export { liveChain, styleOf } from "./src/sim/tricks.ts";
      export { hopWait } from "./src/sim/hop.ts";
      export { minigamesOf } from "./src/sim/minigames.ts";
      export { carryOf } from "./src/sim/carry.ts";
      export { iceOf } from "./src/sim/ice.ts";
      export { driveOf, licenceBanned } from "./src/sim/vehicle.ts";
      export { markPolice, policeMarks, POLICE_FADE_MIN, strikeVenue, venueStrikes, VENUE_FADE_MIN } from "./src/sim/rep.ts";
      export { thingsOf } from "./src/things/sim.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const check = (ok, name, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
  if (!ok) bad++;
};

const now = Date.now();
const roomDay = ((m.worldMinutes(now) % 1440) + 1440) % 1440;
const HOURS_BACK = 5;
const clock = new m.WorldClock();
clock.debugOffsetMs = ((8 * 60 - roomDay) / clock.timeScale) * 1000;

const trip = () => {
  const s = m.newState(0, 0, 1);
  s.time = 3 * 1440 + (8 + HOURS_BACK) * 60;
  return s;
};
const fill = (s) => {
  const b = m.brawlState(s);
  (b.barOut ??= {}).bar = s.time + 60;
  b.bans.club = s.time + 30;
  m.crimeOf(s).taken.shelf = s.time + 90;
  m.crimeOf(s).tills.shop = s.time + 1440;
  m.crimeOf(s).ground.push({ t: s.time });
  m.bumOf(s).asked["7"] = s.time;
  m.bumOf(s).mooch = 3;
  const st = m.styleOf(s);
  Object.assign(st, { chain: 500, combo: 2, lastT: s.time });
  m.iceOf(s).holes.push({ id: 1, x: 0, z: 0, r: 1, t0: s.time, level: 0, kind: "auger" });
  m.iceOf(s).wrecks.push({ kind: "car", color: 0, x: 0, z: 0, yaw: 0, level: 0, t0: s.time });
  m.carryOf(s).ground.push({ t: s.time });
  m.minigamesOf(s).showT = s.time;
  m.markPolice(s);
  m.driveOf(s).licenceUntil = s.time + 40;
  m.strikeVenue(s, "bar");
  m.thingsOf(s).fed.fire = s.time + 120;
  m.thingsOf(s).lit.grill = s.time + 120;
  s.cooldown.hop = s.time;
  return s;
};

const s = fill(trip());
const before = s.time;
clock.sync(s, now, true);
const back = before - s.time;
check(Math.abs(back - HOURS_BACK * 60) < 2, "joining the room set the clock back", `${back.toFixed(1)} min`);

check(m.thrownOutOf(s, "bar") && m.bannedAt(s, "club") && m.spawnTaken(s, "shelf"), "a wait that was still running still runs");
check(m.liveChain(s) === 500, "a trick chain survives the join");
check(m.hopWait(s) > 0, "a teleport is still recharging");
check(m.venueStrikes(s, "bar") === 1, "a throw-out is remembered");
s.time += 12;
check(m.hopWait(s) === 0, "a teleport recharges on time");
check(m.liveChain(s) === 0, "a trick chain ends after its few seconds");
s.time += 20;
check(!m.bannedAt(s, "club"), "a ban ends on time");
check(m.licenceBanned(s), "a lost driving licence is still gone");
s.time += 30;
check(!m.licenceBanned(s), "a lost driving licence comes back on time");
check(!m.thrownOutOf(s, "bar"), "a throw-out ends on time");
s.time += 30;
check(!m.spawnTaken(s, "shelf"), "a taken thing comes back on time");
for (const [name, until] of [
  ["a fed fire", m.thingsOf(s).fed.fire],
  ["a lit grill", m.thingsOf(s).lit.grill],
])
  check(Math.abs(until - s.time - 28) < 0.01, `${name} burns down on time`);
for (const [name, from] of [
  ["a hole in the ice", m.iceOf(s).holes[0].t0],
  ["a sunk car", m.iceOf(s).wrecks[0].t0],
  ["a dropped weapon", m.crimeOf(s).ground[0].t],
  ["a dropped drink", m.carryOf(s).ground[0].t],
  ["a fish shown off", m.minigamesOf(s).showT],
  ["asking a smoker", m.bumOf(s).asked["7"]],
])
  check(Math.abs(s.time - from - 92) < 0.01, `${name} keeps its age`);
check(m.crimeOf(s).tills.shop - s.time <= 1440 - 92 + 0.01, "a robbed till fills on time");
m.applyBumCommand(s, { a: "bum", who: 7, role: "adult", smoker: true, drunk: 0 });
check(m.bumOf(s).mooch === 1, "smokers forget earlier asking", `mooch ${m.bumOf(s).mooch}`);
s.time += m.VENUE_FADE_MIN - 92;
check(m.venueStrikes(s, "bar") === 0, "a strike fades after a day");
check(m.policeMarks(s) === 1, "a police mark is remembered");
s.time += m.POLICE_FADE_MIN - m.VENUE_FADE_MIN;
check(m.policeMarks(s) === 0, "a police mark fades after two days");

const f = trip();
f.time = 3 * 1440 + 3 * 60;
fill(f);
const until = m.brawlState(f).barOut.bar;
const c2 = new m.WorldClock();
c2.debugOffsetMs = clock.debugOffsetMs;
c2.sync(f, now, true);
check(f.time > 3 * 1440 + 7 * 60 && m.brawlState(f).barOut.bar === until, "a clock set forward leaves the waits alone");

const empty = trip();
const c3 = new m.WorldClock();
c3.debugOffsetMs = clock.debugOffsetMs;
c3.sync(empty, now, true);
check(Math.abs(before - empty.time - HOURS_BACK * 60) < 2, "a fresh trip without any of these joins too");

const lost = trip();
const c4 = new m.WorldClock();
c4.debugOffsetMs = clock.debugOffsetMs;
c4.sync(lost, now, false);
check(c4.dayShift === 0, "a trip that never joined has its own days");
c4.sync(lost, now, true);
const shift = c4.dayShift;
c4.sync(lost, now, false, true);
check(shift > 0 && c4.dayShift === shift, "a lost connection keeps the room's day");
check(m.worldShift() === shift * 1440, "a forced happening is named by the room's day, also offline");
const asleep = lost.time;
m.sleep(lost);
check(m.skipTime(lost, 180) === 0 && lost.time === asleep, "no sleep or blackout skips hours meanwhile, so no race ends that is still to come in the room");
c4.sync(lost, now, true);
check(c4.dayShift === shift, "and so does coming back");
c4.sync(lost, now, false, false);
check(c4.dayShift === 0 && !lost.clockShared, "who chooses to play alone gets their own days and nights");
check(m.worldShift() === 0, "and by the trip's own days when playing alone");
c4.sync(lost, now, false, true);
check(c4.dayShift === 0, "until the room answers again");
c4.sync(lost, now, true);
c4.sync(trip(), now, false, true);
check(c4.dayShift === 0, "another trip begun offline has its own days");

process.exit(bad ? 1 : 0);

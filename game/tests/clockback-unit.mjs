// Joining a room sets the trip's clock to the room's, sometimes hours back (src/net/worldClock.ts): waits must not grow by those hours.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { WorldClock, worldMinutes } from "./src/net/worldClock.ts";
      export { newState } from "./src/sim/state.ts";
      export { bannedAt, brawlState, thrownOutOf } from "./src/sim/brawl.ts";
      export { applyBumCommand, bumOf } from "./src/sim/bum.ts";
      export { crimeOf, spawnTaken } from "./src/sim/crime.ts";
      export { liveChain, styleOf } from "./src/sim/tricks.ts";
      export { iceOf } from "./src/sim/ice.ts";
      export { strikeVenue, venueStrikes, VENUE_FADE_MIN } from "./src/sim/rep.ts";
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
  m.strikeVenue(s, "bar");
  m.thingsOf(s).fed.fire = s.time + 120;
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
check(m.venueStrikes(s, "bar") === 1, "a throw-out is remembered");
s.time += 12;
check(m.liveChain(s) === 0, "a trick chain ends after its few seconds");
s.time += 20;
check(!m.bannedAt(s, "club"), "a ban ends on time");
s.time += 30;
check(!m.thrownOutOf(s, "bar"), "a throw-out ends on time");
s.time += 30;
check(!m.spawnTaken(s, "shelf"), "a taken thing comes back on time");
check(s.time - m.thingsOf(s).fed.fire < 0 && m.thingsOf(s).fed.fire - s.time <= 120 - 92 + 0.01, "a fed fire burns down on time");
check(s.time - m.iceOf(s).holes[0].t0 >= 92 && s.time - m.crimeOf(s).ground[0].t >= 92, "holes in the ice and dropped things keep their age");
check(m.crimeOf(s).tills.shop - s.time <= 1440 - 92 + 0.01, "a robbed till fills on time");
m.applyBumCommand(s, { a: "bum", who: 7, role: "adult", smoker: true, drunk: 0 });
check(m.bumOf(s).mooch === 1, "smokers forget earlier asking", `mooch ${m.bumOf(s).mooch}`);
s.time += m.VENUE_FADE_MIN - 92;
check(m.venueStrikes(s, "bar") === 0, "a strike fades after a day");

const f = trip();
f.time = 3 * 1440 + 3 * 60;
fill(f);
const until = m.brawlState(f).barOut.bar;
const c2 = new m.WorldClock();
c2.debugOffsetMs = clock.debugOffsetMs;
c2.sync(f, now, true);
check(f.time > 3 * 1440 + 7 * 60 && m.brawlState(f).barOut.bar === until, "a clock set forward leaves the waits alone");

const empty = trip();
new m.WorldClock().sync(empty, now, true);
check(Number.isFinite(empty.time), "a fresh trip without any of these joins too");

process.exit(bad ? 1 : 0);

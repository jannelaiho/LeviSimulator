// (policeintel) Node unit checks for src/sim/policeIntel.ts (no browser): LKP updates from sightings / reports,
// confidence decay, behaviour states, view range, line of sight + view cone, the door they saw you take, and the
// search plan.   node tests/policeintel-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
import {
  newIntel,
  tickIntel,
  sighted,
  crimeScene,
  report,
  applyReport,
  seeing,
  sinceSeen,
  confidence,
  enteredDoor,
  intelPhase,
  searchFor,
  sightRange,
  canSeeFrom,
  searchPoints,
  roadCheckRate,
  SEE_GRACE,
  SEARCH_FOR,
  VIEW_MIN,
  VIEW_MAX,
  ROAD_CHECK_BASE,
  ROAD_CHECK_HEAT_FROM,
  ROAD_CHECK_HEAT_SCALE,
  ROAD_CHECK_SNOWY,
  ROAD_CHECK_SPEED,
  SP_LKP,
  SP_AHEAD,
  SP_DOOR,
  SP_CAR,
  SP_RING,
} from "../src/sim/policeIntel.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const near = (a, b, e = 1e-6) => Math.abs(a - b) <= e;
const step = (it, s, dt = 0.1) => {
  let ch = false;
  for (let t = 0; t < s - 1e-9; t += dt) ch = tickIntel(it, dt) || ch;
  return ch;
};

// --- crime scene + respond
{
  const it = newIntel(0, 0);
  crimeScene(it, 100, 50);
  ok(it.x === 100 && it.z === 50 && it.src === "crime", "crime scene sets the LKP");
  ok(!seeing(it), "a crime report is not a sighting");
  ok(intelPhase("chase", false, it) === "respond", "chase, never spotted, not seeing -> respond");
  ok(intelPhase("none", false, it) === "none" && intelPhase("lost", true, it) === "giveup", "none / lost -> none / giveup");
}

// --- sighting -> pursue, lose sight -> search
{
  const it = newIntel(0, 0);
  sighted(it, 10, 0);
  ok(seeing(it) && intelPhase("chase", true, it) === "pursue", "sighted -> pursue");
  step(it, 0.5);
  sighted(it, 12, 0); // moving +x at 4 m/s
  ok(it.vx > 1 && Math.abs(it.vz) < 1e-9, `velocity estimated from sightings (vx ${it.vx.toFixed(2)})`);
  step(it, SEE_GRACE + 0.1);
  ok(!seeing(it), "no sighting for SEE_GRACE s -> not seeing");
  ok(intelPhase("chase", true, it) === "search", "lost sight mid-chase -> search behaviour");
  ok(intelPhase("search", true, it) === "search", "search phase -> search");
  ok(it.x === 12 && it.z === 0, "LKP stays where they last saw you (not where you are)");
  ok(near(sinceSeen(it), SEE_GRACE + 0.1, 1e-6), "sinceSeen counts up");
}

// --- confidence decays
{
  const it = newIntel(0, 0);
  sighted(it, 0, 0);
  const c0 = confidence(it);
  step(it, 25);
  ok(c0 === 1 && confidence(it) < 0.4 && confidence(it) > 0.3, `confidence decays (${confidence(it).toFixed(2)} after 25 s)`);
}

// --- witness reports: delayed, offset, ignored while seeing, better info wins
{
  const it = newIntel(0, 0);
  sighted(it, 0, 0);
  report(it, "witness", 50, 0, 10, 0, 3);
  sighted(it, 0, 0);
  ok(it.pend.length === 0, "a report still on its way is dropped when they see you themselves");
  step(it, 2); // not seeing any more
  report(it, "witness", 50, 0, 10, Math.PI / 2, 3);
  ok(it.x === 0, "witness report not applied before its delay");
  step(it, 2.9);
  ok(it.x === 0, "…still not at 2.9 s");
  step(it, 0.2);
  // fresh-ish sighting (4 s old, conf ~0.85) beats a witness (0.6)
  ok(it.x === 0, "a recent sighting beats a witness report (more confident)");
  step(it, 20);
  report(it, "witness", 50, 0, 10, Math.PI / 2, 3);
  const changed = step(it, 3.2);
  ok(
    changed && near(it.x, 50, 1e-6) && near(it.z, 10, 1e-6) && it.src === "witness",
    `old sighting: witness report lands, offset by its error (${it.x.toFixed(1)}, ${it.z.toFixed(1)})`,
  );
  ok(intelPhase("chase", true, it) === "search", "a report doesn't count as seeing");
  // noise is weaker than a fresh witness
  ok(!applyReport(it, "noise", 200, 0, 20), "noise doesn't override a fresh witness report");
  step(it, 60);
  ok(applyReport(it, "noise", 200, 0, 20) && it.x === 200, "…but does override a stale one");
  // bounded queue
  for (let i = 0; i < 20; i++) report(it, "noise", i, 0, 5, 0, 10);
  ok(it.pend.length <= 20, `pending queue bounded (${it.pend.length / 5} reports)`);
}

// --- generation bumps only on a real move
{
  const it = newIntel(0, 0);
  const g0 = it.gen;
  sighted(it, 1, 0);
  ok(it.gen === g0, "small move: same plan generation");
  sighted(it, 30, 0);
  ok(it.gen === g0 + 1, "big move: new plan generation");
}

// --- doors: only if seen going in
{
  const it = newIntel(0, 0);
  sighted(it, 100, 100);
  step(it, 1);
  ok(enteredDoor(it, "bar1", 105, 100) && it.door?.id === "bar1" && it.x === 105, "seen near the door a second ago -> they know the door");
  const it2 = newIntel(0, 0);
  sighted(it2, 100, 100);
  step(it2, 6);
  ok(!enteredDoor(it2, "bar1", 105, 100) && it2.door === null, "unseen for 6 s -> they don't know which door");
  const it3 = newIntel(0, 0);
  sighted(it3, 100, 100);
  step(it3, 1);
  ok(!enteredDoor(it3, "far", 200, 100), "last seen far from that door -> unknown");
  sighted(it, 0, 0);
  ok(it.door === null, "seen again outside: door forgotten");
}

// --- search duration scales with level
ok(searchFor(1) < searchFor(2) && searchFor(2) < searchFor(3), `search duration by level ${SEARCH_FOR.slice(1).join("/")} s`);
ok(searchFor(0) === searchFor(1) && searchFor(9) === searchFor(3), "level clamped to 1..3");

// --- roadside response: a single petty theft stays on the record without an eager dispatch
{
  const clean = roadCheckRate({ heat: 0, intox: 0, snowy: false, speed: 8 });
  const theft = roadCheckRate({ heat: 8, intox: 0, snowy: true, speed: 8 });
  const threshold = roadCheckRate({ heat: ROAD_CHECK_HEAT_FROM, intox: 0, snowy: true, speed: 8 });
  const repeat = roadCheckRate({ heat: ROAD_CHECK_HEAT_FROM + 10, intox: 0, snowy: true, speed: 8 });
  const serious = roadCheckRate({ heat: 40, intox: 0, snowy: false, speed: 8 });
  const drunk = roadCheckRate({ heat: 0, intox: 60, snowy: false, speed: 8 });
  const fast = roadCheckRate({ heat: 0, intox: 0, snowy: false, speed: 30 });
  ok(clean === ROAD_CHECK_BASE, "clean driving keeps the rare random check");
  ok(theft === threshold && threshold === ROAD_CHECK_BASE + ROAD_CHECK_SNOWY, "one car theft adds no dispatch hazard below the heat floor");
  ok(near(repeat - threshold, 10 * ROAD_CHECK_HEAT_SCALE), "repeated offences make a response likelier");
  ok(serious > repeat && drunk > clean && fast === ROAD_CHECK_BASE + ROAD_CHECK_SPEED, "serious heat, drunk and fast driving still bring police");
}

// --- view range
{
  const day = sightRange({ night: false, blizzard: 0, driving: false, piste: false });
  const night = sightRange({ night: true, blizzard: 0, driving: false, piste: false });
  const car = sightRange({ night: true, blizzard: 0, driving: true, piste: false });
  const piste = sightRange({ night: false, blizzard: 0, driving: false, piste: true });
  const bliz = sightRange({ night: true, blizzard: 1, driving: false, piste: false });
  ok(night < day && piste > day && car > night, `range day ${day} / night ${night} / night car ${car.toFixed(0)} / piste ${piste.toFixed(0)}`);
  ok(
    bliz >= VIEW_MIN && bliz < night && sightRange({ night: false, blizzard: 0, driving: true, piste: true }) <= VIEW_MAX,
    `blizzard night ${bliz} m, clamped`,
  );
}

// --- line of sight + cone
{
  // a building 6 m thick along x = 50, z in [-10, 10] (samples every LOS_STEP m)
  const wall = (x, z) => Math.abs(x - 50) < 3 && Math.abs(z) < 10;
  ok(canSeeFrom(0, 0, NaN, 2, 40, 0, 100, wall), "clear line -> seen");
  ok(!canSeeFrom(0, 0, NaN, 2, 80, 0, 100, wall), "wall in between -> not seen");
  ok(canSeeFrom(0, 0, NaN, 2, 80, 30, 120, wall), "round the end of the wall -> seen");
  ok(!canSeeFrom(0, 0, NaN, 2, 150, 0, 100, () => false), "out of range -> not seen");
  // yaw 0 faces -z; target at +z (behind)
  ok(!canSeeFrom(0, 0, 0, 1.9, 0, 40, 100, () => false), "behind them, far -> not seen");
  ok(
    canSeeFrom(0, 0, 0, 1.9, 0, 10, 100, () => false),
    "behind them, close -> noticed",
  );
  ok(
    canSeeFrom(0, 0, 0, 1.9, 0, -40, 100, () => false),
    "in front -> seen",
  );
  const post = (x, z) => Math.hypot(x - 40, z) < 0.8; // a lamp post right on the line
  ok(canSeeFrom(0, 0, NaN, 2, 80, 0, 100, post), "a lone lamp post doesn't hide you");
  const trees = (x, z) => [20, 40, 60].some((tx) => Math.hypot(x - tx, z) < 0.8); // three trees in a row
  ok(!canSeeFrom(0, 0, NaN, 2, 80, 0, 100, trees), "a stand of trees does");
  let calls = 0;
  canSeeFrom(0, 0, NaN, 2, 0, 100, 120, () => (calls++, false));
  ok(calls <= 50, `bounded LOS samples (${calls} for 100 m)`);
}

// --- search plan
{
  const it = newIntel(0, 0);
  sighted(it, 0, 0);
  step(it, 0.5);
  sighted(it, 3, 0); // running +x
  const cand = [20, 5, SP_DOOR, 7, -20, 5, SP_DOOR, 8, 10, -6, SP_CAR, 0, 500, 0, SP_DOOR, 9];
  const out = [],
    scr = [];
  const n = searchPoints(it, cand, 8, 1, out, scr);
  ok(n === 8 && out.length === 32, "plan has the asked-for number of spots");
  ok(out[2] === SP_LKP && out[0] === 3 && out[1] === 0, "first spot = the LKP");
  ok(out[6] === SP_AHEAD && out[4] > 3, "then ahead along the way they ran");
  const kinds = [];
  for (let i = 0; i < n; i++) kinds.push(out[i * 4 + 2]);
  const subs = [];
  for (let i = 0; i < n; i++) subs.push(out[i * 4 + 3]);
  ok(subs.includes(7) && subs.includes(8) && !subs.includes(9), "nearby doors in, far door out");
  ok(subs.indexOf(7) < subs.indexOf(8), "the door ahead comes before the one behind");
  ok(kinds.includes(SP_CAR) && kinds.includes(SP_RING), "parked car + ring spots");
  const out2 = [];
  searchPoints(it, cand, 8, 1, out2, scr);
  ok(out2.join() === out.join(), "deterministic");
  // seen door first
  sighted(it, 100, 100);
  step(it, 1);
  enteredDoor(it, "bar", 104, 100);
  searchPoints(it, [], 4, 1, out, scr);
  ok(out[2] === SP_LKP && out[6] === SP_DOOR && out[7] === -1, "door seen going in = right after the LKP");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

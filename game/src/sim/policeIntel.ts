/**
 * (policeintel) What the poliisi KNOW about you, as opposed to where you are. A small, pure, deterministic
 * knowledge model used by the wanted level (sim/wanted.ts), the on-foot force (src/npc/police.ts) and the drive
 * pursuit van (sim/vehicle.ts). No imports beyond types: unit-tested in Node (tests/policeintel-unit.mjs).
 *
 * The police hold a "last known position" (LKP): where, when, how sure (confidence decays with age) and the way
 * the suspect was last seen moving. It only changes with information:
 *  - sight:   an officer / police vehicle with a clear line of sight within its view range (sighted)
 *  - crime:   the original crime scene when heat is first raised (crimeScene)
 *  - witness: a bystander phones it in after a short delay, a few metres off (report)
 *  - noise:   gunshots, firecrackers, the horn, a crash: a rough position (report)
 * Behaviour states derive from it (intelPhase): respond (driving to the LKP), pursue (they see you), search
 * (lost sight: LKP, then fan out over plausible spots, searchPoints), giveup.
 */

export type IntelSource = "crime" | "sight" | "witness" | "noise";
export type IntelPhase = "none" | "respond" | "pursue" | "search" | "giveup";

export interface Intel {
  /** intel clock (s), advanced by tickIntel */
  now: number;
  /** last known position, when it was learned (intel clock), confidence when learned (0..1), error radius (m), source */
  x: number;
  z: number;
  at: number;
  conf: number;
  err: number;
  src: IntelSource;
  /** velocity last seen (m/s; 0 = unknown / standing) */
  vx: number;
  vz: number;
  /** last sighting (intel clock; -1e9 = never) */
  seenAt: number;
  /** queued reports: [due, x, z, err, kind(1 witness / 2 noise)] repeated, at most MAX_PEND */
  pend: number[];
  /** the venue door they saw the suspect go in through (null = didn't see) */
  door: { x: number; z: number; id: string } | null;
  /** bumps whenever the LKP moves by more than a few metres (consumers regenerate search plans) */
  gen: number;
}

// ---------------------------------------------------------------- tunables
/** a sighting younger than this = they can see you (pursue) */
export const SEE_GRACE = 1.5;
/** base view range (m), clear day, on foot in the village */
export const VIEW_BASE = 110;
/** view range limits (m) */
export const VIEW_MIN = 30;
export const VIEW_MAX = 190;
/** within this range they notice you whichever way they face */
export const NEAR_SENSE = 18;
/** half-angle of an officer's view cone (rad); vans see further round (mirrors, two people) */
export const CONE_OFFICER = 1.9;
export const CONE_VAN = 2.2;
/** line-of-sight sample spacing (m) */
export const LOS_STEP = 2;
/**
 * the line counts as blocked after this many blocked samples in a row (a building, a wall of parked cars) or this
 * many in total (a stand of trees); a lone lamp post / sign / bench doesn't hide you
 */
export const LOS_RUN = 2;
export const LOS_TOTAL = 3;
/** confidence half-life-ish (s): conf * exp(-age / CONF_TAU) */
export const CONF_TAU = 25;
/** confidence of a fresh report by source */
export const CONF_OF: Record<IntelSource, number> = { sight: 1, crime: 0.85, witness: 0.6, noise: 0.35 };
/** witness phone-call delay range (s) and how far off the reported spot is (m) */
export const WITNESS_DELAY: [number, number] = [2, 4.5];
export const WITNESS_ERR: [number, number] = [5, 14];
/** Roadside checks are a hazard per second, only once the player has a long enough trail. */
export const ROAD_CHECK_BASE = 0.0004;
/** Drive heat below this remains consequential but does not make a roadside check likelier. */
export const ROAD_CHECK_HEAT_FROM = 12;
export const ROAD_CHECK_HEAT_SCALE = 0.0008;
export const ROAD_CHECK_SNOWY = 0.0015;
export const ROAD_CHECK_SPEED = 0.01;
/** A separate, higher hazard once the driver is appreciably intoxicated. */
export const ROAD_CHECK_DRUNK_BASE = 0.008;
export const ROAD_CHECK_DRUNK_SCALE = 0.03;
export const ROAD_CHECK_DRUNK_FROM = 15;
/** seen going through a door within this many seconds / metres of the last sighting = they know where you went */
export const DOOR_SEEN_S = 2.5;
export const DOOR_SEEN_M = 25;
/** search: how long they sweep before giving up, by pursuit level (0..3) */
export const SEARCH_FOR = [0, 10, 20, 36];
/** search spots: candidates (doors, cars) within this of the LKP count */
export const SEARCH_R = 45;
const MAX_PEND = 4;

export function newIntel(x: number, z: number): Intel {
  return { now: 0, x, z, at: 0, conf: CONF_OF.crime, err: 0, src: "crime", vx: 0, vz: 0, seenAt: -1e9, pend: [], door: null, gen: 0 };
}

/** Confidence in the LKP right now. */
export function confidence(it: Intel): number {
  return it.conf * Math.exp(-Math.max(0, it.now - it.at) / CONF_TAU);
}

export interface RoadCheckConditions {
  heat: number;
  intox: number;
  snowy: boolean;
  speed: number;
}

/** Per-second chance that a visible driving offence brings a roadside check. */
export function roadCheckRate(c: RoadCheckConditions): number {
  let rate =
    c.intox > ROAD_CHECK_DRUNK_FROM
      ? ROAD_CHECK_DRUNK_BASE + ROAD_CHECK_DRUNK_SCALE * ((c.intox - ROAD_CHECK_DRUNK_FROM) / (100 - ROAD_CHECK_DRUNK_FROM))
      : ROAD_CHECK_BASE;
  rate += Math.max(0, c.heat - ROAD_CHECK_HEAT_FROM) * ROAD_CHECK_HEAT_SCALE;
  if (c.snowy) rate += ROAD_CHECK_SNOWY;
  if (Math.abs(c.speed) > 25) rate += ROAD_CHECK_SPEED;
  return rate;
}

/** They can see the suspect right now (a sighting within SEE_GRACE s). */
export function seeing(it: Intel): boolean {
  return it.now - it.seenAt < SEE_GRACE;
}

/** Seconds since the last sighting (large if never). */
export function sinceSeen(it: Intel): number {
  return it.now - it.seenAt;
}

function moveTo(it: Intel, x: number, z: number): void {
  if (Math.hypot(x - it.x, z - it.z) > 4) it.gen++;
  it.x = x;
  it.z = z;
}

/** An officer / police vehicle sees the suspect at (x, z): exact LKP, fresh, velocity estimated from the last sighting. */
export function sighted(it: Intel, x: number, z: number): void {
  const dt = it.now - it.seenAt;
  if (dt > 0.05 && dt < 2) {
    const k = Math.min(1, dt * 2);
    it.vx += ((x - it.x) / dt - it.vx) * k;
    it.vz += ((z - it.z) / dt - it.vz) * k;
  } else if (dt >= 2) {
    it.vx = 0;
    it.vz = 0;
  }
  moveTo(it, x, z);
  it.at = it.now;
  it.conf = 1;
  it.err = 0;
  it.src = "sight";
  it.seenAt = it.now;
  it.door = null;
  it.pend.length = 0; // fresher than any call still on its way
}

/** The original crime scene when heat is first raised (no pursuit yet): the call comes in straight away. */
export function crimeScene(it: Intel, x: number, z: number): void {
  moveTo(it, x, z);
  it.at = it.now;
  it.conf = CONF_OF.crime;
  it.err = 0;
  it.src = "crime";
  it.vx = it.vz = 0;
  it.door = null;
  it.pend.length = 0;
}

/**
 * Queue a report (witness phone call / a noise) at (x, z), `err` metres off in direction `ang`, arriving after
 * `delay` s. Bounded: the oldest is dropped when full.
 */
export function report(it: Intel, src: "witness" | "noise", x: number, z: number, err: number, ang: number, delay: number): void {
  if (it.pend.length >= MAX_PEND * 5) it.pend.splice(0, 5);
  it.pend.push(it.now + delay, x + Math.cos(ang) * err, z + Math.sin(ang) * err, err, src === "witness" ? 1 : 2);
}

/**
 * Apply a report that has arrived: taken unless they can see the suspect, or what they have is better
 * (more confident) than this report. Returns true if the LKP changed.
 */
export function applyReport(it: Intel, src: IntelSource, x: number, z: number, err: number): boolean {
  if (seeing(it)) return false;
  const c = CONF_OF[src];
  if (confidence(it) > c * 1.15) return false;
  moveTo(it, x, z);
  it.at = it.now;
  it.conf = c;
  it.err = err;
  it.src = src;
  it.vx = it.vz = 0;
  it.door = null;
  return true;
}

/** Advance the clock; deliver due reports. Returns true if a report changed the LKP this tick. */
export function tickIntel(it: Intel, dt: number): boolean {
  it.now += dt;
  let changed = false;
  for (let i = 0; i < it.pend.length; ) {
    if (it.pend[i] <= it.now) {
      if (applyReport(it, it.pend[i + 4] === 1 ? "witness" : "noise", it.pend[i + 1], it.pend[i + 2], it.pend[i + 3])) changed = true;
      it.pend.splice(i, 5);
    } else i += 5;
  }
  return changed;
}

/**
 * The suspect went in through a venue door (x, z). They know which one only if they saw it: a sighting within
 * DOOR_SEEN_S s, the last seen spot within DOOR_SEEN_M m of the door. Returns true if the door is now known.
 */
export function enteredDoor(it: Intel, id: string, x: number, z: number): boolean {
  if (it.now - it.seenAt <= DOOR_SEEN_S && Math.hypot(x - it.x, z - it.z) <= DOOR_SEEN_M) {
    it.door = { x, z, id };
    moveTo(it, x, z);
    it.at = it.now;
    it.vx = it.vz = 0;
    return true;
  }
  return false;
}

/** Behaviour state from the wanted phase + knowledge. */
export function intelPhase(phase: "none" | "chase" | "search" | "lost", spotted: boolean, it: Intel | null | undefined): IntelPhase {
  if (phase === "none") return "none";
  if (phase === "lost") return "giveup";
  if (phase === "search") return "search";
  if (it && seeing(it)) return "pursue";
  return spotted ? "search" : "respond";
}

/** Search duration (s) before they give up, by pursuit level. */
export function searchFor(level: number): number {
  return SEARCH_FOR[Math.max(1, Math.min(3, level | 0))];
}

/** Conditions that set how far they can see. */
export interface ViewCond {
  /** dark (night / polar night) */
  night: boolean;
  /** blizzard intensity 0..1 */
  blizzard: number;
  /** the suspect is in a vehicle (with its lights on after dark) */
  driving: boolean;
  /** the suspect is out on an open piste */
  piste: boolean;
}

/** View range (m) for spotting the suspect. */
export function sightRange(c: ViewCond): number {
  let r = VIEW_BASE;
  if (c.night) r *= 0.6;
  if (c.driving) r *= c.night ? 1.9 : 1.25; // headlights carry
  if (c.piste) r *= 1.35; // nothing to hide behind on a white slope
  r *= 1 - 0.55 * Math.max(0, Math.min(1, c.blizzard));
  return Math.max(VIEW_MIN, Math.min(VIEW_MAX, r));
}

/**
 * Can an observer at (ox, oz) facing `oyaw` (NaN = all round) see (px, pz) within `range`? Cheap checks first
 * (distance, view cone), then the line sampled every LOS_STEP m through `blocked(x, z)` (true = something solid
 * there): LOS_RUN blocked samples in a row or LOS_TOTAL in all = no line of sight. Bounded: at most range / LOS_STEP samples.
 */
export function canSeeFrom(
  ox: number,
  oz: number,
  oyaw: number,
  cone: number,
  px: number,
  pz: number,
  range: number,
  blocked: (x: number, z: number) => boolean,
): boolean {
  const dx = px - ox,
    dz = pz - oz;
  const d = Math.hypot(dx, dz);
  if (d > range) return false;
  if (d < 3) return true;
  if (d > NEAR_SENSE && Number.isFinite(oyaw)) {
    const fx = -Math.sin(oyaw),
      fz = -Math.cos(oyaw);
    const cos = (dx * fx + dz * fz) / d;
    if (cos < Math.cos(cone)) return false;
  }
  const n = Math.ceil(d / LOS_STEP);
  let run = 0,
    total = 0;
  for (let i = 1; i < n; i++) {
    const t = i / n;
    if (blocked(ox + dx * t, oz + dz * t)) {
      if (++run >= LOS_RUN || ++total >= LOS_TOTAL) return false;
    } else run = 0;
  }
  return true;
}

/** Search spot kinds (searchPoints output, every 4th number). */
export const SP_LKP = 0,
  SP_AHEAD = 1,
  SP_DOOR = 2,
  SP_CAR = 3,
  SP_RING = 4;

/** A tiny deterministic hash -> 0..1 (search ring angles; same LKP + seed = same plan). */
function hash01(a: number, b: number): number {
  let h = Math.imul((a | 0) ^ 0x9e3779b9, 0x85ebca6b) ^ Math.imul((b | 0) + 0x632be5ab, 0xc2b2ae35);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d);
  h ^= h >>> 12;
  return (h >>> 0) / 4294967296;
}

/**
 * Where to look, in order: the LKP, ahead along the direction last seen moving, the candidate spots (doors /
 * parked cars, flat [x, z, kind, sub] in `cand`) within SEARCH_R of the LKP, nearest-and-ahead first, then a
 * ring round the LKP. Writes up to `max` spots as [x, z, kind, sub] into `out` (cleared first; no other
 * allocation). Returns the count.
 */
export function searchPoints(it: Intel, cand: ArrayLike<number>, max: number, seed: number, out: number[], scratch: number[]): number {
  out.length = 0;
  const lx = it.x,
    lz = it.z;
  out.push(lx, lz, SP_LKP, 0);
  const sp = Math.hypot(it.vx, it.vz);
  const hx = sp > 0.6 ? it.vx / sp : 0,
    hz = sp > 0.6 ? it.vz / sp : 0;
  if (sp > 0.6 && max > 1) {
    const reach = Math.min(40, 10 + sp * 3);
    out.push(lx + hx * reach * 0.5, lz + hz * reach * 0.5, SP_AHEAD, 0);
    if (max > 2) out.push(lx + hx * reach, lz + hz * reach, SP_AHEAD, 0);
  }
  // candidates: score = distance, minus a bonus for being ahead of the suspect's heading
  scratch.length = 0;
  for (let i = 0; i + 3 < cand.length; i += 4) {
    const cx = cand[i],
      cz = cand[i + 1];
    const d = Math.hypot(cx - lx, cz - lz);
    if (d > SEARCH_R) continue;
    const ahead = d > 0.1 ? ((cx - lx) * hx + (cz - lz) * hz) / d : 0;
    scratch.push(d - ahead * 15, i);
  }
  // insertion sort by score (few candidates)
  for (let a = 2; a < scratch.length; a += 2) {
    const s0 = scratch[a],
      i0 = scratch[a + 1];
    let b = a - 2;
    while (b >= 0 && scratch[b] > s0) {
      scratch[b + 2] = scratch[b];
      scratch[b + 3] = scratch[b + 1];
      b -= 2;
    }
    scratch[b + 2] = s0;
    scratch[b + 3] = i0;
  }
  // the door they were seen going through comes first after the LKP
  if (it.door && out.length / 4 < max) {
    out.push(it.door.x, it.door.z, SP_DOOR, -1);
  }
  for (let a = 0; a < scratch.length && out.length / 4 < max - 2; a += 2) {
    const i = scratch[a + 1];
    out.push(cand[i], cand[i + 1], cand[i + 2], cand[i + 3]);
  }
  // ring
  const base = hash01(Math.round(lx) * 31 + seed, Math.round(lz)) * Math.PI * 2;
  for (let k = 0; out.length / 4 < max; k++) {
    const a = base + k * 2.399963; // golden angle: spreads out
    const r = 10 + 14 * hash01(k + seed, Math.round(lx + lz));
    out.push(lx + Math.cos(a) * r, lz + Math.sin(a) * r, SP_RING, 0);
  }
  return out.length / 4;
}

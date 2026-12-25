import { copyCursor, type Cursor, type RoadNet, type Weigh } from "./roads";
import { dist2 } from "../sim/dist";
import { angDiff, clamp, hash01, Rng } from "./rng";

export const TRIP = 200;
const ROAD_PER_KM = 3.2;
const SNOW_PER_KM = 0.45;
const PLOW_SLOTS = 2;
/** No car on its timetable goes faster than this. */
const FASTEST_V = 20;

const junctionWeight: Weigh = (k) => (k === "main" ? 2 : k === "street" ? 0.8 : 1);
const HAIRPIN_COS = -0.75;
/** A bus or a plough takes a hairpin, which its tail hardly gets round, only where no other main road goes on, and a narrow street between houses only where not even a hairpin does. */
const longWeight: Weigh = (k, turnCos) => (k === "main" ? 2 : 0.00001) * (turnCos < HAIRPIN_COS ? 0.001 : 1);
const isLong = (type: number): boolean => type === 2 || type === 4;
export const waysFor = (type: number): Weigh => (isLong(type) ? longWeight : junctionWeight);

export const LOOK_STEP_M = 5;
const CORNER_ANGLE = 0.45;
const CORNER_V = 10;
const SLOWEST_CORNER_V = 4.5;
export const CORNER_BRAKE = 2.2;
export const PULL_AWAY = 2;
/** How long a car keeps to its corner speed, from the corner until it has come round. */
const ROUND_S = 1.5;

export interface Corner {
  m: number;
  turn: number;
  v: number;
}

const heading = [0, 0, 0, 0];
function yawAt(net: RoadNet, c: Cursor): number {
  net.sample(c, heading);
  return Math.atan2(-heading[2], -heading[3]);
}

/** Moves the cursor just past the next corner, at most `far` metres on. `out.m` is up to one step short of the corner. */
export function nextCorner(net: RoadNet, c: Cursor, rng: Rng, far: number, out: Corner, ways: Weigh): boolean {
  let yaw = yawAt(net, c);
  for (let m = 0; m + LOOK_STEP_M <= far; m += LOOK_STEP_M) {
    net.advance(c, LOOK_STEP_M, rng, ways);
    const next = yawAt(net, c);
    const turn = angDiff(yaw, next);
    yaw = next;
    if (Math.abs(turn) < CORNER_ANGLE) continue;
    out.m = m;
    out.turn = turn;
    out.v = clamp(CORNER_V - 4 * Math.abs(turn), SLOWEST_CORNER_V, CORNER_V);
    return true;
  }
  return false;
}

/** A stretch of a trip from one corner to the next: round the corner, pull away, cruise, brake. */
class Leg {
  t = 0;
  s = 0;
  end = 0;
  to = 0;
  private roundS = 0;
  private pullS = 0;
  private cruiseS = 0;
  private brakeS = 0;
  private from = 0;
  private top = 0;

  set(t: number, s: number, end: number, from: number, to: number, top: number, roundS: number): void {
    this.t = t;
    this.s = s;
    this.end = end;
    const long = end - s;
    this.from = Math.min(from, Math.sqrt(to * to + 2 * CORNER_BRAKE * long));
    const toBrake = Math.max(0, this.from ** 2 - to ** 2) / (2 * CORNER_BRAKE);
    this.roundS = Math.min(roundS, Math.max(0, long - toBrake) / this.from);
    const left = long - this.roundS * this.from;
    this.to = Math.min(to, Math.sqrt(this.from ** 2 + 2 * PULL_AWAY * left));
    const peak = (CORNER_BRAKE * this.from ** 2 + PULL_AWAY * this.to ** 2 + 2 * PULL_AWAY * CORNER_BRAKE * left) / (PULL_AWAY + CORNER_BRAKE);
    this.top = Math.max(this.from, this.to, Math.min(top, Math.sqrt(peak)));
    this.pullS = (this.top - this.from) / PULL_AWAY;
    this.brakeS = (this.top - this.to) / CORNER_BRAKE;
    const cruise = left - (this.pullS * (this.from + this.top)) / 2 - (this.brakeS * (this.top + this.to)) / 2;
    this.cruiseS = Math.max(0, cruise) / this.top;
  }

  get endT(): number {
    return this.t + this.roundS + this.pullS + this.cruiseS + this.brakeS;
  }

  at(t: number): number {
    let u = clamp(t - this.t, 0, this.endT - this.t);
    let s = this.s;
    const round = Math.min(u, this.roundS);
    s += round * this.from;
    u -= round;
    const pull = Math.min(u, this.pullS);
    s += pull * (this.from + (pull * PULL_AWAY) / 2);
    u -= pull;
    const cruise = Math.min(u, this.cruiseS);
    s += cruise * this.top;
    u -= cruise;
    return Math.min(this.end, s + u * (this.top - (u * CORNER_BRAKE) / 2));
  }
}

const found: Corner = { m: 0, turn: 0, v: 0 };

/** Where a car on time is: the whole trip depends on its route alone, so every client gets the same. */
class Timetable {
  private readonly leg = new Leg();
  private readonly cur: Cursor = { r: 0, i: 0, dir: 1, t: 0 };
  private readonly rng = new Rng(1);
  private net!: RoadNet;
  private corners = false;
  private ways = junctionWeight;
  private vs = 0;
  private scanned = 0;

  start(net: RoadNet, sl: Slot): void {
    this.net = net;
    copyCursor(this.cur, sl.cur);
    this.rng.copy(sl.rng);
    this.corners = !sl.snow;
    this.ways = waysFor(sl.type);
    this.vs = sl.vs;
    this.scanned = 0;
    this.toNext(sl.t0, 0, sl.vs, 0);
  }

  at(t: number): number {
    while (t > this.leg.endT) this.toNext(this.leg.endT, this.leg.end, this.leg.to, ROUND_S);
    return this.leg.at(t);
  }

  private toNext(t: number, s: number, from: number, roundS: number): void {
    const far = this.corners ? this.vs * TRIP - this.scanned : 0;
    if (nextCorner(this.net, this.cur, this.rng, far, found, this.ways)) {
      const end = this.scanned + found.m;
      this.scanned = end + LOOK_STEP_M;
      this.leg.set(t, s, end, from, Math.min(this.vs, found.v), this.vs, roundS);
    } else {
      this.corners = false;
      this.leg.set(t, s, s + 2 * this.vs * TRIP, from, this.vs, this.vs, roundS);
    }
  }
}

export function hourTraffic(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  return h < 5 ? 0.25 : h < 7 ? 0.4 : h < 22 ? 1 : 0.6;
}

export interface FleetEnv {
  level(t0: number): number;
  speed(t0: number): number;
}

/** Where the player is, and how near a car has to be to matter. */
export interface Near {
  x: number;
  z: number;
  reach: number;
}

export interface Slot {
  readonly k: number;
  readonly snow: boolean;
  trip: number;
  t0: number;
  on: boolean;
  type: number;
  look: number;
  look2: number;
  vmax: number;
  vs: number;
  readonly times: Timetable;
  cur: Cursor;
  rng: Rng;
  s: number;
  x: number;
  z: number;
  dx: number;
  dz: number;
  held: boolean;
  wrecked: number;
  /** Seconds that the start of its trips is shifted by. */
  readonly shift: number;
  /** How far the player and a car can have come towards each other, on `Fleet.closed`, before it can be within reach. */
  rest: number;
}

const s4 = [0, 0, 0, 0];

function seedOf(seed: number, k: number, trip: number, salt: number): number {
  return Math.floor(hash01(seed, k * 7919 + salt, trip) * 4294967296) >>> 0;
}

export class Fleet {
  readonly slots: Slot[] = [];
  private cum: Float64Array;
  private mainCum: Float64Array;
  private snowCum: Float64Array;
  private segs: number[] = [];
  private mainSegs: number[] = [];
  private closed = 0;
  private lastT = Number.NaN;
  private lastX = 0;
  private lastZ = 0;

  constructor(
    readonly net: RoadNet,
    readonly snowNet: RoadNet,
    readonly seed: number,
  ) {
    let len = 0,
      mainLen = 0;
    const cum: number[] = [],
      mainCum: number[] = [];
    for (let s = 0; s < net.segR.length; s++) {
      if (net.shutPiece(s)) continue;
      const main = net.roads[net.segR[s]].kind === "main";
      len += net.segL[s] * (main ? 2 : 1);
      cum.push(len);
      this.segs.push(s);
      if (main) {
        mainLen += net.segL[s];
        mainCum.push(mainLen);
        this.mainSegs.push(s);
      }
    }
    this.cum = Float64Array.from(cum);
    this.mainCum = Float64Array.from(mainCum);
    let snowLen = 0;
    const snowCum: number[] = [];
    for (let s = 0; s < snowNet.segR.length; s++) snowCum.push((snowLen += snowNet.shutPiece(s) ? 0 : snowNet.segL[s]));
    this.snowCum = Float64Array.from(snowCum);
    let roadKm = 0;
    for (let s = 0; s < net.segL.length; s++) roadKm += net.segL[s] / 1000;
    const nRoad = Math.round(roadKm * ROAD_PER_KM);
    const nSnow = snowNet.segR.length ? Math.round((snowLen / 1000) * SNOW_PER_KM) : 0;
    for (let k = 0; k < nRoad + nSnow; k++)
      this.slots.push({
        k,
        snow: k >= nRoad,
        trip: Number.NaN,
        t0: 0,
        on: false,
        type: 0,
        look: 0,
        look2: 0,
        vmax: 0,
        vs: 0,
        times: new Timetable(),
        cur: { r: 0, i: 0, dir: 1, t: 0 },
        rng: new Rng(1),
        s: 0,
        x: 0,
        z: 0,
        dx: 0,
        dz: 1,
        held: false,
        wrecked: Number.NaN,
        shift: hash01(seed, k, 1) * TRIP,
        rest: 0,
      });
  }

  /** Forget every trip so the next tick sets each up again (the clock or the world time it is read from changed). */
  restart(): void {
    for (const sl of this.slots) sl.trip = Number.NaN;
  }

  netOf(sl: Slot): RoadNet {
    return sl.snow ? this.snowNet : this.net;
  }

  due(sl: Slot, t: number): number {
    return sl.times.at(t);
  }

  move(sl: Slot, d: number): void {
    this.drive(sl, sl.cur, d, sl.rng);
    sl.s += d;
  }

  private drive(sl: Slot, c: Cursor, d: number, rng: Rng): void {
    const net = this.netOf(sl),
      ways = waysFor(sl.type);
    net.advance(c, d, rng, ways);
    for (let g = 0; g < 4096 && c.t >= net.segLen(c); g++) net.advance(c, 0, rng, ways);
  }

  private readonly scout: Cursor = { r: 0, i: 0, dir: 1, t: 0 };
  private readonly scoutRng = new Rng(1);

  /** Where `move` would take it, as x, z and direction. */
  landing(sl: Slot, d: number, out: number[]): void {
    copyCursor(this.scout, sl.cur);
    this.scoutRng.copy(sl.rng);
    this.drive(sl, this.scout, d, this.scoutRng);
    this.netOf(sl).sample(this.scout, out);
  }

  place(sl: Slot): void {
    this.netOf(sl).sample(sl.cur, s4);
    sl.x = s4[0];
    sl.z = s4[1];
    sl.dx = s4[2];
    sl.dz = s4[3];
  }

  begin(sl: Slot, j: number, env: FleetEnv): void {
    sl.trip = j;
    sl.t0 = j * TRIP - sl.shift;
    const r = sl.rng;
    r.reset(seedOf(this.seed, sl.k, j, 3));
    sl.s = 0;
    sl.on = false;
    // the level is drawn first so every client agrees whether the trip runs before anything else is drawn
    const level = env.level(sl.t0);
    const runs = r.next() < level;
    const roll = r.next();
    sl.look = r.next();
    sl.look2 = r.next();
    const plow = !sl.snow && sl.k < PLOW_SLOTS;
    sl.type = sl.snow ? 3 : plow ? 4 : roll < 0.02 ? 2 : roll < 0.16 ? 1 : 0;
    const cum = sl.snow ? this.snowCum : isLong(sl.type) ? this.mainCum : this.cum;
    if (!cum.length) return;
    const x = r.next() * cum[cum.length - 1];
    let lo = 0,
      hi = cum.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cum[m] < x) lo = m + 1;
      else hi = m;
    }
    const seg = sl.snow ? lo : isLong(sl.type) ? this.mainSegs[lo] : this.segs[lo];
    const net = this.netOf(sl);
    const c = net.cursorAt(seg, r);
    sl.cur.r = c.r;
    sl.cur.i = c.i;
    sl.cur.dir = c.dir;
    sl.cur.t = c.t;
    const kind = net.roads[c.r].kind;
    sl.vmax = sl.type === 3 ? r.range(7, 10.5) : kind === "main" ? r.range(11, 15) : r.range(6, 9);
    if (sl.type === 2) sl.vmax *= 0.8;
    if (sl.type === 4) sl.vmax = 7;
    sl.vs = sl.vmax * (sl.type === 3 ? 0.65 : 0.85) * env.speed(sl.t0);
    sl.on = runs;
    if (runs) sl.times.start(net, sl);
  }

  /** Moves every car to where it is due. With `near`, one that cannot be within `near.reach` metres waits: its place is then an old one. */
  tick(t: number, env: FleetEnv, onEnd: (sl: Slot) => void, near?: Near): void {
    if (near) {
      if (!Number.isNaN(this.lastT)) this.closed += dist2(near.x - this.lastX, near.z - this.lastZ) + FASTEST_V * Math.abs(t - this.lastT);
      this.lastT = t;
      this.lastX = near.x;
      this.lastZ = near.z;
    }
    for (const sl of this.slots) {
      const j = Math.floor((t + sl.shift) / TRIP);
      if (j !== sl.trip) {
        if (sl.held) onEnd(sl);
        sl.held = false;
        sl.rest = 0;
        this.begin(sl, j, env);
      }
      if (!sl.on) continue;
      if (sl.held) {
        sl.rest = 0;
        continue;
      }
      if (near && this.closed < sl.rest) continue;
      const due = this.due(sl, t);
      if (due > sl.s) this.move(sl, due - sl.s);
      this.place(sl);
      if (near) sl.rest = this.closed + dist2(sl.x - near.x, sl.z - near.z) - near.reach - 1;
    }
  }
}

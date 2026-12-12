/**
 * The road traffic fleet every client shares (TRAFFIC_SHARE_ENABLED): a fixed set of slots, each driving
 * back-to-back trips timetabled on the shared clock, like the ski bus (src/bus/line.ts). Nothing is sent over
 * the wire: a trip is a pure function of (fleet seed, slot, trip number) and the clock, so every client that
 * steps the same slot to the same moment has the car at the same spot.
 *
 * A trip fixes its start (a road segment picked by length, main roads twice as likely), direction, vehicle type,
 * look seed and speed, and seeds its own Rng, which RoadNet.advance draws from once per junction in path order.
 * Two cursors walked with equal seeds therefore turn the same way however their steps are cut. Whether a trip
 * runs at all (the hour's and the weather's traffic level) and its timetable speed (snow slows it) are read at
 * the trip's start from the shared game time, so a car never pops in or out mid-trip.
 *
 * Vehicles (src/npc/vehicles.ts) draws the slots near the player with the ordinary driving: a car held up by
 * someone on the road falls behind its timetable and makes the time up. While a slot is drawn the drawing owns
 * its distance (`s`); tick() only moves the slots nobody here is watching.
 */
import type { RoadKind } from "../types";
import type { Cursor, RoadNet } from "./roads";
import { hash01, Rng } from "./rng";

/** seconds per trip; every slot has its own phase so trips end a few at a time */
export const TRIP = 200;
/** fleet cars per km of main road and street at the busiest hour, and snowmobiles per km of track */
const ROAD_PER_KM = 3.2;
const SNOW_PER_KM = 0.45;
/** the first slots are snow plows (main roads only); Vehicles draws one at a time, as the unshared traffic did */
const PLOW_SLOTS = 2;

export const junctionWeight = (k: RoadKind): number => (k === "main" ? 2 : k === "street" ? 0.8 : 1);

/** Traffic level by game hour, as the unshared traffic uses. */
export function hourTraffic(hour: number): number {
  const h = ((hour % 24) + 24) % 24;
  return h < 5 ? 0.25 : h < 7 ? 0.4 : h < 22 ? 1 : 0.6;
}

/** What the world is like at a trip's start: clock seconds -> traffic level 0..1+ and speed factor. */
export interface FleetEnv {
  level(t0: number): number;
  speed(t0: number): number;
}

export interface Slot {
  readonly k: number;
  readonly snow: boolean;
  trip: number;
  t0: number;
  /** this trip runs (else the slot rests until the next) */
  on: boolean;
  type: number;
  /** 0..1 draws for the look (style, paint), from the trip */
  look: number;
  look2: number;
  vmax: number;
  /** timetable speed (m/s) */
  vs: number;
  cur: Cursor;
  rng: Rng;
  /** metres driven since the trip's start */
  s: number;
  x: number;
  z: number;
  /** dx, dz of the road direction at (x, z) */
  dx: number;
  dz: number;
  /** a Vehicle draws this slot: it drives the cursor */
  held: boolean;
  /** the trip this client wrecked: not drawn again until the next trip */
  wrecked: number;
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
    for (let s = 0; s < snowNet.segR.length; s++) snowCum.push((snowLen += snowNet.segL[s]));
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
        cur: { r: 0, i: 0, dir: 1, t: 0 },
        rng: new Rng(1),
        s: 0,
        x: 0,
        z: 0,
        dx: 0,
        dz: 1,
        held: false,
        wrecked: Number.NaN,
      });
  }

  /** Forget every trip so the next tick sets each up again (the clock or the world time it is read from changed). */
  restart(): void {
    for (const sl of this.slots) sl.trip = Number.NaN;
  }

  netOf(sl: Slot): RoadNet {
    return sl.snow ? this.snowNet : this.net;
  }

  /** Trip number and start (clock seconds) of slot k at clock t. */
  tripAt(k: number, t: number): number {
    return Math.floor((t + hash01(this.seed, k, 1) * TRIP) / TRIP);
  }

  /** Metres the slot's timetable has it at, at clock t. */
  due(sl: Slot, t: number): number {
    return Math.max(0, (t - sl.t0) * sl.vs);
  }

  /** Move the slot's cursor d metres along its trip's path (any length; same turns however it is cut). */
  move(sl: Slot, d: number): void {
    const net = this.netOf(sl);
    const c = sl.cur;
    net.advance(c, d, sl.rng, junctionWeight);
    for (let g = 0; g < 4096 && c.t >= net.segLen(c); g++) net.advance(c, 0, sl.rng, junctionWeight);
    sl.s += d;
  }

  /** Sample the slot's cursor into x, z, dx, dz. */
  place(sl: Slot): void {
    this.netOf(sl).sample(sl.cur, s4);
    sl.x = s4[0];
    sl.z = s4[1];
    sl.dx = s4[2];
    sl.dz = s4[3];
  }

  /** Set up slot sl for trip j: everything is drawn from the trip's seed, then from its start time's world. */
  begin(sl: Slot, j: number, env: FleetEnv): void {
    sl.trip = j;
    sl.t0 = j * TRIP - hash01(this.seed, sl.k, 1) * TRIP;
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
    const cum = sl.snow ? this.snowCum : plow ? this.mainCum : this.cum;
    if (!cum.length) return;
    const x = r.next() * cum[cum.length - 1];
    let lo = 0,
      hi = cum.length - 1;
    while (lo < hi) {
      const m = (lo + hi) >> 1;
      if (cum[m] < x) lo = m + 1;
      else hi = m;
    }
    const seg = sl.snow ? lo : plow ? this.mainSegs[lo] : this.segs[lo];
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
    // a car in a stream of traffic averages a little under its cruising speed; a snowmobile slows for every bend
    sl.vs = sl.vmax * (sl.type === 3 ? 0.65 : 0.85) * env.speed(sl.t0);
    sl.on = runs;
  }

  /**
   * Bring every slot to clock t: start the trip it is on and move the ones no Vehicle draws to their timetable.
   * Returns nothing; Vehicles reads `slots`. `onEnd` is called for a held slot whose trip ended (before it restarts).
   */
  tick(t: number, env: FleetEnv, onEnd: (sl: Slot) => void): void {
    for (const sl of this.slots) {
      const j = this.tripAt(sl.k, t);
      if (j !== sl.trip) {
        if (sl.held) onEnd(sl);
        sl.held = false;
        this.begin(sl, j, env);
      }
      if (!sl.on || sl.held) continue;
      const due = this.due(sl, t);
      if (due > sl.s) this.move(sl, due - sl.s);
      this.place(sl);
    }
  }
}

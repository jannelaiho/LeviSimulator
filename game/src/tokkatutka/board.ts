import { dist2 } from "../sim/dist";
import { LIFE_S, type Told } from "./wire";

export const SELF = -1;
export const BUS = -2;
const EACH_MAX = 3;
const SAME_M = 30;
const KNOWN_M = 100;
const HEAR_M = 400;
const FORGET_M = 700;
/** This close the bell rings even in a car that stands still. */
const CLOSE_M = 120;
const THERE_M = 40;
const NEARER_M = 1;

export interface Warning {
  /** a player's id in the room, or SELF or BUS */
  from: number;
  nick: string;
  x: number;
  z: number;
  /** real milliseconds */
  until: number;
  real: boolean;
  doubted: boolean;
  rung: boolean;
  there: boolean;
  checked: boolean;
  lastD: number;
}

const fresh = (from: number, nick: string): Warning => ({
  from,
  nick,
  x: 0,
  z: 0,
  until: 0,
  real: true,
  doubted: false,
  rung: false,
  there: false,
  checked: false,
  lastD: Infinity,
});

const weight = (w: { real: boolean; doubted: boolean }): number => (w.real ? 2 : 0) + (w.doubted ? 0 : 1);

export type Heard = { what: "bell" | "nothing"; w: Warning; d: number };

/** Every warning this player's vehicle knows about, and when its bell rings. */
export class Board {
  readonly all: Warning[] = [];
  readonly bus = fresh(BUS, "the ski bus driver");
  private busHerd = "";

  put(from: number, nick: string, t: Told, now: number): Warning {
    let w = this.all.find((q) => dist2(q.x - t.x, q.z - t.z) < SAME_M);
    if (!w) {
      const own = this.all.filter((q) => q.from === from);
      if (own.length >= EACH_MAX) this.drop(own.reduce((a, b) => (a.until <= b.until ? a : b)));
      w = fresh(from, nick);
      this.all.push(w);
    } else if (from !== w.from && weight(t) <= weight(w)) return w;
    if (t.real !== w.real) Object.assign(w, { rung: false, there: false, checked: false });
    Object.assign(w, { from, nick, x: t.x, z: t.z, until: now + (LIFE_S - t.ageS) * 1000, real: t.real, doubted: t.doubted });
    return w;
  }

  private drop(w: Warning): void {
    this.all.splice(this.all.indexOf(w), 1);
  }

  /** `herd` is the id of the herd walking the main road now, or "". */
  setBus(herd: string, x: number, z: number): void {
    if (herd !== this.busHerd) Object.assign(this.bus, { rung: false, there: false, lastD: Infinity });
    this.busHerd = herd;
    this.bus.x = x;
    this.bus.z = z;
  }

  expire(now: number): void {
    for (let i = this.all.length - 1; i >= 0; i--) if (this.all[i].until <= now) this.all.splice(i, 1);
  }

  forgetOthers(): void {
    for (let i = this.all.length - 1; i >= 0; i--) if (this.all[i].from !== SELF) this.all.splice(i, 1);
  }

  /** Whether the drivers already believe there are reindeer here. */
  known(x: number, z: number): boolean {
    if (this.busHerd && dist2(this.bus.x - x, this.bus.z - z) < KNOWN_M) return true;
    return this.all.some((w) => w.real && !w.doubted && dist2(w.x - x, w.z - z) < KNOWN_M);
  }

  /** Called a few times a second while the player sits in a vehicle. */
  hear(x: number, z: number): Heard | null {
    let best: Heard | null = null;
    for (const w of this.all) if (w.from !== SELF) best = this.near(w, x, z, best);
    if (this.busHerd) best = this.near(this.bus, x, z, best);
    if (best?.what === "bell") best.w.rung = true;
    if (best?.what === "nothing") best.w.checked = true;
    return best;
  }

  private near(w: Warning, x: number, z: number, best: Heard | null): Heard | null {
    const d = dist2(w.x - x, w.z - z);
    const nearer = d < w.lastD - NEARER_M;
    const away = d > w.lastD + NEARER_M;
    const known = w.lastD !== Infinity;
    if (known && !nearer && !away) return this.pick(w, d, d < CLOSE_M, false, best);
    w.lastD = d;
    if (d > FORGET_M) w.rung = false;
    if (d < THERE_M) w.there = true;
    return this.pick(w, d, d < CLOSE_M || (known && nearer), away, best);
  }

  private pick(w: Warning, d: number, coming: boolean, away: boolean, best: Heard | null): Heard | null {
    const nothing = away && w.there && w.rung && !w.checked && !w.real && !w.doubted;
    const bell = !w.rung && coming && d < HEAR_M;
    if ((!nothing && !bell) || (best && best.d <= d)) return best;
    return { what: bell ? "bell" : "nothing", w, d };
  }
}

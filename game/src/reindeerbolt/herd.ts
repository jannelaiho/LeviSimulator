import { FINISH_MIN_M, FLIGHT_R, HELP_MIN_M, HOME, LOUD, RUSH_R, type Bolter, type Chaser } from "./sim";

export const ME = 0;
const STROLL = 0.4;

interface Driver extends Chaser {
  id: number;
  here: boolean;
  near: number;
  last: number;
  closing: number;
  /** How strongly the deer minds them now, and how much of that is towards its handler. */
  push: number;
  homeward: number;
  gained: number;
  /** Metres homeward that they drove the deer while on the move themselves. */
  led: number;
  /** Their own speed, in metres a second, and where they were when it was last looked at. */
  pace: number;
  wasS: number;
  wasL: number;
  /** Seconds that the deer has run from them, the nearer the more. */
  minded: number;
}

const beats = (a: Driver, b: Driver): boolean => (Math.max(a.gained, b.gained) < HELP_MIN_M ? a.minded > b.minded : a.gained > b.gained);

/** Everybody on the field, seen as the one person the deer runs from. */
export class Herd {
  /** How fast somebody close is coming nearer, in metres a second. */
  closing = 0;
  private readonly drivers: Driver[] = [];
  private readonly from: Chaser = { s: 0, l: 0, loud: false };

  put(id: number, s: number, l: number, loud: boolean): void {
    let d = this.find(id);
    if (!d) {
      d = { id, s, l, loud, here: true, near: 0, last: -1, closing: 0, push: 0, homeward: 0, gained: 0, led: 0, pace: 0, wasS: s, wasL: l, minded: 0 };
      this.drivers.push(d);
    }
    d.s = s;
    d.l = l;
    d.loud = loud;
    d.here = true;
  }

  /** Takes in who was put here since the last call. */
  pick(b: Bolter, dt: number): Chaser | null {
    const home = Math.hypot(HOME.s - b.s, HOME.l - b.l) || 1;
    let lead: Driver | null = null;
    this.closing = 0;
    let least = Infinity,
      sumS = 0,
      sumL = 0,
      weights = 0;
    for (let i = 0; i < this.drivers.length; i++) {
      const d = this.drivers[i];
      d.push = d.homeward = 0;
      if (!d.here) {
        d.last = -1;
        d.closing = 0;
        continue;
      }
      d.here = false;
      d.near = Math.hypot(d.s - b.s, d.l - b.l);
      const v = d.last < 0 ? 0 : (d.last - d.near) / dt;
      // a teleport is not a charge
      d.closing = Math.abs(v) > 40 ? 0 : d.closing + (v - d.closing) * Math.min(1, dt * 5);
      const pace = d.last < 0 ? 0 : Math.hypot(d.s - d.wasS, d.l - d.wasL) / dt;
      d.pace = pace > 40 ? 0 : d.pace + (pace - d.pace) * Math.min(1, dt * 3);
      d.wasS = d.s;
      d.wasL = d.l;
      d.last = d.near;
      const reach = d.loud ? LOUD : 1;
      if (d.near / reach < least) {
        least = d.near / reach;
        lead = d;
      }
      if (d.near < RUSH_R) this.closing = Math.max(this.closing, d.closing);
      d.push = Math.max(0, 1 - d.near / (FLIGHT_R * reach));
      d.minded += d.push * dt;
      const us = (d.s - b.s) / (d.near || 1),
        ul = (d.l - b.l) / (d.near || 1);
      d.homeward = d.push * Math.max(0, (us * (b.s - HOME.s) + ul * (b.l - HOME.l)) / home);
      sumS += us * d.push;
      sumL += ul * d.push;
      weights += d.push;
    }
    if (!lead) return null;
    const c = this.from;
    c.s = lead.s;
    c.l = lead.l;
    c.loud = lead.loud;
    const sum = Math.hypot(sumS, sumL);
    // people on opposite sides push nowhere: then it minds only the nearest
    if (sum > weights * 0.35 && sum > 1e-6) {
      c.s = b.s + (sumS / sum) * lead.near;
      c.l = b.l + (sumL / sum) * lead.near;
    }
    return c;
  }

  /** `metres` nearer home that the deer has come, shared by those `pick` found driving it there; metres lost, by all it minds. */
  credit(metres: number): void {
    let all = 0;
    for (let i = 0; i < this.drivers.length; i++) all += metres > 0 ? this.drivers[i].homeward : this.drivers[i].push;
    if (!all) return;
    for (let i = 0; i < this.drivers.length; i++) {
      const d = this.drivers[i];
      const share = (metres * (metres > 0 ? d.homeward : d.push)) / all;
      d.gained = Math.max(0, d.gained + share);
      if (share < 0 || d.pace > STROLL) d.led = Math.max(0, d.led + share);
    }
  }

  gained(id: number): number {
    return this.find(id)?.gained ?? 0;
  }

  /** They finished what somebody else had mostly done. */
  tookOver(id: number): boolean {
    if (this.gained(id) >= HELP_MIN_M) return false;
    for (let i = 0; i < this.drivers.length; i++) if (this.drivers[i].id !== id && this.drivers[i].gained >= HELP_MIN_M) return true;
    return false;
  }

  minded(id: number): boolean {
    return (this.find(id)?.minded ?? 0) > 0;
  }

  get untouched(): boolean {
    for (let i = 0; i < this.drivers.length; i++) if (this.drivers[i].minded) return false;
    return true;
  }

  /** The deer was put elsewhere: that is nobody's charge. */
  moved(): void {
    for (let i = 0; i < this.drivers.length; i++) this.drivers[i].last = -1;
  }

  /**
   * Whose catch it is: the one who drove it furthest or, when nobody drove it far, the one it ran from longest. If they
   * have left the room, somebody who drove it far enough too takes their place, or else whoever walked it the last bit
   * home; somebody who only stood by does not.
   */
  best(present: (id: number) => boolean): number | null {
    let top: Driver | null = null,
      heir: Driver | null = null,
      finisher: Driver | null = null;
    for (const d of this.drivers) {
      if (!d.minded) continue;
      if (!top || beats(d, top)) top = d;
      if (d.id !== ME && !present(d.id)) continue;
      if (!heir || beats(d, heir)) heir = d;
      if (!finisher || d.led > finisher.led) finisher = d;
    }
    if (heir && (heir === top || heir.gained >= HELP_MIN_M)) return heir.id;
    return finisher && finisher.led >= FINISH_MIN_M ? finisher.id : null;
  }

  reset(): void {
    this.drivers.length = 0;
    this.closing = 0;
  }

  private find(id: number): Driver | null {
    for (let i = 0; i < this.drivers.length; i++) if (this.drivers[i].id === id) return this.drivers[i];
    return null;
  }
}

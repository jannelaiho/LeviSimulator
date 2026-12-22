import type { Places } from "../events/places";

/** Game minutes after the race day's 14:00 start: it bolts while bets are open and the race result ends it. */
export const BOLT_FROM = 5;
export const BOLT_TO = 42;
export const RACE_HOUR = 14;

/** Where the deer is on this player's screen, for the beacon and the map marker. `start` tells which day's it is. */
export const boltSpot = { start: Number.NaN, x: 0, z: 0 };

export class FieldFrame {
  private readonly ux: number;
  private readonly uz: number;
  private readonly x0: number;
  private readonly z0: number;
  constructor({ a, b }: Places["field"]) {
    const len = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    this.ux = (b[0] - a[0]) / len;
    this.uz = (b[1] - a[1]) / len;
    this.x0 = a[0];
    this.z0 = a[1];
  }
  x(s: number, l: number): number {
    return this.x0 + this.ux * s - this.uz * l;
  }
  z(s: number, l: number): number {
    return this.z0 + this.uz * s + this.ux * l;
  }
  s(x: number, z: number): number {
    return (x - this.x0) * this.ux + (z - this.z0) * this.uz;
  }
  l(x: number, z: number): number {
    return (z - this.z0) * this.ux - (x - this.x0) * this.uz;
  }
  /** The world yaw of something facing `dir` in the field's own frame. */
  yaw(dir: number): number {
    const c = Math.cos(dir),
      n = Math.sin(dir);
    return Math.atan2(-(this.ux * c - this.uz * n), -(this.uz * c + this.ux * n));
  }
}

const CUT_M = 40;
const CUT_MIN = 1;

/** Tells the frames on which the picture changes at once, so that things may appear in plain view. */
export class CutWatch {
  private x = Number.NaN;
  private z = Number.NaN;
  private time = Number.NaN;
  private indoors = false;

  /** `time` in game minutes: it jumps when the room's clock arrives just after joining. */
  cut(x: number, z: number, time: number, indoors: boolean): boolean {
    const same = !this.indoors && Math.hypot(x - this.x, z - this.z) < CUT_M && Math.abs(time - this.time) < CUT_MIN;
    this.x = x;
    this.z = z;
    this.time = time;
    this.indoors = indoors;
    return !same;
  }
}

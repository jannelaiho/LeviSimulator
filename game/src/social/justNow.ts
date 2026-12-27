import type { SimState } from "../sim/types";

export interface Trace {
  t: number;
  x: number;
  z: number;
}

/** Farther than this in one frame is a jump to another place, not a step out of a lift or a car. */
const JUMP_M = 15;

const trace = (): Trace => ({ t: Number.NEGATIVE_INFINITY, x: 0, z: 0 });

/** What the player did in the last minutes, read off the state each frame. Times are real seconds. */
export class JustNow {
  t = 0;
  readonly fell = trace();
  fellOnSkis = false;
  readonly offLift = trace();
  readonly outOfCar = trace();
  car = -1;
  readonly cameOut = trace();
  venue = "";
  readonly dipped = trace();
  readonly wentThroughIce = trace();
  readonly peed = trace();
  stillFor = 0;

  private started = false;
  private mode = "";
  private room = "";
  private driving = -1;
  private x = 0;
  private z = 0;
  private dips = 0;
  private plunges = 0;
  private peeing = false;

  update(dt: number, s: SimState): void {
    this.t += dt;
    const p = s.player;
    const room = s.interior?.id ?? (p.mode === "inside" ? (p.venueId ?? "") : "");
    const dips = s.dips ?? 0;
    const plunges = s.ice?.plunges ?? 0;
    const peeing = !!p.pee;
    const jumped = Math.hypot(p.x - this.x, p.z - this.z) > JUMP_M;
    if (this.started) {
      if (p.mode === "crashed" && this.mode !== "crashed") {
        this.mark(this.fell, s);
        this.fellOnSkis = !!p.fallWearingSkis;
      }
      if (this.mode === "lift" && (p.mode === "ski" || p.mode === "walk") && !p.liftDrop && !jumped) this.mark(this.offLift, s);
      if (this.mode === "drive" && p.mode === "walk" && this.driving >= 0 && !jumped) {
        this.mark(this.outOfCar, s);
        this.car = this.driving;
      }
      if (this.room && !room) {
        this.mark(this.cameOut, s);
        this.venue = this.room;
      }
      if (dips > this.dips) this.mark(this.dipped, s);
      if (plunges > this.plunges) this.mark(this.wentThroughIce, s);
      if (this.peeing && !peeing) this.mark(this.peed, s);
    }
    this.stillFor = p.mode === "walk" && !room && p.speed < 0.2 ? this.stillFor + dt : 0;
    this.started = true;
    this.x = p.x;
    this.z = p.z;
    this.mode = p.mode;
    this.room = room;
    this.driving = p.mode === "drive" ? (s.drive?.current ?? -1) : -1;
    this.dips = dips;
    this.plunges = plunges;
    this.peeing = peeing;
  }

  private mark(at: Trace, s: SimState): void {
    at.t = this.t;
    at.x = s.player.x;
    at.z = s.player.z;
  }
}

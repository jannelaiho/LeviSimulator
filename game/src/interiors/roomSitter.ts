import { idlePose } from "../npc/anim";
import { newPose, type Look, type Pose } from "../npc/rig";
import { NUM_KEYS } from "../player/poseKeys";
import { type Place, Settle } from "../player/settle";
import type { Collider, Seat } from "./layout";
import { sitForward, sitOn } from "./life";

/** Room to stand in front of a chair: the edge of its table is not far. */
export const SIT_REACH = 0.32;
const SEAT_NEAR_M = 1.2;
const NO_SEAT_H = 0.46;
const EASE_S = 0.25;
const EASE_RATE = 24;
const SAT = newPose();

/** A friend in the same room sits down and stands up as the player does: the wire only says seated or not, and where. */
export class RoomSitter {
  /** Where the figure is drawn. */
  readonly at: Place & { y: number } = { x: 0, y: 0, z: 0, yaw: 0 };
  private readonly settle = new Settle();
  private readonly drawn = newPose();
  private seat: Seat | null = null;
  private seatY = 0;
  private easeS = 0;
  private sits = false;

  get settled(): Seat | null {
    return this.sits && !this.settle.active ? this.seat : null;
  }

  reset(): void {
    this.sits = false;
    this.settle.reset();
    this.easeS = 0;
  }

  /** Returns whether they sit, or are on their way down or up. */
  step(dt: number, seated: boolean, c: Readonly<Place & { y: number }>, seats: readonly Seat[], col: Pick<Collider, "floorAt">): boolean {
    const { at, settle } = this;
    at.x = c.x;
    at.y = c.y;
    at.z = c.z;
    at.yaw = c.yaw;
    this.sits = seated;
    if (seated) {
      this.seat = this.nearest(seats, c.x, c.z);
      this.seatY = this.seat ? (this.seat.feet ?? 0) : c.y - NO_SEAT_H;
    }
    if (seated && this.seat?.type === "bed") settle.reset();
    else if (settle.step(dt, seated, c.x, c.z, c.yaw, SIT_REACH)) {
      at.x = settle.at.x;
      at.z = settle.at.z;
      at.yaw = settle.at.yaw;
      this.easeS = EASE_S;
    }
    if (!settle.active && !seated) return false;
    const k = settle.active ? settle.k : 1;
    const floor = settle.active ? col.floorAt(c.x, c.z) : 0;
    const forward = sitForward(this.seat) * k;
    at.x -= Math.sin(at.yaw) * forward;
    at.z -= Math.cos(at.yaw) * forward;
    at.y = floor * (1 - k) + this.seatY * k;
    return true;
  }

  pose(p: Pose, time: number, seed: number, idle: number, cup: boolean, look: Look): void {
    if (!this.settle.active) {
      sitOn(p, time, seed, this.seat, cup, look);
      return;
    }
    idlePose(p, time, idle, seed);
    this.settle.pose(p, sitOn(SAT, time, seed, this.seat, cup, look));
  }

  /** Carries the limbs over from the walk before and into the walk after; call it once the pose is finished. */
  ease(p: Pose, dt: number): void {
    const { drawn } = this;
    if (this.easeS > 0) {
      this.easeS -= dt;
      const a = 1 - Math.exp(-EASE_RATE * dt);
      for (const key of NUM_KEYS) p[key] = drawn[key] + (p[key] - drawn[key]) * a;
    }
    for (const key of NUM_KEYS) drawn[key] = p[key];
  }

  private nearest(seats: readonly Seat[], x: number, z: number): Seat | null {
    let best = SEAT_NEAR_M;
    let on: Seat | null = null;
    for (const seat of seats) {
      const d = Math.hypot(seat.x - x, seat.z - z);
      if (d < best) {
        best = d;
        on = seat;
      }
    }
    return on;
  }
}

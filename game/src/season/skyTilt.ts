import type { CameraRig } from "../player/cameraRig";

export type TiltRig = Pick<CameraRig, "yaw" | "pitch" | "lookUp" | "free" | "snap">;
type Stander = { speed: number; mode: string };
type Pt = readonly [number, number];

/** The camera's pitch that has the sign and the bursts over the slope in the picture. */
export const SHOW_PITCH = -0.1;
const NEAR_SQUARE_M = 60;
const FACING_COS = Math.cos(0.85);
const TURNED_AWAY_COS = Math.cos(1.4);
const STANDING_MPS = 0.3;
const REST_S = 1.5;
const LOOK_DOWN_PITCH = 0.6;
const TURNED_BY_HAND = 0.12;
const RATE_UP = 1.5;
const RATE_BACK = 3;
const SETTLED = 0.001;

/** Somebody who stands and has nothing else to look at. */
export const watches = (rig: Pick<CameraRig, "free">, p: Stander): boolean => rig.free && p.speed < STANDING_MPS && p.mode !== "lift";

/** Lifts the view of a player who stands on the square to the midnight show. It lies on top of the player's own pitch, so every drag still moves the view. */
export class SkyTilt {
  private rest = 0;
  private want = 0;
  private speed = 0;
  private ownPitch = 0;
  private theirs = false;

  constructor(
    private readonly square: Pt,
    private readonly show: Pt,
  ) {}

  /** `watching`: the show is on, and the player stands with nothing else in hand. `cut`: no slow move of the view. */
  update(rig: TiltRig, x: number, z: number, on: boolean, watching: boolean, cut: boolean, dt: number): void {
    if (!on) this.theirs = false;
    this.rest = on && watching ? this.rest + dt : 0;
    if (this.rest === 0) this.want = 0;
    else if (this.want > 0) {
      if (!this.faces(rig, x, z, TURNED_AWAY_COS)) this.want = 0;
      else this.leaveToPlayer(rig);
    } else if (!this.theirs && this.rest >= REST_S && rig.pitch <= LOOK_DOWN_PITCH && this.faces(rig, x, z, FACING_COS)) {
      this.want = Math.max(0, rig.pitch - SHOW_PITCH);
      this.ownPitch = rig.pitch;
    }
    this.move(rig, cut, dt);
  }

  drop(rig: TiltRig): void {
    rig.lookUp = this.want = this.rest = this.speed = 0;
  }

  private faces(rig: TiltRig, x: number, z: number, cos: number): boolean {
    if (Math.hypot(x - this.square[0], z - this.square[1]) > NEAR_SQUARE_M) return false;
    const dx = this.show[0] - x,
      dz = this.show[1] - z;
    return -Math.sin(rig.yaw) * dx - Math.cos(rig.yaw) * dz > cos * Math.hypot(dx, dz);
  }

  private leaveToPlayer(rig: TiltRig): void {
    if (Math.abs(rig.pitch - this.ownPitch) < TURNED_BY_HAND) return;
    rig.pitch -= rig.lookUp;
    this.drop(rig);
    this.theirs = true;
  }

  private move(rig: TiltRig, cut: boolean, dt: number): void {
    const left = this.want - rig.lookUp;
    if (cut && left !== 0) rig.snap();
    if (cut || (Math.abs(left) < SETTLED && Math.abs(this.speed) < SETTLED)) {
      rig.lookUp = this.want;
      this.speed = 0;
      return;
    }
    const rate = this.want > 0 ? RATE_UP : RATE_BACK;
    const h = Math.min(dt, 0.1);
    this.speed += (rate * rate * left - 2 * rate * this.speed) * h;
    rig.lookUp = Math.max(0, rig.lookUp + this.speed * h);
  }
}

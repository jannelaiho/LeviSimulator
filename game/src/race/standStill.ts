import type { SimInput, SimState } from "../sim/types";

const PUSH_OFF = 0.1;
const STEER = 0.3;
const BRAKE = 5;
const STROKE_S = 1.5;

/** Stops a skier who waits at a race start and is not pushing, however steep it is; on cross-country skis they may glide between strokes. */
export class StartHold {
  private sincePush = STROKE_S;

  reset(): void {
    this.sincePush = STROKE_S;
  }

  step(s: SimState, i: SimInput, dt: number): void {
    const p = s.player;
    const push = i.forward > PUSH_OFF || i.jump || i.jumpHeld || i.jumpRelease;
    this.sincePush = push ? 0 : this.sincePush + dt;
    if (push || (s.stats.xcSkis && this.sincePush < STROKE_S) || p.mode !== "ski" || p.butt || !p.grounded) return;
    if (Math.abs(i.right) <= STEER) i.forward = -1;
    const keep = Math.max(0, 1 - (BRAKE * dt) / Math.max(p.speed, 1e-3));
    p.vx *= keep;
    p.vy *= keep;
    p.vz *= keep;
  }
}

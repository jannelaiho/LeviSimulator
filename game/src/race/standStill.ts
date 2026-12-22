import type { PlayerState, SimInput } from "../sim/types";

const PUSH_OFF = 0.1;
const STEER = 0.3;
const SETTLED_V = 1;
const GLIDE_S = 1.5;

/** Lets a skier who waits at a race start brake and then stand, however steep it is, unless they pushed a moment ago. */
export class StartHold {
  private sincePush = GLIDE_S;

  reset(): void {
    this.sincePush = GLIDE_S;
  }

  step(p: PlayerState, i: SimInput, dt: number): void {
    const push = i.forward > PUSH_OFF || i.jump || i.jumpHeld || i.jumpRelease;
    this.sincePush = push ? 0 : this.sincePush + dt;
    if (this.sincePush < GLIDE_S || p.mode !== "ski" || p.butt || !p.grounded) return;
    if (Math.abs(i.right) <= STEER) i.forward = -1;
    if (p.speed < SETTLED_V) p.vx = p.vy = p.vz = 0;
  }
}

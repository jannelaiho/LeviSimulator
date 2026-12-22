import type { PlayerState, SimInput } from "../sim/types";

const PUSH_OFF = 0.1;
const SETTLED_V = 1;

/** A skier waiting at a race start brakes and then stands, however steep it is, until they push off. */
export function standStill(p: PlayerState, i: SimInput): void {
  if (p.mode !== "ski" || p.butt || !p.grounded || i.forward > PUSH_OFF || i.jumpHeld || i.jumpRelease) return;
  i.forward = -1;
  if (p.speed < SETTLED_V) p.vx = p.vy = p.vz = 0;
}

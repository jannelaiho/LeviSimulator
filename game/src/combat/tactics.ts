/**
 * How a group of angry NPCs shares one opponent, and the counter window a good defence opens. Pure TS, no
 * three.js: src/npc/fight.ts moves the bodies, src/sim/brawl.ts owns the player's window.
 *
 * A crowd that all swings at once only stun-locks the player, and one that stands still in front of you reads
 * as a punching bag. So only a couple of NPCs press in at a time; the rest hold off at a ring around the player,
 * sidestepping, and each attacker backs off after a short flurry to give the next one a turn.
 */

export const MAX_ENGAGED = 2;
export const RING = 2.3;
export const FLURRY_MIN = 2;
export const FLURRY_EXTRA = 2;
/** seconds an attacker that backed off waits before it may press in again */
export const REST_MIN = 1.1;
export const REST_EXTRA = 1;
/** seconds an attacker may go without a swing (stuck behind a table, the player out of reach) before it gives up its turn */
export const TURN_IDLE = 5;

const RADIAL_MAX = 2.2;
const SIDESTEP = 1.1;

/**
 * Velocity (m/s) of an NPC waiting its turn: towards or away from the ring around the player, plus a sidestep
 * around it (circle = +1 / -1). dx, dz point from the NPC to the player, d is their length.
 */
export function waitVelocity(dx: number, dz: number, d: number, circle: number, out: { x: number; z: number }): { x: number; z: number } {
  if (!(d > 1e-3) || !Number.isFinite(dx + dz)) {
    out.x = out.z = 0;
    return out;
  }
  const nx = dx / d,
    nz = dz / d;
  const radial = Math.max(-RADIAL_MAX, Math.min(RADIAL_MAX, (d - RING) * 1.6));
  // the sidestep fades in as the NPC reaches the ring, so it closes in before it starts to circle
  const side = SIDESTEP * Math.sign(circle || 1) * Math.max(0, 1 - Math.abs(d - RING) / 1.5);
  out.x = nx * radial + nz * side;
  out.z = nz * radial - nx * side;
  return out;
}

export interface TurnState {
  engaged?: boolean;
  flurry?: number;
  rest?: number;
  /** seconds this turn has gone without a swing */
  idle?: number;
}

/** Whether an angry NPC that is not yet attacking may take a turn now. */
export function mayEngage(engaged: number, rest: number): boolean {
  return engaged < MAX_ENGAGED && !(rest > 0);
}

/**
 * Per frame for an angry NPC: count its rest down, take a free turn, and give up a turn that has gone
 * TURN_IDLE seconds without a swing. Bouncers and ski patrol (law) always
 * press in and hold no slot. Returns the number of NPCs attacking after this one.
 */
export function takeTurn(f: TurnState, law: boolean, engaged: number, dt: number, rng: { next(): number }): number {
  if (f.rest) f.rest = Math.max(0, f.rest - dt);
  if (f.engaged) {
    if (law || (f.idle = (f.idle ?? 0) + dt) < TURN_IDLE) return engaged;
    f.engaged = false;
    f.rest = REST_MIN + rng.next() * REST_EXTRA;
    return Math.max(0, engaged - 1);
  }
  if (!(law || mayEngage(engaged, f.rest ?? 0))) return engaged;
  f.engaged = true;
  f.idle = 0;
  f.flurry = FLURRY_MIN + Math.min(FLURRY_EXTRA - 1, Math.floor(rng.next() * FLURRY_EXTRA));
  return law ? engaged : engaged + 1;
}

export function swingDone(f: TurnState, law: boolean, engaged: number, rng: { next(): number }): number {
  if (law || !f.engaged) return engaged;
  f.idle = 0;
  f.flurry = (f.flurry ?? 1) - 1;
  if (f.flurry > 0) return engaged;
  f.engaged = false;
  f.rest = REST_MIN + rng.next() * REST_EXTRA;
  return Math.max(0, engaged - 1);
}

/** Seconds after a block or a slipped blow during which your next swing is a counter. */
export const COUNTER_T = 0.7;
export const COUNTER_SPEED = 0.72;
export const COUNTER_DMG = 1.5;
export const COUNTER_PUSH = 1.25;
/** PvP: how long (ms) after your own blow meets their guard a hit from that player counts as a counter
 *  (their window plus the wire delay), and the strength it lands with at least. */
export const COUNTER_PVP_MS = 1600;
export const COUNTER_PVP_STRENGTH = 2;

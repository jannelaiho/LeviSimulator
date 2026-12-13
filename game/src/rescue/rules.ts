/**
 * Rules of the injured skier (src/rescue/rescue.feature.ts draws and runs it): the fees, ranges and how a skier on a
 * sled's rope trails behind the player. Pure numbers, no three.js, so unit tests can run them.
 */
export const PATROL_FEE = 25;
export const TOW_FEE = 90;
/** how close the player stands to reach the skier */
export const REACH_M = 3.4;
/** the base of the piste counts as delivered from this far */
export const DELIVER_M = 30;
/** real seconds the ski patrol takes to arrive once called */
export const PATROL_WAIT_S = 25;
/** how far behind the player the skier lies on the rope */
export const ROPE_M = 2.8;

export type RescuePhase = "down" | "patrol" | "loaded" | "gone";

export interface Casualty {
  x: number;
  z: number;
  /** direction the skier points, radians */
  yaw: number;
  phase: RescuePhase;
  /** seconds left until the patrol arrives */
  wait: number;
}

/** Move a towed skier toward the point ROPE_M behind the player, along the player's heading (the skier's own while the player stands still). */
export function trail(c: Casualty, px: number, pz: number, vx: number, vz: number, dt: number): void {
  const sp = Math.hypot(vx, vz);
  let hx: number, hz: number;
  if (sp > 0.4) {
    hx = vx / sp;
    hz = vz / sp;
  } else {
    const d = Math.hypot(px - c.x, pz - c.z) || 1;
    hx = (c.x - px) / -d;
    hz = (c.z - pz) / -d;
  }
  const k = 1 - Math.exp(-6 * dt);
  c.x += (px - hx * ROPE_M - c.x) * k;
  c.z += (pz - hz * ROPE_M - c.z) * k;
  c.yaw = Math.atan2(-hx, -hz);
}

export const canReach = (c: Casualty, px: number, pz: number): boolean => Math.hypot(px - c.x, pz - c.z) < REACH_M;
export const delivered = (c: Casualty, bx: number, bz: number): boolean => Math.hypot(bx - c.x, bz - c.z) < DELIVER_M;

export const CALL_LINE = "You call 112 and describe the slope. Ski patrol is on the way. Wait with them.";
export const PATROL_LINE = (eur: number) => `🚑 Ski patrol takes over, the skier waves weakly. Thanks from the family: €${eur}.`;
export const LOAD_LINE = "You roll them onto your sled. They say something in Swedish that sounds polite.";
export const DROP_LINE = "You stop and lay them in the snow again.";
export const TOW_LINE = (eur: number, standing: boolean) =>
  `🛷 Down at the base the patrol takes over. €${eur} from the skier's hotel${standing ? ", and the village notices who helped." : "."}`;

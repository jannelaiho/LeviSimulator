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
/** real seconds at the skier: the medic walks over, kneels, the skier is loaded, the snowmobile turns round */
export const TEND_S = 7.5;
/** when in the stay the skier is on the rescue sled (and the fee is paid), and when the snowmobile starts turning */
export const LOADED_AT_S = 5.2;
export const TURN_AT_S = 5.6;
/** real seconds the patrol takes driving off with the skier */
export const LEAVE_S = 14;
/** the patrol starts at most this far from the skier, in the direction of the base */
export const APPROACH_M = 150;
export const LEAVE_M = 200;
/** metres from the snowmobile to the rescue sled behind it */
export const HITCH_M = 3.8;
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
export const PATROL_LINE = (eur: number) => `🚑 Ski patrol loads the skier onto their sled, who waves weakly. Thanks from the family: €${eur}.`;
export const LOAD_LINE = "You roll them onto your sled. They say something in Swedish that sounds polite.";
export const DROP_LINE = "You stop and lay them in the snow again.";
export const TOW_LINE = (eur: number, standing: boolean) =>
  `🛷 Down at the base the patrol takes over. €${eur} from the skier's hotel${standing ? ", and the village notices who helped." : "."}`;

export interface PatrolRun {
  /** where the snowmobile comes from, where it stops (just past the skier, so the sled behind it lies beside them) and where it drives off to */
  sx: number;
  sz: number;
  px: number;
  pz: number;
  ex: number;
  ez: number;
  /** heading on the way in; the way out is the opposite */
  yawIn: number;
  /** unit vector from the skier toward the base, and the one across it */
  dx: number;
  dz: number;
}
export type PatrolStage = "approach" | "tend" | "leave" | "gone";
export interface PatrolFrame {
  x: number;
  z: number;
  yaw: number;
  stage: PatrolStage;
  /** seconds into the stay at the skier (0 before it arrives) */
  tend: number;
  /** metres per second, for the riders' look */
  speed: number;
}

/** yaw that faces the direction (dx, dz): forward for a yaw is (-sin yaw, -cos yaw) */
export const yawOf = (dx: number, dz: number): number => Math.atan2(-dx, -dz);

/** the patrol's route to a skier lying at (cx, cz) from the base at (bx, bz) */
export function planPatrol(cx: number, cz: number, bx: number, bz: number): PatrolRun {
  let dx = bx - cx;
  let dz = bz - cz;
  const dist = Math.hypot(dx, dz);
  if (dist < 1) {
    dx = 0;
    dz = 1;
  } else {
    dx /= dist;
    dz /= dist;
  }
  const D = Math.min(APPROACH_M, Math.max(110, dist));
  const px = cx - dx * 3.5 - dz * 1.8;
  const pz = cz - dz * 3.5 + dx * 1.8;
  return { sx: cx + dx * D, sz: cz + dz * D, px, pz, ex: px + dx * LEAVE_M, ez: pz + dz * LEAVE_M, yawIn: yawOf(-dx, -dz), dx, dz };
}

const set = (o: PatrolFrame, x: number, z: number, yaw: number, stage: PatrolStage, tend: number, speed: number): PatrolFrame => {
  o.x = x;
  o.z = z;
  o.yaw = yaw;
  o.stage = stage;
  o.tend = tend;
  o.speed = speed;
  return o;
};
export const newFrame = (): PatrolFrame => ({ x: 0, z: 0, yaw: 0, stage: "approach", tend: 0, speed: 0 });
export const smooth = (u: number): number => u * u * (3 - 2 * u);

/** the snowmobile `t` seconds after the call: eases in to the stop, waits, turns round, accelerates away */
export function patrolAt(r: PatrolRun, t: number, o: PatrolFrame): PatrolFrame {
  if (t < PATROL_WAIT_S) {
    const u = Math.max(0, t) / PATROL_WAIT_S;
    const s = 1 - Math.pow(1 - u, 1.5);
    const v = (1.5 * Math.sqrt(1 - u) * Math.hypot(r.px - r.sx, r.pz - r.sz)) / PATROL_WAIT_S;
    return set(o, r.sx + (r.px - r.sx) * s, r.sz + (r.pz - r.sz) * s, r.yawIn, "approach", 0, v);
  }
  const k = t - PATROL_WAIT_S;
  if (k < TEND_S) {
    const turn = smooth(Math.min(1, Math.max(0, (k - TURN_AT_S) / (TEND_S - TURN_AT_S))));
    return set(o, r.px, r.pz, r.yawIn + Math.PI * turn, "tend", k, 0);
  }
  const l = k - TEND_S;
  if (l < LEAVE_S) {
    const u = l / LEAVE_S;
    const s = Math.pow(u, 1.4);
    return set(o, r.px + (r.ex - r.px) * s, r.pz + (r.ez - r.pz) * s, r.yawIn + Math.PI, "leave", TEND_S, (1.4 * Math.pow(u, 0.4) * LEAVE_M) / LEAVE_S);
  }
  return set(o, r.ex, r.ez, r.yawIn + Math.PI, "gone", TEND_S, 0);
}

/** where the rescue sled lies, hitched behind a snowmobile at (x, z) with the given yaw */
export function sledAt(x: number, z: number, yaw: number, o: { x: number; z: number }): { x: number; z: number } {
  o.x = x + Math.sin(yaw) * HITCH_M;
  o.z = z + Math.cos(yaw) * HITCH_M;
  return o;
}

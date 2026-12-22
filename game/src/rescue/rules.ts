export const PATROL_FEE = 25;
export const TOW_FEE = 90;
export const REACH_M = 3.4;
export const DELIVER_M = 30;
/** real seconds the ski patrol takes to arrive once called */
export const PATROL_WAIT_S = 25;
/** real seconds at the skier: the medic walks over, kneels, the skier is loaded, the snowmobile turns round */
export const TEND_S = 7.5;
export const LOADED_AT_S = 5.2;
export const TURN_AT_S = 5.6;
/** real seconds the patrol takes driving off with the skier */
export const LEAVE_S = 14;
export const APPROACH_M = 150;
export const LEAVE_M = 200;
/** metres from the snowmobile to the rescue sled behind it */
export const HITCH_M = 3.8;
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
  yawIn: number;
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

export function sledAt(x: number, z: number, yaw: number, o: { x: number; z: number }): { x: number; z: number } {
  o.x = x + Math.sin(yaw) * HITCH_M;
  o.z = z + Math.cos(yaw) * HITCH_M;
  return o;
}

/** a helper on skis, on foot or behind the driver reaches the skier from here */
export const CARE_M = 10;
const ASK_FIRST_S = 3;
const ASK_EVERY_S = 8;

/** which time the skier is asking for somebody, `age` seconds after being taken care of; -1 before the first */
export const askAt = (age: number): number => (age < ASK_FIRST_S ? -1 : Math.floor((age - ASK_FIRST_S) / ASK_EVERY_S));

const round5 = (eur: number): number => Math.round(eur / 5) * 5;
/** what looking after the skier pays beside the one who gets `fee` */
export const helperPay = (fee: number, answered: number, asked: number): number =>
  answered <= 0 ? 0 : round5(fee * (0.4 + 0.6 * Math.min(1, answered / Math.max(1, asked))));
/** what the driver whose snowmobile pulls the sled gets: as much as the least careful helper */
export const pullerPay = (fee: number): number => round5(fee * 0.4);
export const companyBonus = (fee: number): number => round5(fee * 0.25);

export const HELPED_LINE = (nick: string, eur: number): string => ` ${nick} kept the skier calm all the way, which is worth €${eur} more.`;
export const HELPER_LINE = (nick: string, eur: number, towed: boolean): string =>
  towed
    ? `🛷 ${nick} and you bring the skier down in one piece. €${eur} for holding their hand.`
    : `🚑 Ski patrol takes over from ${nick} and you. The skier won't let go of your glove. €${eur} for the company.`;
export const PULLER_LINE = (nick: string, eur: number): string =>
  `🛷 ${nick} and the skier reach the base on your rope. €${eur} for the petrol, and a wave from the sled.`;
export const FRIEND_TOWS_LINE = (nick: string): string => `${nick} has the skier on the sled. Sit behind or ski alongside, and keep the skier calm.`;
export const FRIEND_CALLED_LINE = (nick: string): string => `${nick} has called ski patrol. Stay with the skier and keep them calm.`;
export const TAKEN_LINE = (nick: string): string => `${nick} has the skier now.`;
export const LET_GO_LINE = "Somebody has moved the skier. They are lying further down.";
export const WAIT_LINE = " Push off when you are both ready.";

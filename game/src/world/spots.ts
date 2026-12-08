/**
 * Where a person stands to use a thing: the entrance of a lift station, the customer side of a counter or hut
 * window, the face of a machine or a board. An interaction is offered only inside its spot's zone, a box in front
 * of that face, so it is not offered from behind a counter, beside a hut or through a station wall.
 * Pure maths and a registry other features can read (world marks); no three.js, no DOM.
 */

export type SpotKind = "lift" | "booth" | "hut" | "shack" | "kiosk" | "stand" | "counter" | "machine" | "board";

export interface InteractionSpot {
  id: string;
  kind: SpotKind;
  ref: string;
  name: string;
  /** "" outdoors (world metres), else the interior id (room metres) */
  room: string;
  x: number;
  z: number;
  y?: number;
  nx: number;
  nz: number;
  yaw: number;
  half: number;
  depth: number;
  back: number;
  aim: number;
}

export const ANY_FACING = -1;
export const ARRIVING_SPEED = 1;

/** Extra metres the shown spot keeps all round, so its prompt does not flicker at the zone's edge. */
export const SPOT_SLACK = 0.5;
export const LIFT_SLACK = 2;
export const COUNTER_REACH_M = 1.7;
export const COUNTER_LEAN_M = 0.35;
export const SPOT_TOUCH = 1.0;

export function makeSpot(o: Omit<InteractionSpot, "yaw" | "id"> & { id?: string }): InteractionSpot {
  const l = Math.hypot(o.nx, o.nz) || 1;
  const nx = o.nx / l,
    nz = o.nz / l;
  return { ...o, id: o.id ?? `${o.kind}:${o.ref}`, nx, nz, yaw: Math.atan2(nx, nz) };
}

/** Metres in front of the face (negative = behind it). */
export function spotAhead(sp: InteractionSpot, x: number, z: number): number {
  return (x - sp.x) * sp.nx + (z - sp.z) * sp.nz;
}

/** Metres to the side of the face's middle (signed). */
export function spotAcross(sp: InteractionSpot, x: number, z: number): number {
  return -(x - sp.x) * sp.nz + (z - sp.z) * sp.nx;
}

export function inSpot(sp: InteractionSpot, x: number, z: number, slack = 0): boolean {
  const a = spotAhead(sp, x, z);
  if (a < -sp.back - slack || a > sp.depth + slack) return false;
  return Math.abs(spotAcross(sp, x, z)) <= sp.half + slack;
}

export function spotFacing(sp: InteractionSpot, yaw: number): number {
  return Math.sin(yaw) * sp.nx + Math.cos(yaw) * sp.nz;
}

export function spotGap(sp: InteractionSpot, x: number, z: number): number {
  const a = spotAhead(sp, x, z),
    c = Math.abs(spotAcross(sp, x, z));
  return Math.max(-sp.back - a, a - sp.depth, c - sp.half, 0) - (sp.kind === "lift" ? LIFT_SLACK : SPOT_SLACK);
}

export function spotDistance(sp: InteractionSpot, x: number, z: number): number {
  const a = Math.max(0, spotAhead(sp, x, z));
  const c = Math.max(0, Math.abs(spotAcross(sp, x, z)) - sp.half);
  return Math.hypot(a, c);
}

export function spotOffers(sp: InteractionSpot, x: number, z: number, yaw: number, viewYaw: number | null, held: boolean, moving = false): boolean {
  if (!inSpot(sp, x, z, held ? (sp.kind === "lift" ? LIFT_SLACK : SPOT_SLACK) : 0)) return false;
  if (held || moving || sp.aim <= ANY_FACING || spotAhead(sp, x, z) < SPOT_TOUCH) return true;
  return spotFacing(sp, yaw) >= sp.aim || (viewYaw !== null && spotFacing(sp, viewYaw) >= sp.aim);
}

export function spotStand(sp: InteractionSpot, d = 0.8): { x: number; z: number; yaw: number } {
  return { x: sp.x + sp.nx * d, z: sp.z + sp.nz * d, yaw: sp.yaw };
}

/**
 * The spot one action offers, with hysteresis: the shown spot stays while it is still on offer with slack; a new
 * one must be fully inside its zone (and faced, if it asks to be). Nearest face first. Allocates nothing.
 */
export class SpotReach {
  private cur: InteractionSpot | null = null;
  constructor(private readonly spots: () => readonly InteractionSpot[]) {}

  pick(x: number, z: number, yaw: number, viewYaw: number | null = null, moving = false): InteractionSpot | null {
    const cur = this.cur;
    if (cur && spotOffers(cur, x, z, yaw, viewYaw, true)) return cur;
    let best: InteractionSpot | null = null,
      bd = Infinity;
    const list = this.spots();
    for (let i = 0; i < list.length; i++) {
      const sp = list[i];
      if (!spotOffers(sp, x, z, yaw, viewYaw, false, moving)) continue;
      const d = spotDistance(sp, x, z);
      if (d < bd) {
        bd = d;
        best = sp;
      }
    }
    this.cur = best;
    return best;
  }

  reset(): void {
    this.cur = null;
  }
}

export interface LiftLike {
  id: string;
  name: string;
  type: string;
  points: readonly (readonly [number, number])[] | readonly number[][];
}

export function liftStation(type: string): { halfL: number; half: number; depth: number } {
  const big = type === "gondola" || type === "chair_lift";
  const halfL = type === "gondola" ? 11 : big ? 7 : 1.5;
  // half the queue maze's width plus a metre; a magic carpet has no maze
  const half = big ? 4 : type === "magic_carpet" ? 2 : 2.5;
  const depth = big ? 1.5 + 12 + 5 : type === "magic_carpet" ? 6 : 1.5 + 7 + 4;
  return { halfL, half, depth };
}

const LIFT_LINE_GAP_MAX = 3.2;
const LIFT_TYPES = ["gondola", "chair_lift", "t-bar", "platter", "drag_lift", "magic_carpet", "other"];

export function liftReachMax(): number {
  let m = 0;
  for (const t of LIFT_TYPES) {
    const st = liftStation(t);
    m = Math.max(m, Math.hypot(st.halfL + LIFT_MAX_SHIFT + st.depth + LIFT_SLACK, LIFT_LINE_GAP_MAX + st.half + LIFT_SLACK));
  }
  return m;
}

export const LIFT_AIM = -0.3;

/** A lift's queue is never cut shorter than this by a building in its way (m). */
const LIFT_MIN_DEPTH = 4;
const LIFT_MAX_SHIFT = 6;

/**
 * The entrance of a lift's bottom station: the downhill face of the station, on the line, the queue in front.
 * `blocked` says where a building stands (the map's own station buildings do not always match the drawn station):
 * the entrance moves out past one at the face, and the queue ends where one stands in its way.
 */
export function liftEntrySpot(l: LiftLike, blocked?: (x: number, z: number) => boolean): InteractionSpot {
  const [bx, bz] = l.points[0];
  const [cx, cz] = l.points[1];
  const len = Math.hypot(cx - bx, cz - bz) || 1;
  const ux = (cx - bx) / len,
    uz = (cz - bz) / len;
  const st = liftStation(l.type);
  let x = bx - ux * st.halfL,
    z = bz - uz * st.halfL;
  let depth = st.depth;
  if (blocked) {
    // the first half metre out from the face must be open ground
    let shift = 0;
    while (shift < LIFT_MAX_SHIFT && blocked(x - ux * (shift + 0.5), z - uz * (shift + 0.5))) shift += 0.5;
    if (shift < LIFT_MAX_SHIFT) {
      x -= ux * shift;
      z -= uz * shift;
    }
    for (let d = 1; d < depth; d += 0.5)
      if (blocked(x - ux * d, z - uz * d)) {
        depth = Math.max(LIFT_MIN_DEPTH, d);
        break;
      }
  }
  return makeSpot({
    kind: "lift",
    ref: l.id,
    name: l.name,
    room: "",
    x,
    z,
    nx: -ux,
    nz: -uz,
    half: st.half,
    depth,
    back: 1,
    aim: LIFT_AIM,
  });
}

/** Metres from the start of a lift's up line within which the sim accepts boarding it: liftReachMax() and a metre. */
export const LIFT_BOARD_M = liftReachMax() + 1;

const OUTDOOR_COUNTER_FACE_M = 0.75 + 0.275;
const OUTDOOR_COUNTER_HALF_M = 0.95 + 0.25;

export function scratchSpot(kind: SpotKind): InteractionSpot {
  return makeSpot({ kind, ref: "", name: "", room: "", x: 0, z: 0, nx: 0, nz: 1, half: 0, depth: 0, back: 0, aim: ANY_FACING });
}

export function outdoorCounter(out: InteractionSpot, x: number, z: number, yaw: number): InteractionSpot {
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  out.x = x + fx * OUTDOOR_COUNTER_FACE_M;
  out.z = z + fz * OUTDOOR_COUNTER_FACE_M;
  out.nx = fx;
  out.nz = fz;
  out.yaw = Math.atan2(fx, fz);
  out.half = OUTDOOR_COUNTER_HALF_M;
  out.depth = COUNTER_REACH_M;
  out.back = COUNTER_LEAN_M;
  return out;
}

class SpotRegistry {
  private readonly list: InteractionSpot[] = [];
  private readonly byId = new Map<string, InteractionSpot>();

  add(sp: InteractionSpot): InteractionSpot {
    const old = this.byId.get(sp.id);
    if (old) this.list.splice(this.list.indexOf(old), 1);
    this.list.push(sp);
    this.byId.set(sp.id, sp);
    return sp;
  }

  get(id: string): InteractionSpot | null {
    return this.byId.get(id) ?? null;
  }

  /** All spots; the array is the registry's own: do not change it. */
  all(): readonly InteractionSpot[] {
    return this.list;
  }

  /** Spots of one kind in one room ("" = outdoors), as a new array (at load, not per frame). */
  of(kind: SpotKind, room = ""): InteractionSpot[] {
    return this.list.filter((s) => s.kind === kind && s.room === room);
  }
}

export const interactionSpots = new SpotRegistry();

/**
 * Where a person stands to use a thing: the entrance of a lift station, the customer side of a counter or hut
 * window, the face of a machine or a board. An interaction is offered only inside its spot's zone, a box in front
 * of that face, so it is not offered from behind a counter, beside a hut or through a station wall.
 * Pure maths and a registry other features can read (world marks); no three.js, no DOM.
 */

/** hut: a SkiBuddy rental hut; shack: the ice-fishing hut's counter window */
export type SpotKind = "lift" | "booth" | "hut" | "shack" | "kiosk" | "stand" | "counter" | "machine" | "board";

export interface InteractionSpot {
  /** stable for the life of the page: `<kind>:<the thing's own id>` */
  id: string;
  kind: SpotKind;
  /** the thing's own id (lift id, hut name, machine id) */
  ref: string;
  /** shown on a mark */
  name: string;
  /** "" outdoors (world metres), else the interior id (room metres) */
  room: string;
  /** the middle of the face the customer stands at */
  x: number;
  z: number;
  /** ground or floor height at (x, z) when known */
  y?: number;
  /** unit normal of the face, from the thing towards the customer */
  nx: number;
  nz: number;
  /** the yaw of a customer facing the thing: forward (-sin yaw, -cos yaw) is (-nx, -nz) */
  yaw: number;
  /** half the face's width (m) */
  half: number;
  /** how far out in front of the face the zone reaches (m) */
  depth: number;
  /** how far behind the face line it still reaches: a step into a gate, a lean over a counter (m) */
  back: number;
  /** the least cosine between the customer's facing and the way to the face (ANY_FACING = any way) */
  aim: number;
}

/** A spot that is offered whichever way the customer faces. */
export const ANY_FACING = -1;
/** Faster than this (m/s) someone is arriving: a skier sliding in sideways or backwards is not asked to face it. */
export const ARRIVING_SPEED = 1;

/** Extra metres the shown spot keeps all round, so its prompt does not flicker at the zone's edge. */
export const SPOT_SLACK = 0.5;
/** A lift's zone is deep: the shown lift keeps this much more along the queue. */
export const LIFT_SLACK = 2;
/** A counter or a window: how far out in front of it a customer is served (arm's reach and a step). */
export const COUNTER_REACH_M = 1.7;
/** How far past the face line a customer may still be: leaning into a hatch or over a ledge. */
export const COUNTER_LEAN_M = 0.35;
/** Closer to the face than this, the facing rule no longer applies (bumped right into it). */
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

/** Is (x, z) inside the zone, grown by `slack` m all round? */
export function inSpot(sp: InteractionSpot, x: number, z: number, slack = 0): boolean {
  const a = spotAhead(sp, x, z);
  if (a < -sp.back - slack || a > sp.depth + slack) return false;
  return Math.abs(spotAcross(sp, x, z)) <= sp.half + slack;
}

/** -1..1: how directly someone facing `yaw` looks at the face (1 = square on, 0 = side on, -1 = back to it). */
export function spotFacing(sp: InteractionSpot, yaw: number): number {
  return Math.sin(yaw) * sp.nx + Math.cos(yaw) * sp.nz;
}

/**
 * How far (x, z) is outside the zone a shown prompt keeps (the spot's slack included), along the farther axis:
 * 0 or less wherever the prompt can show. The interaction marks fade out by it (src/marks/select.ts).
 */
export function spotGap(sp: InteractionSpot, x: number, z: number): number {
  const a = spotAhead(sp, x, z),
    c = Math.abs(spotAcross(sp, x, z));
  return Math.max(-sp.back - a, a - sp.depth, c - sp.half, 0) - (sp.kind === "lift" ? LIFT_SLACK : SPOT_SLACK);
}

/** Distance from (x, z) to the nearest point of the face. */
export function spotDistance(sp: InteractionSpot, x: number, z: number): number {
  const a = Math.max(0, spotAhead(sp, x, z));
  const c = Math.max(0, Math.abs(spotAcross(sp, x, z)) - sp.half);
  return Math.hypot(a, c);
}

/**
 * Is the spot on offer to someone at (x, z) facing `yaw` (or looking along `viewYaw`, the camera)? `held`: it is
 * the spot already shown, which keeps it a little past the edge and whichever way the person turns. `moving`:
 * arriving (faster than ARRIVING_SPEED), which does not ask for facing either.
 */
export function spotOffers(sp: InteractionSpot, x: number, z: number, yaw: number, viewYaw: number | null, held: boolean, moving = false): boolean {
  if (!inSpot(sp, x, z, held ? (sp.kind === "lift" ? LIFT_SLACK : SPOT_SLACK) : 0)) return false;
  if (held || moving || sp.aim <= ANY_FACING || spotAhead(sp, x, z) < SPOT_TOUCH) return true;
  return spotFacing(sp, yaw) >= sp.aim || (viewYaw !== null && spotFacing(sp, viewYaw) >= sp.aim);
}

/** Where to stand to use it: `d` m out from the middle of the face, facing it (tests, scripted arrivals). */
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

  /** The spot on offer at (x, z) facing `yaw` (and camera `viewYaw`), or null; `moving`: arriving at speed. */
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

  /** Forget the shown spot (the player left the scene, a menu took over). */
  reset(): void {
    this.cur = null;
  }
}

// ------------------------------------------------------------------ lift entrances

/** The lift as the spot needs it (src/types.ts LiftData). */
export interface LiftLike {
  id: string;
  name: string;
  type: string;
  points: readonly (readonly [number, number])[] | readonly number[][];
}

/**
 * Station and queue sizes, as the world draws them: the station box is centred on the bottom of the line
 * (src/world/lifts.ts), the queue maze starts 1.5 m below its face and runs 12 m (chairs, gondolas) or 7 m down
 * the line (src/world/props.ts placeLiftBases), and the NPC queue stands on the same line (src/npc/skiers.ts).
 */
export function liftStation(type: string): { halfL: number; half: number; depth: number } {
  const big = type === "gondola" || type === "chair_lift";
  // the station's half length along the line
  const halfL = type === "gondola" ? 11 : big ? 7 : 1.5;
  // half the queue maze's width plus a metre; a magic carpet has no maze
  const half = big ? 4 : type === "magic_carpet" ? 2 : 2.5;
  // the maze and a run-in beyond it, so a skier arriving at speed gets the prompt in time
  const depth = big ? 1.5 + 12 + 5 : type === "magic_carpet" ? 6 : 1.5 + 7 + 4;
  return { halfL, half, depth };
}

/** The widest offset of a lift's up line from its centreline (the gondola's, src/world/lifts.ts specFor). */
const LIFT_LINE_GAP_MAX = 3.2;
const LIFT_TYPES = ["gondola", "chair_lift", "t-bar", "platter", "drag_lift", "magic_carpet", "other"];

/**
 * The farthest a player still offered a lift can stand from the start of its up line, over every kind of lift:
 * the station's half length, the most a building can push the entrance out, the queue, the shown lift's slack,
 * and across: the line's offset, the queue's half width and the slack. The sim accepts boarding within this.
 */
export function liftReachMax(): number {
  let m = 0;
  for (const t of LIFT_TYPES) {
    const st = liftStation(t);
    m = Math.max(m, Math.hypot(st.halfL + LIFT_MAX_SHIFT + st.depth + LIFT_SLACK, LIFT_LINE_GAP_MAX + st.half + LIFT_SLACK));
  }
  return m;
}

/**
 * Least facing for a lift entrance when standing still: not turned away from the station (within about 107°), so
 * someone who stopped side-on in the queue still gets it; someone walking past it backwards does not.
 */
export const LIFT_AIM = -0.3;

/** A lift's queue is never cut shorter than this by a building in its way (m). */
const LIFT_MIN_DEPTH = 4;
/** How far a building at the station's face may push the entrance out along the queue (m). */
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

// ------------------------------------------------------------------ outdoor bar counters

/** An outdoor bar counter stands 0.75 m ahead of the bartender's post, 0.55 m deep and 1.9 m wide (src/npc/rig.ts). */
const OUTDOOR_COUNTER_FACE_M = 0.75 + 0.275;
const OUTDOOR_COUNTER_HALF_M = 0.95 + 0.25;

/** A spot to reuse with outdoorCounter() (the counters come and go with their bartenders). */
export function scratchSpot(kind: SpotKind): InteractionSpot {
  return makeSpot({ kind, ref: "", name: "", room: "", x: 0, z: 0, nx: 0, nz: 1, half: 0, depth: 0, back: 0, aim: ANY_FACING });
}

/** The customer side of the outdoor bar counter at a bartender's post (x, z) facing `yaw`, written into `out`. */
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

// ------------------------------------------------------------------ the registry

/**
 * Every spot placed so far (outdoors, and each interior's counters once its room is built). Read-only for other
 * features.
 */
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

/** The interaction points of the world: lift entrances, booths, huts, kiosks, stands, counters, machines, boards. */
export const interactionSpots = new SpotRegistry();

/**
 * The customer side of a room's counters and machines, found from the room's own solids: the side of the nearest
 * solid that the point stands in front of. A point gets a spot (src/world/spots.ts) only when such a side is found;
 * the others keep their circle. Pure: layout.ts runs it on every room it builds.
 */
import { COUNTER_LEAN_M, COUNTER_REACH_M, makeSpot, inSpot, type InteractionSpot, ANY_FACING } from "../world/spots";
import type { InteriorLayout, Point, PointKind, Rect } from "./layout";

/** Serving counters: the customer is served anywhere along them, within arm's reach. */
const COUNTERS: ReadonlySet<PointKind> = new Set<PointKind>(["bar", "counter", "coat"]);
/** Things used from their front: within their own reach (the point's radius), and no further out than this. */
const MACHINES: ReadonlySet<PointKind> = new Set<PointKind>(["jukebox", "slots", "fridge", "minibar", "tank", "quiz", "songbook"]);
const MACHINE_REACH_M = 1.6;
/** A point further than this from every solid has no face to stand at. */
const FACE_SEARCH_M = 1.3;
/** The zone runs this far past either end of a counter's side. */
const END_M = 0.2;

/** The side of `r` that (x, z) stands square in front of: [distance, outward nx, nz, face x, z, half span]. */
function sideOf(r: Rect, x: number, z: number): [number, number, number, number, number, number] | null {
  const dx = Math.max(r.x0 - x, 0, x - r.x1),
    dz = Math.max(r.z0 - z, 0, z - r.z1);
  // inside the solid, or off a corner (in front of no side)
  if (dx > 0 === dz > 0) return null;
  if (dx > 0) {
    const s = x > r.x1 ? 1 : -1;
    return [dx, s, 0, s > 0 ? r.x1 : r.x0, (r.z0 + r.z1) / 2, (r.z1 - r.z0) / 2];
  }
  const s = z > r.z1 ? 1 : -1;
  return [dz, 0, s, (r.x0 + r.x1) / 2, s > 0 ? r.z1 : r.z0, (r.x1 - r.x0) / 2];
}

/** The spot of one point: in front of the nearest solid side, or null when there is none close by. */
export function pointSpot(lay: Pick<InteriorLayout, "id" | "solids">, p: Point, i: number): InteractionSpot | null {
  const counter = COUNTERS.has(p.kind);
  if (!counter && !MACHINES.has(p.kind)) return null;
  let best: ReturnType<typeof sideOf> = null;
  for (const r of lay.solids) {
    const f = sideOf(r, p.x, p.z);
    if (f && f[0] < FACE_SEARCH_M && (!best || f[0] < best[0])) best = f;
  }
  if (!best) return null;
  const [ahead, nx, nz, fx, fz, span] = best;
  // a counter is served along its whole side; a machine against a longer solid (a jukebox on a platform's side)
  // only across its own reach, centred where it stands
  const whole = counter || span <= p.r;
  return makeSpot({
    id: `counter:${lay.id}:${i}`,
    kind: counter ? "counter" : "machine",
    ref: `${lay.id}:${i}`,
    name: p.label,
    room: lay.id,
    x: whole || nx !== 0 ? fx : p.x,
    z: whole || nz !== 0 ? fz : p.z,
    nx,
    nz,
    half: whole ? span + END_M : p.r,
    depth: counter ? COUNTER_REACH_M : Math.min(MACHINE_REACH_M, ahead + p.r),
    back: COUNTER_LEAN_M,
    aim: ANY_FACING,
  });
}

/** Give every counter and machine of the room its spot (layout.ts, as the room is built). */
export function faceCounters(lay: InteriorLayout): void {
  lay.points.forEach((p, i) => {
    const sp = pointSpot(lay, p, i);
    if (sp) p.spot = sp;
  });
}

/** Is (x, z) where the point can be used? Its spot when it has one, else its circle. */
export function pointReach(p: Point, x: number, z: number, slack = 0): boolean {
  if (p.spot) return inSpot(p.spot, x, z, slack);
  return Math.hypot(p.x - x, p.z - z) <= p.r;
}

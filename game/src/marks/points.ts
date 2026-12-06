/**
 * Where a player walks to use something: one point per serving counter, machine front, lift gate, game spot,
 * board or door, with the way the player faces while using it and what kind of thing it is. Plain geometry over
 * data other systems already hold; it decides nothing about whether the thing can be used right now (that stays
 * with each E action in src/player/actions.ts and with the marks glue).
 */
import { BOARD_REACH, COURT_REACH, DOOR_REACH, FIRE_REACH } from "../player/reach";
import { spotStand, type InteractionSpot } from "../world/spots";
import type { Point, PointKind } from "../interiors/layout";
import type { VenueData } from "../types";

/**
 * What a point offers. Named so the big map's venue kinds can be folded into one list later: a short noun per
 * kind of service, not per system.
 */
export type InteractionKind = "buy" | "cash" | "ticket" | "lift" | "game" | "info" | "door" | "fire";

export interface InteractionPoint {
  /** stable within a session: "<source>:<id>" */
  id: string;
  kind: InteractionKind;
  /** where the player stands to use it (world metres; indoors: room coordinates) */
  x: number;
  z: number;
  /** the yaw the player has while facing it (forward is (−sin yaw, −cos yaw)) */
  yaw: number;
  /** where its E action measures from, and how far E reaches from there (src/player/reach.ts) */
  ax: number;
  az: number;
  reach: number;
  /** a thing used from in front of it: E offers it in this zone instead (src/world/spots.ts; ax, az, reach unused) */
  zone?: InteractionSpot;
}

/** what the points are made from: every source is optional (its feature may be off) */
export interface PointSources {
  venues?: readonly VenueData[];
  /**
   * The places used from in front of them (src/world/spots.ts): lift entrances, rental huts, the tours kiosk, the
   * fireworks stand, the ice-fishing hut, machines, map boards and racks. Room counters and booths are left out.
   */
  spots?: readonly InteractionSpot[];
  /** boards with no front to stand at (the yards' notice boards) */
  boards?: readonly { kind: string; x: number; z: number; name: string }[];
  /** the mölkky court */
  games?: readonly { id: "game:molkky"; x: number; z: number }[];
  /** fires a log can go on (src/world/heat.ts) */
  fires?: readonly { id: string; x: number; z: number }[];
}

/** the yaw a player at (x, z) has when facing (tx, tz) */
export const yawToward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(x - tx, z - tz);

/** where the mark of a spot stands: this far out from its face, or half its depth when that is less (m) */
const SPOT_MARK_OUT = 1;

/** what a spot of each kind offers (booths and room counters get no mark: the lift's and the room's own do) */
function spotPoint(sp: InteractionSpot): { id: string; kind: InteractionKind } | null {
  switch (sp.kind) {
    case "lift":
      return { id: `lift:${sp.ref}`, kind: "lift" };
    case "machine":
      return { id: `things:${sp.ref}`, kind: sp.ref.startsWith("atm") ? "cash" : "buy" };
    case "hut":
      return { id: `skis:${sp.ref}`, kind: "buy" };
    case "kiosk":
      return { id: "tours:desk", kind: "buy" };
    case "stand":
      return { id: "season:stand", kind: "buy" };
    case "shack":
      return { id: "game:ice", kind: "game" };
    case "board":
      return { id: `board:${sp.ref}`, kind: "info" };
    default:
      return null;
  }
}

/**
 * Every point a player can walk to and use, from the systems that hold them. Called once the world and the
 * systems exist (and again when a source grows); not per frame.
 */
export function interactionPoints(src: PointSources): InteractionPoint[] {
  const out: InteractionPoint[] = [];
  /** a point at (x, z), its reach measured from there */
  const at = (id: string, kind: InteractionKind, x: number, z: number, yaw: number, reach: number) => out.push({ id, kind, x, z, yaw, ax: x, az: z, reach });
  for (const sp of src.spots ?? []) {
    if (sp.room) continue;
    const what = spotPoint(sp);
    if (!what) continue;
    const st = spotStand(sp, Math.min(SPOT_MARK_OUT, sp.depth / 2));
    out.push({ ...what, x: st.x, z: st.z, yaw: st.yaw, ax: sp.x, az: sp.z, reach: 0, zone: sp });
  }
  for (const g of src.games ?? []) at(g.id, "game", g.x, g.z, 0, COURT_REACH);
  for (const b of src.boards ?? []) at(`board:${Math.round(b.x)}:${Math.round(b.z)}`, "info", b.x, b.z, 0, BOARD_REACH);
  for (const f of src.fires ?? []) at(`fire:${f.id}`, "fire", f.x, f.z, 0, FIRE_REACH);
  for (const v of src.venues ?? []) at(`door:${v.id}`, "door", v.door[0], v.door[1], yawToward(v.door[0], v.door[1], v.x, v.z), DOOR_REACH);
  return out;
}

/** room points someone serves at */
const SERVED: ReadonlySet<PointKind> = new Set<PointKind>(["bar", "counter", "coat", "bell"]);

/**
 * The points of a room's serving counters, in room coordinates. A counter with a customer side
 * (src/interiors/counterFaces.ts) is offered in that zone, so its mark fades there; the others keep their circle.
 */
export function roomPoints(room: string, points: readonly Point[]): InteractionPoint[] {
  const out: InteractionPoint[] = [];
  points.forEach((p, k) => {
    if (!SERVED.has(p.kind)) return;
    out.push({ id: `room:${room}:${k}`, kind: "buy", x: p.x, z: p.z, yaw: p.spot?.yaw ?? 0, ax: p.x, az: p.z, reach: p.r, zone: p.spot });
  });
  return out;
}

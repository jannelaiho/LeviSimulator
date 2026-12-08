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

export type InteractionKind = "buy" | "cash" | "ticket" | "lift" | "game" | "info" | "door" | "fire";

export interface InteractionPoint {
  id: string;
  kind: InteractionKind;
  /** where the player stands to use it (world metres; indoors: room coordinates) */
  x: number;
  z: number;
  yaw: number;
  ax: number;
  az: number;
  reach: number;
  zone?: InteractionSpot;
}

export interface PointSources {
  venues?: readonly VenueData[];
  spots?: readonly InteractionSpot[];
  boards?: readonly { kind: string; x: number; z: number; name: string }[];
  games?: readonly { id: "game:molkky"; x: number; z: number }[];
  fires?: readonly { id: string; x: number; z: number }[];
}

export const yawToward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(x - tx, z - tz);

const SPOT_MARK_OUT = 1;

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

const SERVED: ReadonlySet<PointKind> = new Set<PointKind>(["bar", "counter", "coat", "bell"]);

export function roomPoints(room: string, points: readonly Point[]): InteractionPoint[] {
  const out: InteractionPoint[] = [];
  points.forEach((p, k) => {
    if (!SERVED.has(p.kind)) return;
    out.push({ id: `room:${room}:${k}`, kind: "buy", x: p.x, z: p.z, yaw: p.spot?.yaw ?? 0, ax: p.x, az: p.z, reach: p.r, zone: p.spot });
  });
  return out;
}

/**
 * Where a player walks to use something: one point per serving counter, machine front, lift gate, game spot,
 * board or door, with the way the player faces while using it and what kind of thing it is. Plain geometry over
 * data other systems already hold; it decides nothing about whether the thing can be used right now (that stays
 * with each E action in src/player/actions.ts and with the marks glue).
 */
import {
  BOARD_REACH,
  COURT_REACH,
  DESK_FRONT,
  DESK_REACH,
  DOOR_REACH,
  FIRE_REACH,
  HUT_COUNTER_FRONT,
  HUT_R,
  ICE_HUT_REACH,
  LIFT_REACH,
  MACHINE_FRONT,
  MACHINE_REACH,
  STAND_REACH,
} from "../player/reach";
import type { LiftData, VenueData } from "../types";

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
}

/** what the points are made from: every source is optional (its feature may be off) */
export interface PointSources {
  venues?: readonly VenueData[];
  lifts?: readonly LiftData[];
  /** ATMs and vending machines; the front faces (sin yaw, cos yaw) */
  machines?: readonly { id: string; kind: "atm" | "vend"; x: number; z: number; yaw: number }[];
  boards?: readonly { kind: string; x: number; z: number; name: string }[];
  /** SkiBuddy rental huts; the counter faces (sin yaw, cos yaw) */
  huts?: readonly { x: number; z: number; yaw: number; name: string }[];
  /** the tours booking kiosk; the hatch is served from (−sin yaw, −cos yaw) */
  toursDesk?: { x: number; z: number; yaw: number } | null;
  /** the mölkky court and the ice-fishing hut */
  games?: readonly { id: "game:molkky" | "game:ice"; x: number; z: number }[];
  /** the fireworks stand */
  stand?: readonly [number, number] | null;
  /** fires a log can go on (src/world/heat.ts) */
  fires?: readonly { id: string; x: number; z: number }[];
}

/** the yaw a player at (x, z) has when facing (tx, tz) */
export const yawToward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(x - tx, z - tz);

/** metres from a rental hut's centre to the customer side of its counter (HUT_COUNTER_M 1.5, past the awning) */
const HUT_FRONT = 2.6;

/**
 * The gate at the head of a lift's queue maze, where the pass is checked: the same geometry as the maze
 * (src/world/props.ts placeLiftBases), a metre in front of the station. The player faces up the lift.
 */
export function liftGate(lift: LiftData, out: { x: number; z: number; yaw: number }): boolean {
  if (lift.points.length < 2) return false;
  const [bx, bz] = lift.points[0];
  const [cx, cz] = lift.points[1];
  const l = Math.hypot(cx - bx, cz - bz) || 1;
  const dx = (cx - bx) / l,
    dz = (cz - bz) / l;
  const big = lift.type === "gondola" || lift.type === "chair_lift";
  const halfL = lift.type === "gondola" ? 11 : big ? 7 : 2;
  const back = lift.type === "magic_carpet" ? 2 : halfL + 1;
  out.x = bx - dx * back;
  out.z = bz - dz * back;
  out.yaw = Math.atan2(-dx, -dz);
  return true;
}

/**
 * Every point a player can walk to and use, from the systems that hold them. Called once the world and the
 * systems exist (and again when a source grows); not per frame.
 */
export function interactionPoints(src: PointSources): InteractionPoint[] {
  const out: InteractionPoint[] = [];
  /** a point at (x, z), its reach measured from there */
  const at = (id: string, kind: InteractionKind, x: number, z: number, yaw: number, reach: number) => out.push({ id, kind, x, z, yaw, ax: x, az: z, reach });
  for (const m of src.machines ?? []) {
    const x = m.x + Math.sin(m.yaw) * MACHINE_FRONT,
      z = m.z + Math.cos(m.yaw) * MACHINE_FRONT;
    at(`things:${m.id}`, m.kind === "atm" ? "cash" : "buy", x, z, m.yaw, MACHINE_REACH);
  }
  for (const h of src.huts ?? []) {
    // E reaches HUT_R from the counter or from the hut's edge: both lie within HUT_R + HUT_COUNTER_FRONT of the centre
    const x = h.x + Math.sin(h.yaw) * HUT_FRONT,
      z = h.z + Math.cos(h.yaw) * HUT_FRONT;
    out.push({ id: `skis:${h.name}:${Math.round(h.x)}`, kind: "buy", x, z, yaw: h.yaw, ax: h.x, az: h.z, reach: HUT_R + HUT_COUNTER_FRONT });
  }
  const d = src.toursDesk;
  if (d) at("tours:desk", "buy", d.x - Math.sin(d.yaw) * DESK_FRONT, d.z - Math.cos(d.yaw) * DESK_FRONT, d.yaw + Math.PI, DESK_REACH);
  if (src.stand) at("season:stand", "buy", src.stand[0], src.stand[1], 0, STAND_REACH);
  for (const g of src.games ?? []) at(g.id, "game", g.x, g.z, 0, g.id === "game:molkky" ? COURT_REACH : ICE_HUT_REACH);
  for (const b of src.boards ?? []) at(`board:${Math.round(b.x)}:${Math.round(b.z)}`, "info", b.x, b.z, 0, BOARD_REACH);
  for (const lift of src.lifts ?? []) {
    // the mark stands at the gate; E already works within LIFT_REACH of the station behind it
    const p: InteractionPoint = { id: `lift:${lift.id}`, kind: "lift", x: 0, z: 0, yaw: 0, ax: 0, az: 0, reach: LIFT_REACH };
    if (!liftGate(lift, p)) continue;
    p.ax = lift.points[0][0];
    p.az = lift.points[0][1];
    out.push(p);
  }
  for (const f of src.fires ?? []) at(`fire:${f.id}`, "fire", f.x, f.z, 0, FIRE_REACH);
  for (const v of src.venues ?? []) at(`door:${v.id}`, "door", v.door[0], v.door[1], yawToward(v.door[0], v.door[1], v.x, v.z), DOOR_REACH);
  return out;
}

/**
 * Where a player walks to use something: one point per serving counter, machine front, lift gate, game spot,
 * board or door, with the way the player faces while using it and what kind of thing it is. Plain geometry over
 * data other systems already hold; it decides nothing about whether the thing can be used right now (that stays
 * with each E action in src/player/actions.ts and with the marks glue).
 */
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
  games?: readonly { id: string; x: number; z: number }[];
  /** the fireworks stand */
  stand?: readonly [number, number] | null;
  /** fires a log can go on (src/world/heat.ts) */
  fires?: readonly { id: string; x: number; z: number }[];
}

/** the yaw a player at (x, z) has when facing (tx, tz) */
export const yawToward = (x: number, z: number, tx: number, tz: number): number => Math.atan2(x - tx, z - tz);

/** metres from a machine's centre to where you stand at its front */
const MACHINE_FRONT = 0.8;
/** metres from a rental hut's centre to the customer side of its counter (HUT_COUNTER_M 1.5, past the awning) */
const HUT_FRONT = 2.6;
/** metres from the tours kiosk to its customer side (its E action measures from 1.6 m) */
const DESK_FRONT = 1.6;

/**
 * The gate at the head of a lift's queue maze, where the pass is checked: the same geometry as the maze
 * (src/world/props.ts placeLiftBases), a metre in front of the station. The player faces up the lift.
 */
export function liftGate(lift: LiftData, out: InteractionPoint): InteractionPoint | null {
  if (lift.points.length < 2) return null;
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
  return out;
}

/**
 * Every point a player can walk to and use, from the systems that hold them. Called once the world and the
 * systems exist (and again when a source grows); not per frame.
 */
export function interactionPoints(src: PointSources): InteractionPoint[] {
  const out: InteractionPoint[] = [];
  const front = (id: string, kind: InteractionKind, x: number, z: number, yaw: number, d: number) =>
    out.push({ id, kind, x: x + Math.sin(yaw) * d, z: z + Math.cos(yaw) * d, yaw });
  for (const m of src.machines ?? []) front(`things:${m.id}`, m.kind === "atm" ? "cash" : "buy", m.x, m.z, m.yaw, MACHINE_FRONT);
  for (const h of src.huts ?? []) front(`skis:${h.name}:${Math.round(h.x)}`, "buy", h.x, h.z, h.yaw, HUT_FRONT);
  const d = src.toursDesk;
  if (d) front("tours:desk", "buy", d.x, d.z, d.yaw + Math.PI, DESK_FRONT);
  if (src.stand) out.push({ id: "season:stand", kind: "buy", x: src.stand[0], z: src.stand[1], yaw: 0 });
  for (const g of src.games ?? []) out.push({ id: g.id, kind: "game", x: g.x, z: g.z, yaw: 0 });
  for (const b of src.boards ?? []) out.push({ id: `board:${Math.round(b.x)}:${Math.round(b.z)}`, kind: "info", x: b.x, z: b.z, yaw: 0 });
  for (const lift of src.lifts ?? []) {
    const p: InteractionPoint = { id: `lift:${lift.id}`, kind: "lift", x: 0, z: 0, yaw: 0 };
    if (liftGate(lift, p)) out.push(p);
  }
  for (const f of src.fires ?? []) out.push({ id: `fire:${f.id}`, kind: "fire", x: f.x, z: f.z, yaw: 0 });
  for (const v of src.venues ?? []) out.push({ id: `door:${v.id}`, kind: "door", x: v.door[0], z: v.door[1], yaw: yawToward(v.door[0], v.door[1], v.x, v.z) });
  return out;
}

/**
 * Hand actions on the wire: handing something over, taking it, eating, drinking. Pure TS (no DOM / three.js): the
 * Worker imports the validator (worker/room.ts) on top of the generic quest relay check (validQuest).
 *
 * Rides on the existing quest relay ["q", "pass", "hands", data] -> ["Q", id, nick, "pass", "hands", data] (echoed to
 * the sender too), so no new message tag and PROTO stays 1. Old clients ignore the unknown quest id; old servers relay
 * it like any quest message (just without the check below).
 *
 *   pass [act, vessel, face, flags]   I start a hand action now: act ACT.*, vessel VESSEL.* (what is in the hand),
 *                                     face = the yaw I turn to (0..4095, -1 = straight ahead), flags bit 0 = it goes
 *                                     into a pocket at the end (take). Others play the same timing on their clock.
 *
 * Hand-overs between two players need nothing new: both halves are played from the "give" relay ("open" / "done" /
 * "leave", src/social/give.ts), which every client in the room already receives.
 */

export const HANDS_QID = "hands";

/** Wire codes of the actions (never renumber). */
export const ACT = { give: 1, take: 2, eat: 3, drink: 4, light: 5 } as const;
export type ActKind = keyof typeof ACT;
export const ACT_MAX = 5;
export const actName = (code: number): ActKind | null =>
  code === 1 ? "give" : code === 2 ? "take" : code === 3 ? "eat" : code === 4 ? "drink" : code === 5 ? "light" : null;

/**
 * What is in the hand (wire codes, never renumber; src/npc/rig.ts draws each). 0 = nothing (an empty hand reaching).
 */
export const VESSEL = {
  none: 0,
  glass: 1,
  can: 2,
  bottle: 3,
  sparkling: 4,
  shot: 5,
  mug: 6,
  thermos: 7,
  bun: 8,
  sausage: 9,
  meal: 10,
  cig: 11,
  pack: 12,
  cash: 13,
  gift: 14,
  card: 15,
  coal: 16,
  rocket: 17,
} as const;
export type Vessel = (typeof VESSEL)[keyof typeof VESSEL];
export const VESSEL_MAX = 17;

/** flags bit 0: the item goes into a pocket at the end of a take (else it stays in the hand) */
export const HAND_POCKET = 1;

/** Modes (protocol.ts MODES index) a hand action can be sent from: walk, ski (standing), lift, inside. */
const MODES_OK = new Set([0, 1, 2, 3]);

type St = readonly unknown[] | null;
const isInt = (v: unknown, lo: number, hi: number): boolean => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/** Server-side check of a "hands" quest message (on top of validQuest). `s` = the sender's last state. */
export function validHands(op: string, d: readonly unknown[], s: St): boolean {
  if (op !== "pass" || d.length !== 4 || !s || !MODES_OK.has(s[4] as number)) return false;
  if (!isInt(d[0], 1, ACT_MAX) || !isInt(d[1], 0, VESSEL_MAX) || !isInt(d[2], -1, 4095) || !isInt(d[3], 0, HAND_POCKET)) return false;
  if (d[0] === ACT.light) return d[1] === VESSEL.rocket && d[2] === -1 && d[3] === 0 && ((s[4] as number) === 0 || (s[4] as number) === 1);
  return true;
}

export interface HandMsg {
  act: ActKind;
  vessel: Vessel;
  /** yaw to turn to (radians), or NaN = keep facing ahead */
  face: number;
  pocket: boolean;
}

export function handsToWire(m: HandMsg): number[] {
  const t = Number.isFinite(m.face) ? m.face / (Math.PI * 2) : NaN;
  const face = Number.isFinite(t) ? Math.round((t - Math.floor(t)) * 4096) & 4095 : -1;
  return [ACT[m.act], m.vessel, face, m.pocket ? HAND_POCKET : 0];
}

/** Client-side read of a relayed "hands" message; null if it is nothing this client knows. */
export function handsFromWire(op: string, d: readonly unknown[]): HandMsg | null {
  if (op !== "pass" || d.length < 4) return null;
  const act = actName(Number(d[0]));
  const v = Number(d[1]),
    f = Number(d[2]);
  if (!act || !isInt(v, 0, VESSEL_MAX) || !isInt(f, -1, 4095)) return null;
  return { act, vessel: v as Vessel, face: f < 0 ? NaN : (f / 4096) * Math.PI * 2, pocket: (Number(d[3]) & HAND_POCKET) !== 0 };
}

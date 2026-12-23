import { isInt } from "../net/checks.ts";

export const HANDS_QID = "hands";

export const ACT = { give: 1, take: 2, eat: 3, drink: 4, light: 5, pickup: 6, putdown: 7 } as const;
export type ActKind = keyof typeof ACT;
export const ACT_MAX = 7;
const ACT_NAMES = Object.keys(ACT) as ActKind[];
export const actName = (code: number): ActKind | null => ACT_NAMES[code - 1] ?? null;
export const bends = (kind: string): boolean => kind === "pickup" || kind === "putdown";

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

export const HAND_POCKET = 1;

// protocol.ts MODES indices: walk, ski (standing), lift, inside
const MODES_OK = new Set([0, 1, 2, 3]);

type St = readonly unknown[] | null;

export function validHands(op: string, d: readonly unknown[], s: St): boolean {
  if (op !== "pass" || d.length !== 4 || !s || !MODES_OK.has(s[4] as number)) return false;
  if (!isInt(d[0], 1, ACT_MAX) || !isInt(d[1], 0, VESSEL_MAX) || !isInt(d[2], -1, 4095) || !isInt(d[3], 0, HAND_POCKET)) return false;
  if (d[0] === ACT.pickup || d[0] === ACT.putdown) return s[4] === 0 && (d[1] === VESSEL.none || (d[1] === VESSEL.glass && d[3] === 0));
  if (d[0] === ACT.light) return d[1] === VESSEL.rocket && d[2] === -1 && d[3] === 0 && ((s[4] as number) === 0 || (s[4] as number) === 1);
  return true;
}

export interface HandMsg {
  act: ActKind;
  vessel: Vessel;
  face: number;
  pocket: boolean;
}

export function handsToWire(m: HandMsg): number[] {
  const t = Number.isFinite(m.face) ? m.face / (Math.PI * 2) : NaN;
  const face = Number.isFinite(t) ? Math.round((t - Math.floor(t)) * 4096) & 4095 : -1;
  return [ACT[m.act], m.vessel, face, m.pocket ? HAND_POCKET : 0];
}

export function handsFromWire(op: string, d: readonly unknown[]): HandMsg | null {
  if (op !== "pass" || d.length < 4) return null;
  const act = actName(Number(d[0]));
  const v = Number(d[1]),
    f = Number(d[2]);
  if (!act || !isInt(v, 0, VESSEL_MAX) || !isInt(f, -1, 4095)) return null;
  return { act, vessel: v as Vessel, face: f < 0 ? NaN : (f / 4096) * Math.PI * 2, pocket: (Number(d[3]) & HAND_POCKET) !== 0 };
}

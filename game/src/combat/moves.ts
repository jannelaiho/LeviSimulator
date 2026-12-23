export type BaseKind = "punch" | "haymaker" | "shove";
export type MoveId = "jab" | "cross" | "hook" | "haymaker" | "shove" | "lowkick" | "pushkick" | "dropkick" | "stomp";
export type Zone = "head" | "body" | "leg";
export type Limb = "handR" | "handL" | "footR" | "hands" | "feet";

export interface MoveDef {
  base: BaseKind;
  code: number;
  dur: number;
  hitAt: number;
  pre: number;
  post: number;
  energy: number;
  lunge: number;
  limb: Limb;
  tipR: number;
  dmg: number;
  push: number;
  strength: number;
  breaksGuard: boolean;
  heat: number;
  downOnly?: boolean;
  zone?: Zone;
}

export const MOVES: Record<MoveId, MoveDef> = {
  jab: {
    base: "punch",
    code: 1,
    dur: 0.34,
    hitAt: 0.15,
    pre: 0.04,
    post: 0.06,
    energy: 0.6,
    lunge: 0.8,
    limb: "handL",
    tipR: 0.09,
    dmg: 0.8,
    push: 0.9,
    strength: 1,
    breaksGuard: false,
    heat: 6,
  },
  cross: {
    base: "punch",
    code: 2,
    dur: 0.4,
    hitAt: 0.19,
    pre: 0.04,
    post: 0.07,
    energy: 0.8,
    lunge: 1.1,
    limb: "handR",
    tipR: 0.09,
    dmg: 1.1,
    push: 1.3,
    strength: 1,
    breaksGuard: false,
    heat: 8,
  },
  hook: {
    base: "punch",
    code: 3,
    dur: 0.58,
    hitAt: 0.3,
    pre: 0.07,
    post: 0.08,
    energy: 1.2,
    lunge: 1.3,
    limb: "handL",
    tipR: 0.1,
    dmg: 1.7,
    push: 1.9,
    strength: 2,
    breaksGuard: false,
    heat: 10,
  },
  haymaker: {
    base: "haymaker",
    code: 0,
    dur: 0.85,
    hitAt: 0.5,
    pre: 0.08,
    post: 0.1,
    energy: 2.5,
    lunge: 1.5,
    limb: "handR",
    tipR: 0.11,
    dmg: 2.6,
    push: 2.3,
    strength: 2,
    breaksGuard: true,
    heat: 13,
    zone: "head",
  },
  shove: {
    base: "shove",
    code: 0,
    dur: 0.45,
    hitAt: 0.2,
    pre: 0.05,
    post: 0.08,
    energy: 0.6,
    lunge: 1.2,
    limb: "hands",
    tipR: 0.14,
    dmg: 0.4,
    push: 2.6,
    strength: 1,
    breaksGuard: false,
    heat: 4,
    zone: "body",
  },
  lowkick: {
    base: "punch",
    code: 4,
    dur: 0.55,
    hitAt: 0.27,
    pre: 0.06,
    post: 0.08,
    energy: 1.0,
    lunge: 0.6,
    limb: "footR",
    tipR: 0.12,
    dmg: 0.9,
    push: 0.9,
    strength: 1,
    breaksGuard: true,
    heat: 9,
    zone: "leg",
  },
  pushkick: {
    base: "shove",
    code: 5,
    dur: 0.75,
    hitAt: 0.4,
    pre: 0.06,
    post: 0.1,
    energy: 1.6,
    lunge: 0.5,
    limb: "footR",
    tipR: 0.14,
    dmg: 0.8,
    push: 3.6,
    strength: 2,
    breaksGuard: true,
    heat: 9,
    zone: "body",
  },
  dropkick: {
    base: "haymaker",
    code: 6,
    dur: 1.0,
    hitAt: 0.32,
    pre: 0.08,
    post: 0.2,
    energy: 3.5,
    lunge: 3.2,
    limb: "feet",
    tipR: 0.16,
    dmg: 2.0,
    push: 4.6,
    strength: 3,
    breaksGuard: true,
    heat: 12,
    zone: "body",
  },
  stomp: {
    base: "punch",
    code: 7,
    dur: 0.6,
    hitAt: 0.3,
    pre: 0.06,
    post: 0.08,
    energy: 0.8,
    lunge: 0.3,
    limb: "footR",
    tipR: 0.14,
    dmg: 0.5,
    push: 0.6,
    strength: 1,
    breaksGuard: false,
    heat: 16,
    downOnly: true,
    zone: "body",
  },
};

export const MOVE_BY_CODE: (MoveId | null)[] = [null, "jab", "cross", "hook", "lowkick", "pushkick", "dropkick", "stomp"];

export const DEFAULT_MOVE: Record<BaseKind, MoveId> = { punch: "cross", haymaker: "haymaker", shove: "shove" };

export const isKick = (m: MoveId | null | undefined): boolean => m === "lowkick" || m === "pushkick" || m === "dropkick" || m === "stomp";

export const STANCE = { guard: 1, dodge: 2, groggy: 3 } as const;
const OUT_SHIFT = 9;
export function moveBits(code: number, inside: boolean): number {
  const c = code & 7;
  if (!c) return 0;
  if (!inside) return c << OUT_SHIFT;
  return (c & 1 ? 2 : 0) | (c & 2 ? 4 : 0) | (c & 4 ? 64 : 0);
}
export function moveCode(flags: number, inside: boolean): number {
  if (flags & 32768) return 0;
  if (!inside) return (flags >> OUT_SHIFT) & 7;
  return (flags & 2 ? 1 : 0) | (flags & 4 ? 2 : 0) | (flags & 64 ? 4 : 0);
}

export function sloppiness(drunk: number): { slow: number; aimErr: number; selfFall: number } {
  const d = Math.max(0, Math.min(1, drunk));
  return { slow: 1 + d * 0.35, aimErr: d * 0.45, selfFall: d * 0.75 };
}

export const stunScale = (recent: number): number => 1 / (1 + Math.max(0, recent) * 0.55);

export const GETUP_GRACE = 1.4;
export const GUARD_RAISE = 0.12;
export const GUARD_BROKEN = 0.9;
export const DODGE_T = 0.42;
export const DODGE_SLIP = [0.03, 0.32] as const;
export const DODGE_CD = 0.85;

/** `ease`: how many times longer a player with relaxed timing slips blows, and waits for the next dodge */
export interface Dodge {
  t: number;
  dx: number;
  dz: number;
  ease?: number;
}
export const slips = (d: Dodge | null | undefined): boolean => !!d && d.t >= DODGE_SLIP[0] && d.t <= DODGE_SLIP[1] * (d.ease ?? 1);
/** Relaxed timing lengthens the safe part only, not the open moment after it. */
export const dodgeTime = (d: Dodge): number => DODGE_T + DODGE_SLIP[1] * ((d.ease ?? 1) - 1);

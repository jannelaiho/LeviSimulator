import { deed } from "../sim/deeds";
import { deserialize } from "../sim/state";
import type { SimState } from "../sim/types";
import { fits, mayBurn } from "./limits";
import { maySign, NO_LINE } from "./lines";
import { ARMS_MAX, BOX_MAX, FIRE_LOGS, FIRE_MS, HUT_ID, type HutReply, type HutRow, LEFT_DAY_MAX, TOOK_DAY_MAX, WARDEN_LOGS } from "./proto";
import type { HutCommand, HutState, OwnHut } from "./simTypes";

declare module "../sim/deeds" {
  interface Deeds {
    hutwood: true;
  }
}

const FUN_LIGHT = 4;
const FUN_LOG = 2;
const FUN_SIGN = 3;
const CHOP_ENERGY = 1;
const INDOOR_WARMTH = 3;
const FIRE_S = FIRE_MS / 1000;

const int = (v: unknown, lo: number, hi: number, other: number): number => (typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi ? v : other);
const newOwn = (): OwnHut => ({ day: 0, wood: WARDEN_LOGS, left: 0, took: 0, line: NO_LINE });

export function cleanHut(s: SimState): void {
  if (s.hut === undefined) return;
  const raw = (s.hut && typeof s.hut === "object" ? s.hut : {}) as Partial<HutState>;
  const own = (raw.own && typeof raw.own === "object" ? raw.own : {}) as Partial<OwnHut>;
  const fire = typeof raw.fire === "number" && raw.fire > 0 ? Math.min(raw.fire, FIRE_S) : 0;
  s.hut = {
    v: 1,
    logs: int(raw.logs, 0, ARMS_MAX, 0),
    fire,
    signed: int(raw.signed, 0, 1e6, 0),
    own: {
      day: int(own.day, 0, 1e6, 0),
      wood: int(own.wood, 0, BOX_MAX, WARDEN_LOGS),
      left: int(own.left, 0, LEFT_DAY_MAX, 0),
      took: int(own.took, 0, TOOK_DAY_MAX, 0),
      line: int(own.line, NO_LINE, 999, NO_LINE),
    },
  };
}

export function hutOf(s: SimState): HutState {
  return (s.hut ??= { v: 1, logs: 0, fire: 0, signed: 0, own: newOwn() });
}

export const armful = (s: SimState): number => s.hut?.logs ?? 0;
export const stoveBurns = (s: SimState): boolean => (s.hut?.fire ?? 0) > 0;

/** Warmth a second in a room: the hut is as cold as the fell until somebody lights the stove. */
export const roomWarmth = (s: SimState): number => (s.interior?.id === HUT_ID && !stoveBurns(s) ? 0 : INDOOR_WARMTH);

export function tickHut(s: SimState, dt: number): void {
  if (s.hut && s.hut.fire > 0) s.hut.fire = Math.max(0, s.hut.fire - dt);
}

export function hutSigned(save: string | null): boolean {
  const s = save ? deserialize(save) : null;
  return !!s && int(s.hut?.signed, 0, 1e6, 0) > 0;
}

function ownOn(h: HutState, day: number): OwnHut {
  if (h.own.day !== day) h.own = { ...newOwn(), day, wood: h.own.wood };
  return h.own;
}

export function applyHutCommand(s: SimState, c: HutCommand): void {
  const h = hutOf(s);
  switch (c.a) {
    case "chop":
      if (h.logs >= ARMS_MAX) return;
      h.logs++;
      s.stats.energy = Math.max(0, s.stats.energy - CHOP_ENERGY);
      return;
    case "stack":
      return stacked(s, h, Math.min(h.logs, Math.max(0, Math.floor(c.n))), c.first);
    case "lit":
      s.stats.fun += FUN_LIGHT;
      h.fire = Math.max(0, Math.min(FIRE_S, c.s));
      return;
    case "fire":
      h.fire = Math.max(0, Math.min(FIRE_S, c.s));
      return;
    case "signed":
      if (h.signed !== c.day) s.stats.fun += FUN_SIGN;
      h.signed = c.day;
      return;
    case "ownLight": {
      const own = ownOn(h, c.day);
      if (h.fire > 0 || !mayBurn(own.wood, own.took)) return;
      own.wood -= FIRE_LOGS;
      own.took += FIRE_LOGS;
      h.fire = FIRE_S;
      s.stats.fun += FUN_LIGHT;
      return;
    }
    case "ownStack": {
      const own = ownOn(h, c.day);
      const n = fits(h.logs, own.wood, own.left);
      own.wood += n;
      own.left += n;
      return stacked(s, h, n, own.left === n);
    }
    case "ownSign": {
      const own = ownOn(h, c.day);
      if (!maySign(c.line, own.left > 0)) return;
      if (own.line === NO_LINE) s.stats.fun += FUN_SIGN;
      own.line = c.line;
      return;
    }
  }
}

function stacked(s: SimState, h: HutState, n: number, first: boolean): void {
  if (n <= 0) return;
  h.logs -= n;
  s.stats.fun += FUN_LOG * n;
  if (first) deed(s, "hutwood");
}

export function ownReply(s: SimState, day: number, nick: string): HutReply {
  const own = s.hut?.own ?? newOwn();
  const today = own.day === day;
  const me = { left: today ? own.left : 0, took: today ? own.took : 0, line: today ? own.line : NO_LINE };
  const rows: HutRow[] = [[day - 1, "The warden", 0, WARDEN_LOGS, 0, 0, ""]];
  if (me.line !== NO_LINE) rows.unshift([day, nick, me.line, me.left, me.took, 1, ""]);
  const fire = (s.hut?.fire ?? 0) * 1000;
  return { day, wood: own.wood, from: "the warden", fire, lit: fire > 0 ? nick : "", me, rows, since: null };
}

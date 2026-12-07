/**
 * (npcsit2) Who sits where, and when: the shared seat schedule.
 *
 * A pure function of (seat key, slot, time window, the shared world clock's hour and the weather at that time): no
 * per-client randomness, no state. Every client online computes the same visits, so the same person (appearance
 * seed, role) sits on the same slot at the same time doing the same thing. src/npc/sitters.ts only presents them:
 * it brings a walker in from out of sight so it sits down at `start`, and lets it get up at `end`.
 *
 * Time = world minutes on the shared clock (src/weather/runtime.ts worldNow: online the server's world time,
 * offline the trip clock). The game runs one world minute per real second, so durations below read as seconds.
 *
 * Each seat's time is cut into windows of WIN; in window k every slot gets at most one visit that starts and ends
 * inside the window, so a slot is never double-booked (a pair takes two neighbouring slots of the same window and
 * those slots get no single visit). Keenness by seat kind, hour, weather and persona is the same as before.
 */
import { hash01 } from "./rng";

export type SeatKind = "bench" | "bus" | "picnic" | "swing" | "hide" | "log" | "chair" | "tub";
export type SitAct = "rest" | "phone" | "snack" | "drink" | "watch" | "talk" | "slump" | "wait" | "swing";
export type SitRole = "tourist" | "local" | "skier" | "partier" | "drunk" | "kid";
export type SitOutfit = "street" | "ski" | "local" | "kid";

/** window length (world minutes = real seconds: two game hours) */
export const WIN = 120;
/** a visit starts at least this long into its window and ends this long before the next */
const EDGE = 4;

export interface WxSample {
  snow: number;
  /** m/s */
  wind: number;
  /** weather event (src/weather): "blizzard" | "cold" | "bluebird" | "powder" | null, and how strong (0..1) */
  kind: string | null;
  k: number;
  tempC?: number;
}

export interface Visit {
  seat: string;
  kind: SeatKind;
  slot: number;
  /** the partner's slot (a pair), -1 = alone */
  mate: number;
  /** window index */
  k: number;
  start: number;
  end: number;
  act: SitAct;
  /** appearance / persona seed (makeLook(new Rng(seed), outfit)) */
  seed: number;
  role: SitRole;
  outfit: SitOutfit;
  drunk: number;
  /** 0..1: lower = shown first (Low tier shows only the lowest ones: a subset of what High shows) */
  prio: number;
}

export function kindOf(key: string): SeatKind {
  if (key.startsWith("w:chair:")) return "chair";
  if (key.startsWith("bus:")) return "bus";
  if (key.startsWith("y:picnicTables")) return "picnic";
  if (key.startsWith("y:swings")) return "swing";
  if (key.startsWith("y:hideBenches")) return "hide";
  if (key.startsWith("y:hotTubs")) return "tub";
  if (key.startsWith("xc:") || key.startsWith("tours:")) return "log";
  return "bench";
}

/** FNV-1a of the seat key (stable across clients: seat keys are made from the placement) */
export function keyHash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

const hourOf = (t: number) => (((t % 1440) + 1440) % 1440) / 60;

interface Persona {
  role: SitRole;
  outfit: SitOutfit;
  drunk: number;
}

function persona(kind: SeatKind, hour: number, r: (salt: number) => number): Persona {
  if (kind === "swing") return { role: "kid", outfit: "kid", drunk: 0 };
  const night = hour >= 22 || hour < 3.5;
  if (night && r(11) < 0.35) return { role: "drunk", outfit: r(12) < 0.5 ? "street" : "ski", drunk: 0.5 + 0.5 * r(13) };
  if (kind === "chair" && hour >= 15 && hour < 23.5 && r(14) < 0.5)
    return { role: "partier", outfit: r(15) < 0.5 ? "ski" : "street", drunk: r(16) < 0.3 ? 0.3 + 0.3 * r(17) : 0 };
  if (hour >= 9 && hour < 17 && r(18) < 0.25) return { role: "skier", outfit: "ski", drunk: 0 };
  if (r(19) < 0.3) return { role: "local", outfit: "local", drunk: 0 };
  return { role: "tourist", outfit: r(20) < 0.3 ? "ski" : "street", drunk: 0 };
}

/** How keen anyone is on this kind of seat at this hour (0 = not at all). */
export function appetite(kind: SeatKind, h: number, p: Persona): number {
  const drunk = p.drunk > 0.3;
  if (kind === "swing") return h >= 9 && h < 18 ? 1.4 : 0; // kids: daytime only
  if (kind === "tub") return 1.5;
  const deep = h >= 1.5 && h < 6.5;
  if (deep) return drunk && (kind === "bench" || kind === "bus") ? 0.9 : 0.03;
  let a: number;
  switch (kind) {
    case "chair":
      a = h >= 17 && h < 23.5 ? 1.8 : h >= 15 ? 0.9 : h >= 11 ? 0.35 : h < 1.5 ? 1 : 0.05;
      if (p.role === "partier" || p.role === "drunk") a *= 1.5;
      break;
    case "picnic":
      // yard tables: many of them, a few in use at lunch
      a = h >= 11 && h < 14 ? 0.6 : (h >= 9.5 && h < 11) || (h >= 14 && h < 16.5) ? 0.18 : 0.03;
      break;
    case "bus":
      a = h >= 6.5 && h < 23.5 ? 1.1 : 0.1;
      break;
    case "hide":
      a = 0.06; // against a cottage wall in somebody's yard: rarely
      break;
    case "log":
      a = h >= 10 && h < 20 ? 0.7 : h >= 20 || h < 1.5 ? 0.9 : 0.1;
      break;
    default:
      a = h >= 10 && h < 15 ? 0.85 : h >= 15 && h < 19 ? 0.7 : h >= 7 && h < 10 ? 0.35 : h >= 19 && h < 22.5 ? 0.4 : 0.15;
  }
  if (p.role === "local") a *= 0.8;
  if (drunk && (h >= 22 || h < 1.5)) a *= 1.6;
  return a;
}

export function stormy(w: WxSample): boolean {
  if (w.kind === "blizzard" && w.k > 0.4) return true;
  return (w.snow > 0.7 && w.wind > 5) || w.snow > 0.85;
}
/** 1 = fine; few sit in a storm / cold snap / heavy snow; more on a bluebird day or a mild one; the drunk doesn't care */
export function weatherFactor(w: WxSample, drunk: number, kind?: SeatKind): number {
  if (kind === "tub") return 1;
  const storm = stormy(w);
  if (drunk > 0.6) return storm ? 0.5 : 1;
  if (storm) return 0.1;
  let f = w.snow > 0.45 ? 0.5 : 1;
  const k = Math.max(0, Math.min(1, w.k));
  if (w.kind === "cold") f *= 1 - 0.85 * k;
  else if (w.kind === "bluebird") f *= 1 + 0.6 * k;
  if (typeof w.tempC === "number" && w.tempC < -25) f *= 0.3;
  else if (typeof w.tempC === "number" && w.tempC > -5) f *= 1.3;
  return f;
}

function actFor(kind: SeatKind, h: number, p: Persona, pair: boolean, r: number): SitAct {
  if (kind === "swing") return "swing";
  if (kind === "tub") return pair ? "talk" : r < 0.75 ? "rest" : "drink";
  if (p.drunk > 0.5 && (h >= 22 || h < 6.5) && r < 0.6) return "slump";
  if (pair) return "talk";
  if (kind === "bus") return "wait";
  if (kind === "chair") return r < 0.6 ? "drink" : r < 0.85 ? "phone" : "rest";
  const lunch = h >= 11 && h < 14,
    fika = h >= 14.5 && h < 17.5;
  if (kind === "picnic") return lunch ? (r < 0.75 ? "snack" : "phone") : r < 0.5 ? "rest" : "phone";
  if (r < 0.3) return "rest";
  if (r < 0.5) return "phone";
  if (r < 0.72) return "watch";
  return lunch || fika ? "snack" : "rest";
}
function durFor(act: SitAct, kind: SeatKind, r: number, storm: boolean): number {
  const range: Record<SitAct, [number, number]> = {
    rest: [15, 55],
    phone: [25, 80],
    snack: [50, 140],
    drink: [80, 220],
    watch: [35, 110],
    talk: [50, 160],
    slump: [90, 260],
    wait: [60, 200],
    swing: [20, 60],
  };
  const [a, b] = range[act];
  let d = a + (b - a) * r;
  if (kind === "log") d *= 1.3;
  if (storm && act !== "slump" && kind !== "tub") d = Math.min(d * 0.25, 20);
  return Math.min(d, WIN - 2 * EDGE - 2);
}

/**
 * The visits on `seat` (with `slots` slots) in window k. wxAt(t) = the weather at world minute t (the same for
 * everyone online). Deterministic: same arguments, same result, in any order, at any time.
 */
export function visitsFor(seat: string, slots: number, k: number, wxAt: (t: number) => WxSample, out: Visit[] = []): Visit[] {
  out.length = 0;
  const kind = kindOf(seat);
  const sh = keyHash(seat);
  const t0 = k * WIN;
  const used = new Array<boolean>(slots).fill(false);
  const make = (slot: number, mate: number, salt: number): Visit | null => {
    const r = (s: number) => hash01(sh, k * 16 + salt, s * 7919 + slot);
    // when: the start (its hour / weather decide), then how long (cut at the window's end)
    const s0 = t0 + EDGE + r(1) * (WIN - 2 * EDGE - 20);
    const h0 = hourOf(s0);
    const w = wxAt(s0);
    const p = persona(kind, h0, r);
    if (mate >= 0 && p.role === "kid") return null;
    // a street bench at a keen hour: somebody on a slot ~1/6 of the time (at most one visit of up to ~110 s per
    // slot per 120 s window); a terrace chair in the evening about twice that
    const pAt = Math.min(0.75, (mate >= 0 ? 0.22 : 0.32) * appetite(kind, h0, p) * weatherFactor(w, p.drunk, kind));
    if (r(2) >= pAt) return null;
    const act = actFor(kind, h0, p, mate >= 0, r(3));
    const dur = Math.min(durFor(act, kind, r(4), stormy(w)), t0 + WIN - EDGE - s0);
    const start = s0;
    return {
      seat,
      kind,
      slot,
      mate,
      k,
      start,
      end: start + dur,
      act,
      seed: Math.floor(r(6) * 2 ** 31),
      role: p.role,
      outfit: p.outfit,
      drunk: p.drunk,
      prio: r(7),
    };
  };
  // a pair first (two neighbouring slots), then singles on the slots left
  if (slots >= 2 && kind !== "swing" && kind !== "chair") {
    const j = Math.floor(hash01(sh, k * 16 + 1, 101) * (slots - 1));
    const a = make(j, j + 1, 3);
    if (a) {
      // the partner: same times and activity, its own looks
      const b: Visit = { ...a, slot: j + 1, mate: j, seed: Math.floor(hash01(sh, k * 16 + 2, 103 + j) * 2 ** 31), prio: a.prio };
      if (a.role === "drunk") b.role = "drunk";
      out.push(a, b);
      used[j] = used[j + 1] = true;
    }
  }
  for (let i = 0; i < slots; i++) {
    if (used[i]) continue;
    const v = make(i, -1, 5);
    if (v) out.push(v);
  }
  return out;
}

/** Stable id of a visit for the relay: "<seat>|<slot>|<k mod 1e6>" */
export const visitId = (seat: string, slot: number, k: number): string => `${seat}|${slot}|${((k % 1e6) + 1e6) % 1e6}`;

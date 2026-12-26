import { bends, VESSEL, type ActKind, type Vessel } from "./proto";

export const GIVE_S = 1.0;
export const TAKE_S = 1.05;
export const RELEASE_AT = 0.55;
export const GRIP_AT = 0.48;
export const BEND_S = 0.95;
/** The hand is at the ground: what lies there comes along from now on, or stays. */
export const BEND_GRIP_S = 0.4;
/** Reaching upright for what stands or leans. */
export const REACH_S = 0.7;
export const REACH_GRIP_S = 0.28;
const SWING_UP_S = 0.26;
export const BEND_SPEED_MAX = 1.2;
export const BEND_BELOW_M = 0.45;
export const STOW_AT = 0.9;
export const OFFER_MAX_S = 10;
export const QUEUE_MAX = 3;
export const WALK_MAX = 3.4;
export const SKI_MAX = 1.5;

const DRINK_S: Partial<Record<Vessel, number>> = {
  [VESSEL.shot]: 0.7,
  [VESSEL.mug]: 1.0,
  [VESSEL.thermos]: 1.2,
  [VESSEL.can]: 1.25,
  [VESSEL.glass]: 1.3,
  [VESSEL.bottle]: 1.4,
  [VESSEL.sparkling]: 1.7,
};
const EAT_S: Partial<Record<Vessel, number>> = {
  [VESSEL.bun]: 1.8,
  [VESSEL.sausage]: 1.7,
  [VESSEL.meal]: 2.4,
};
const BITES: Partial<Record<Vessel, number>> = { [VESSEL.bun]: 2, [VESSEL.sausage]: 2, [VESSEL.meal]: 3 };

/** A thing that stands or leans travels as a take or give of nothing, which every version of the game accepts. */
export const stands = (kind: ActKind | "offer", v: Vessel): boolean => v === VESSEL.none && (kind === "take" || kind === "give");

export function actDur(kind: ActKind | "offer", v: Vessel): number {
  if (stands(kind, v)) return REACH_S;
  if (kind === "give") return GIVE_S;
  if (kind === "take") return TAKE_S;
  if (bends(kind)) return BEND_S;
  if (kind === "light") return 1.15;
  if (kind === "offer") return OFFER_MAX_S;
  if (kind === "eat") return EAT_S[v] ?? 2.0;
  return DRINK_S[v] ?? 1.3;
}
export const bitesOf = (v: Vessel): number => BITES[v] ?? 2;

export interface DrinkTilt {
  tilt: number;
  head: number;
}

export function drinkTilt(v: Vessel, out: DrinkTilt): DrinkTilt {
  let tilt = 1.0,
    head = 0.3;
  switch (v) {
    case VESSEL.shot:
      tilt = 1.7;
      head = 0.55;
      break;
    case VESSEL.mug:
      tilt = 0.55;
      head = 0.12;
      break;
    case VESSEL.thermos:
      tilt = 0.75;
      head = 0.2;
      break;
    case VESSEL.bottle:
      tilt = 1.35;
      head = 0.4;
      break;
    case VESSEL.sparkling:
      tilt = 1.5;
      head = 0.5;
      break;
    case VESSEL.can:
      tilt = 1.15;
      head = 0.35;
      break;
  }
  out.tilt = tilt;
  out.head = head;
  return out;
}

export function roomBusy(anim: string): boolean {
  return anim !== "" && anim !== "loyly";
}

export function roomSide(anim: string, side: number): number {
  return anim === "loyly" ? -1 : side;
}

const SHOTS = new Set(["jager", "kossu", "salmari", "fisu", "jaloviina", "metri", "pontikka", "porsasshot", "tuolihissi", "jaalasi", "lakka", "sake", "shot"]);
const MUGS = new Set(["coffee", "glogi", "teraglogi", "minttu", "kaakao", "avec"]);
const CANS = new Set(["patteri", "lonkero", "matepakkanen", "vodkapatteri"]);
const BOTTLES = new Set(["beer", "cider", "gambina", "ipa", "stout"]);
const SPARKLING = new Set(["kuohari", "magnum"]);
const BUNS = new Set([
  "korvapuusti",
  "munkki",
  "pulla",
  "karjalanpiirakka",
  "leipajuusto",
  "baobun",
  "pannukakku",
  "mustikkapiirakka",
  "joulutorttu",
  "atomi",
  "burger",
]);
const SAUSAGES = new Set(["makkara", "sausage", "makkaraperunat", "kebab"]);
const MEALS = new Set(["stew", "lohikeitto", "hernekeitto", "nieria", "poropizza", "kingcrab", "muikku", "loimulohi", "ramen", "sushi", "gyoza", "mammi"]);
const CARDS = new Set(["liftpass", "rental", "boardrental", "xcclassic", "xcskate", "card"]);

export function vesselOf(item: string): Vessel {
  if (SHOTS.has(item)) return VESSEL.shot;
  if (MUGS.has(item)) return VESSEL.mug;
  if (CANS.has(item)) return VESSEL.can;
  if (BOTTLES.has(item)) return VESSEL.bottle;
  if (SPARKLING.has(item)) return VESSEL.sparkling;
  if (item === "flask" || item === "thermos") return VESSEL.thermos;
  if (BUNS.has(item)) return VESSEL.bun;
  if (SAUSAGES.has(item)) return VESSEL.sausage;
  if (MEALS.has(item)) return VESSEL.meal;
  if (item === "cig") return VESSEL.cig;
  if (item === "pack" || item === "smokes") return VESSEL.pack;
  if (item === "eur" || item === "cash") return VESSEL.cash;
  if (item === "gift") return VESSEL.gift;
  if (item === "coal") return VESSEL.coal;
  if (item === "rocket") return VESSEL.rocket;
  if (CARDS.has(item)) return VESSEL.card;
  if (item === "carrot") return VESSEL.sausage;
  return VESSEL.glass;
}

export function consumeKind(item: string): "eat" | "drink" | null {
  const v = vesselOf(item);
  if (item === "carrot" || v >= VESSEL.cig) return null;
  return v >= VESSEL.bun ? "eat" : "drink";
}

export function heldAt(kind: ActKind | "offer", at: number, dur: number, pocket: boolean): boolean {
  if (kind === "give") return at < RELEASE_AT * dur;
  if (kind === "take") return at >= GRIP_AT * dur && (!pocket || at < STOW_AT * dur);
  if (kind === "pickup") return at >= BEND_GRIP_S;
  if (kind === "putdown") return at < BEND_GRIP_S;
  if (kind === "light") return at < 0.78 * dur;
  return true;
}

/** Bends down or reaches for something, and has to be there before it moves. */
export const fetches = (a: Act): boolean => bends(a.kind) || stands(a.kind, a.vessel);
export const gripAt = (a: Act): number => (bends(a.kind) ? BEND_GRIP_S : REACH_GRIP_S);
/** Brings a weapon to or from the right hand. */
export const armsHand = (a: Act): boolean => fetches(a) && a.vessel === VESSEL.none && !a.pocket;
export const reachingForWeapon = (a: Act | null): boolean => !!a && (a.kind === "pickup" || a.kind === "take") && armsHand(a) && a.t < gripAt(a);

export const laysDown = (a: Act | null): boolean => !!a && (a.kind === "putdown" || a.kind === "give") && armsHand(a);
/** The weapon has left the hand for the ground. */
export const laidDown = (a: Act | null): boolean => laysDown(a) && a!.t >= gripAt(a!);

/** 0 as it stood on the ground, 1 as the hand carries it. */
export function carriedAt(a: Act | null): number {
  if (!a || !stands(a.kind, a.vessel)) return 1;
  const k = a.kind === "take" ? (a.t - REACH_GRIP_S) / SWING_UP_S : 1 - a.t / REACH_GRIP_S;
  const x = Math.min(1, Math.max(0, k));
  return x * x * (3 - 2 * x);
}

export const actPace = (a: Act | null, speed: number): number => (a && fetches(a) && speed > BEND_SPEED_MAX ? 3 : 1);

export interface GateIn {
  mode: string;
  speed: number;
  grounded: boolean;
  fighting: boolean;
  down: boolean;
  busy: boolean;
}

export function canPlay(g: GateIn): boolean {
  if (g.down || g.fighting || g.busy) return false;
  switch (g.mode) {
    case "walk":
      return g.grounded && g.speed <= WALK_MAX;
    case "ski":
      return g.grounded && g.speed <= SKI_MAX;
    case "lift":
    case "inside":
      return true;
    default:
      return false;
  }
}

export interface Act {
  kind: ActKind | "offer";
  vessel: Vessel;
  dur: number;
  t: number;
  pocket: boolean;
  face: number;
  key: string;
  out: boolean;
  side: number;
  style: Vessel;
}

export function newAct(kind: Act["kind"], vessel: Vessel, face = NaN, pocket = false, key = "", style: Vessel = vessel): Act {
  return { kind, vessel, dur: actDur(kind, style), t: 0, pocket, face, key, out: false, side: 1, style };
}

export class ActQueue {
  cur: Act | null = null;
  readonly wait: Act[] = [];

  push(a: Act): Act | null {
    const handOver = a.kind === "give" || a.kind === "take" || a.kind === "offer" || a.kind === "light" || bends(a.kind);
    if (!this.cur || handOver) {
      if (handOver) this.wait.length = 0;
      this.cur = a;
      return a;
    }
    if (this.wait.length >= QUEUE_MAX) this.wait.shift();
    this.wait.push(a);
    return null;
  }

  step(dt: number, ok: boolean): Act | null {
    if (!ok) {
      this.clear();
      return null;
    }
    const c = this.cur;
    if (!c) return null;
    c.t += dt;
    if (c.t < c.dur) return null;
    this.cur = this.wait.shift() ?? null;
    return this.cur;
  }

  end(key: string): void {
    if (this.cur && this.cur.key === key) this.cur = this.wait.shift() ?? null;
  }

  clear(): void {
    this.cur = null;
    this.wait.length = 0;
  }
}

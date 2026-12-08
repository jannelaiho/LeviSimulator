/**
 * Timing of hand actions (handing over, taking, eating, drinking): what is in the hand, how long each takes, when
 * the item changes hands, and the small queue that chains several in a row. Pure: no three.js, no DOM, no clock of
 * its own, so tests/hands-unit.mjs can run it. The poses are in ./pose.ts; nothing here changes the game state.
 */
import { VESSEL, type ActKind, type Vessel } from "./proto";

/** Seconds per action. Hand-overs ~1 s, eating ~2 s, drinking by vessel (a shot is quick, a mug is a sip). */
export const GIVE_S = 1.0;
export const TAKE_S = 1.05;
/** a hand-over: the giver lets go at this share of GIVE_S, the taker's fingers close at this share of TAKE_S */
export const RELEASE_AT = 0.55;
export const GRIP_AT = 0.48;
/** a take into a pocket: the item is gone (in the pocket) at this share */
export const STOW_AT = 0.9;
/** longest a player holds something out waiting for the other player to take it (src/social/give.ts offer + slack) */
export const OFFER_MAX_S = 10;
/** at most this many actions wait behind the one playing */
export const QUEUE_MAX = 3;
/** on foot faster than this (m/s, a brisk walk is ~3) the action stops: running, sprinting */
export const WALK_MAX = 3.4;
/** on skis only when nearly standing (m/s) */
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
/** bites per kind of food */
const BITES: Partial<Record<Vessel, number>> = { [VESSEL.bun]: 2, [VESSEL.sausage]: 2, [VESSEL.meal]: 3 };

/** Seconds an action takes (an offer has no end of its own: OFFER_MAX_S). */
export function actDur(kind: ActKind | "offer", v: Vessel): number {
  if (kind === "give") return GIVE_S;
  if (kind === "take") return TAKE_S;
  if (kind === "light") return 1.15;
  if (kind === "offer") return OFFER_MAX_S;
  if (kind === "eat") return EAT_S[v] ?? 2.0;
  return DRINK_S[v] ?? 1.3;
}
export const bitesOf = (v: Vessel): number => BITES[v] ?? 2;

/** How far the drink tilts back at the top of the sip (rad) and how far the head goes back with it. */
export interface DrinkTilt {
  tilt: number;
  head: number;
}

/** Fills `out` for vessel `v` and returns it (posed every frame: no allocation). */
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

/**
 * Does an indoor whole-body animation (src/interiors/index.ts playerAnim, "" = none) own the arms? Löyly is thrown
 * with the right arm (src/interiors/life.ts), so the left one can still drink or eat: see roomSide().
 */
export function roomBusy(anim: string): boolean {
  return anim !== "" && anim !== "loyly";
}

/** The hand an action uses during room animation `anim`: the left one while the right throws löyly, else `side`. */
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
const MEALS = new Set(["stew", "lohikeitto", "nieria", "poropizza", "kingcrab", "muikku", "loimulohi", "ramen", "sushi", "gyoza"]);
const CARDS = new Set(["liftpass", "rental", "xcclassic", "xcskate", "card"]);

/**
 * What an item looks like in the hand: an item id (src/sim/items.ts), a found pocket thing (src/loot/defs.ts) or a
 * hand-over kind (src/social/give.ts: cig, pack, eur). Anything unknown is a glass if it is a drink, else a card.
 */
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

/** Drinks are drunk, food is eaten; anything else (a pass, skis, a carrot) is only taken. */
export function consumeKind(item: string): "eat" | "drink" | null {
  const v = vesselOf(item);
  if (item === "carrot" || v >= VESSEL.cig) return null;
  return v >= VESSEL.bun ? "eat" : "drink";
}

/** Is the item in the hand at `at` seconds into the action (for the hand-over: before the release / after the grip)? */
export function heldAt(kind: ActKind | "offer", at: number, dur: number, pocket: boolean): boolean {
  if (kind === "give") return at < RELEASE_AT * dur;
  if (kind === "take") return at >= GRIP_AT * dur && (!pocket || at < STOW_AT * dur);
  if (kind === "light") return at < 0.78 * dur;
  return true;
}

/** What the actor is doing right now, for the gate. */
export interface GateIn {
  /** sim mode: walk, ski, lift, inside, crashed, drive, ride */
  mode: string;
  /** ground speed, m/s */
  speed: number;
  grounded: boolean;
  /** a swing / move is being thrown, or a hit is being taken */
  fighting: boolean;
  /** knocked down, crashed, getting up */
  down: boolean;
  /** climbing, on a reindeer, on a sled, dancing / sleeping in a venue: anything that owns the arms */
  busy: boolean;
}

/**
 * Can a hand action play right now? Standing, walking, seated, on a lift, indoors: yes. Running, skiing at speed,
 * driving or riding, in the air, climbing, knocked down or fighting: no (the action is dropped, never the item).
 */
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
  /** seconds since it started */
  t: number;
  /** take: into a pocket at the end (else it stays in the hand) */
  pocket: boolean;
  /** world yaw to turn to, NaN = keep facing ahead */
  face: number;
  /** a key that ties it to whatever started it (a give relay offer id, an NPC), "" = none */
  key: string;
  /** give: the hand is already held out (it follows an offer), so it does not reach again */
  out: boolean;
  /** which hand: 1 = right, -1 = left (the right one is holding a drink or a weapon) */
  side: number;
  /** what it is drunk / eaten like (timing, tilt): usually the vessel, but a carried drink is drawn as the usual cup */
  style: Vessel;
}

export function newAct(kind: Act["kind"], vessel: Vessel, face = NaN, pocket = false, key = "", style: Vessel = vessel): Act {
  return { kind, vessel, dur: actDur(kind, style), t: 0, pocket, face, key, out: false, side: 1, style };
}

/**
 * The action playing plus the few waiting behind it. Eating or drinking several in a row plays them back to back;
 * a hand-over (give / take / offer) never waits: it replaces whatever was playing, so both halves stay in step with
 * the other side. step() returns the action that just started (for the caller to announce), else null.
 */
export class ActQueue {
  cur: Act | null = null;
  readonly wait: Act[] = [];

  push(a: Act): Act | null {
    const handOver = a.kind === "give" || a.kind === "take" || a.kind === "offer" || a.kind === "light";
    if (!this.cur || handOver) {
      if (handOver) this.wait.length = 0;
      this.cur = a;
      return a;
    }
    if (this.wait.length >= QUEUE_MAX) this.wait.shift();
    this.wait.push(a);
    return null;
  }

  /** Advance by dt. ok = canPlay() now: when false everything is dropped. */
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

  /** End the action tied to `key` (an offer taken back, a hand-over that fell through). */
  end(key: string): void {
    if (this.cur && this.cur.key === key) this.cur = this.wait.shift() ?? null;
  }

  clear(): void {
    this.cur = null;
    this.wait.length = 0;
  }
}

/**
 * Sim side of dropping things for anyone to pick up: what may be dropped and what may be picked up (pure rules a
 * unit test calls), and the "drops" command that moves a thing out of the inventory into an outbox or back in.
 * Plain serialisable data on SimState.drops; the outbox is drained by src/drops/glue.ts in the same frame and a
 * stale one in a loaded save is thrown away there, so a drop can never come back as a copy. No three.js.
 *
 * What may lie about: improvised and found weapons (with their wear), guns (with their rounds), a take-away drink,
 * the pack of cigarettes, pocket things, and stolen skis, which stay stolen for whoever picks them up. Never:
 * money (hand it over in person), your own or rental skis, the lift pass, quest things, the checked coat.
 */
import { GUN_IDS, GUNS, WEAPONS, isGun, weaponAt, weaponIndex, type GunId } from "../combat/weapons";
import { POCKET, POCKET_IDS, POCKET_MAX, WALLET_OWNERS } from "../loot/defs";
import { lootOf } from "../loot/sim";
import { carryOf, drinkName } from "../sim/carry";
import { crimeOf } from "../sim/crime";
import { loadedRounds } from "../sim/guns";
import { ITEMS } from "../sim/items";
import { carriedOf, setCarried } from "../sim/stolenSkis";
import type { ItemId, SimState } from "../sim/types";
import { STOLEN_MODELS, driveOf, stolenModel } from "../sim/vehicle";
import {
  CIGS_MAX,
  CODE_CIGS,
  CODE_DRINK,
  CODE_GUN,
  CODE_POCKET,
  CODE_SKIS,
  CODE_WEAPON,
  DROP_CIGS,
  DROP_DRINKS,
  DROP_SIPS,
  GUN_MAG,
  GUN_ROUNDS,
  NO_WEAPON,
  POCKET_USES,
  WALLET_INDEX,
  WEAPON_DUR,
  dataOk,
  dropCodeOk,
} from "./proto";

/** A thing as it lies on the ground and travels on the wire: its code and two numbers (see proto.ts dataOk). */
export interface DropThing {
  code: number;
  a: number;
  b: number;
}

/** A thing that just left the inventory, where it was put (world x / z, facing). local: only this player sees it. */
export interface DropOut extends DropThing {
  x: number;
  z: number;
  yaw: number;
  local?: boolean;
}

export interface DropsState {
  /** left the inventory this tick, not yet on the ground (the glue drains it every frame; never meaningful in a save) */
  out: DropOut[];
  /** the last line for the prompt line, and a counter the glue watches */
  say: string;
  saySeq: number;
}

/**
 * Which inventory entry a wheel slot is about: "drink", "cigs", "weapon", "gun:<id>", "pocket:<i>", "skis" (the worn
 * stolen pair), "carried" (the stolen pair beside your own), "skis:own" (your own or rental pair: never).
 */
export type DropWhat = string;

export type DropCommand =
  /** put that inventory entry on the ground in front of you */
  | { a: "out"; what: DropWhat }
  /** a thing picked up (the room said it is ours); back = a drop of ours that was refused: if it no longer fits, it stays here */
  | { a: "in"; thing: DropThing; back?: boolean };

/** how far in front of the player a thing lands (m) */
const DROP_AHEAD = 0.9;
/** moving faster than this on skis, a drop is refused (m/s) */
const STOP_SPEED = 1.5;

export function dropsOf(s: SimState): DropsState {
  return (s.drops ??= { out: [], say: "", saySeq: 0 });
}

function say(s: SimState, text: string): void {
  const d = dropsOf(s);
  d.say = text;
  d.saySeq++;
}

const clampInt = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, Math.round(v) || 0));

/** What sort of thing it is, for anything that marks or sorts things on the ground. */
export type DropKind = "weapon" | "gun" | "drink" | "cigs" | "pocket" | "skis";
const KINDS: readonly DropKind[] = ["weapon", "gun", "drink", "cigs", "pocket", "skis"];
export const dropKind = (code: number): DropKind => KINDS[Math.max(0, Math.min(5, Math.floor(code / 100) - 1))];

// ---------------------------------------------------------------- names

/** "a ski pole", "the rifle", "your beer"-free wording for prompts: what the thing is, with an article. */
export function thingName(t: DropThing): string {
  const cat = Math.floor(t.code / 100) * 100,
    i = t.code - cat;
  switch (cat) {
    case CODE_WEAPON:
    case CODE_GUN: {
      const id = cat === CODE_GUN ? GUN_IDS[i] : weaponAt(i);
      return id ? WEAPONS[id].a : "something";
    }
    case CODE_DRINK: {
      const id = DROP_DRINKS[i] as ItemId;
      return ITEMS[id] ? `a ${drinkName(id)}` : "a drink";
    }
    case CODE_CIGS:
      return t.a === 1 ? "a cigarette" : `a pack of cigarettes (${t.a})`;
    case CODE_POCKET: {
      const id = POCKET_IDS[i];
      return id ? POCKET[id].a : "something";
    }
    case CODE_SKIS:
      return `the ${(STOLEN_MODELS[t.b] ?? STOLEN_MODELS[0]).label}`;
  }
  return "something";
}

// ---------------------------------------------------------------- what may be dropped

/** Outdoors on your own two feet or stopped on skis: null, else why not. */
function placeWhy(s: SimState): string | null {
  const p = s.player;
  if (s.interior || p.mode === "inside") return "Not in here. Outside, on the snow.";
  if (p.mode === "crashed" || (s.brawl?.downT ?? 0) > 0) return "Get up first.";
  if (p.mode === "lift") return "Not from the lift. Somebody below would get it on the head.";
  if (p.mode === "drive") return "Not from the car.";
  if (p.mode !== "walk" && p.mode !== "ski") return "Not now.";
  if (p.mode === "ski" && p.speed > STOP_SPEED) return "Stop first.";
  return null;
}

/**
 * What dropping that inventory entry would put on the ground: the thing, why not, or null when the entry is
 * nothing that could ever be dropped (the phone, a butt-slide). Pure: the wheel asks it to show the route.
 */
export function dropSource(s: SimState, what: DropWhat): { thing: DropThing } | { why: string } | null {
  const c = s.carry;
  const cr = s.crime;
  const at = (thing: DropThing): { thing: DropThing } | { why: string } => {
    const why = placeWhy(s);
    return why ? { why } : { thing };
  };
  if (what === "drink") {
    const h = c?.hand;
    if (!h || h.sips <= 0) return null;
    const i = DROP_DRINKS.indexOf(h.item);
    if (i < 0) return null;
    const total = clampInt(h.total, 1, DROP_SIPS[i]);
    return at({ code: CODE_DRINK + i, a: clampInt(h.sips, 1, total), b: total });
  }
  if (what === "cigs") {
    const n = c?.cigs ?? 0;
    return n > 0 ? at({ code: CODE_CIGS, a: Math.min(n, DROP_CIGS), b: 0 }) : null;
  }
  if (what === "weapon") {
    const wp = cr?.weapon;
    if (!wp || isGun(wp.id)) return null;
    const i = weaponIndex(wp.id);
    if (NO_WEAPON.includes(i)) return { why: wp.id === "snowball" ? "It would just be snow again." : "Not that one." };
    return at({ code: CODE_WEAPON + i, a: clampInt(wp.dur, 1, WEAPON_DUR[i]), b: 0 });
  }
  if (what.startsWith("gun:")) {
    const id = what.slice(4) as GunId;
    const rounds = cr?.guns?.[id];
    if (!isGun(id) || rounds === undefined) return null;
    const g = GUN_IDS.indexOf(id);
    const n = clampInt(rounds, 0, GUN_ROUNDS[g]);
    return at({ code: CODE_GUN + g, a: n, b: clampInt(loadedRounds(s, id), 0, Math.min(GUN_MAG[g], n)) });
  }
  if (what.startsWith("pocket:")) {
    const it = s.loot?.pocket[Number(what.slice(7))];
    if (!it) return null;
    const i = POCKET_IDS.indexOf(it.id);
    return at({
      code: CODE_POCKET + i,
      a: clampInt(it.n, 0, POCKET_USES[i]),
      b: i === WALLET_INDEX ? clampInt(it.owner ?? 0, 0, WALLET_OWNERS.length - 1) : 0,
    });
  }
  if (what === "skis") {
    const m = s.drive?.skis;
    if (!m || !s.stats.hasSkis) return null;
    const ch = s.drive?.chaser;
    if (ch && ch.itemId === m.itemId) return { why: "The owner is right on your heels. Dropping them won't make you innocent." };
    return at({ code: CODE_SKIS, a: clampInt(m.itemId, 0, 1_000_000), b: stolenModel(m.label, m.kind) });
  }
  if (what === "carried") {
    const m = carriedOf(s);
    return m ? at({ code: CODE_SKIS, a: clampInt(m.itemId, 0, 1_000_000), b: stolenModel(m.label, m.kind) }) : null;
  }
  if (what === "skis:own") return s.stats.hasSkis ? { why: "Your own skis stay with you. They're on the rental contract." } : null;
  if (what === "money") return { why: "Cash stays in your wallet. Hand it over in person instead." };
  return null;
}

/** rounds a dropped gun cannot take along (past GUN_ROUNDS): they are gone */
function spiltRounds(s: SimState, what: DropWhat, t: DropThing): number {
  if (!what.startsWith("gun:")) return 0;
  return Math.max(0, (s.crime?.guns?.[what.slice(4) as GunId] ?? 0) - t.a);
}

/** Take the entry out of the inventory (after dropSource said yes). */
function takeOut(s: SimState, what: DropWhat, t: DropThing): void {
  if (what === "drink") carryOf(s).hand = null;
  else if (what === "cigs") {
    const c = carryOf(s);
    c.cigs = Math.max(0, c.cigs - t.a);
  } else if (what === "weapon") crimeOf(s).weapon = null;
  else if (what.startsWith("gun:")) {
    const id = what.slice(4) as GunId;
    const c = crimeOf(s);
    if (c.weapon?.id === id) c.weapon = null;
    if (c.guns) delete c.guns[id];
    if (c.loaded) delete c.loaded[id];
  } else if (what.startsWith("pocket:")) {
    const L = lootOf(s);
    const i = Number(what.slice(7));
    if (L.pocket[i]?.id === "headlamp") L.lamp = false;
    L.pocket.splice(i, 1);
  } else if (what === "skis") {
    const d = driveOf(s);
    // the rack slot or the robbed NPC stays without them: they are still stolen, now lying in the snow
    d.skis = null;
    s.stats.hasSkis = false;
    if (s.player.mode === "ski") {
      s.player.mode = "walk";
      s.player.vx = s.player.vy = s.player.vz = 0;
    }
  } else if (what === "carried") setCarried(s, null);
}

// ---------------------------------------------------------------- what may be picked up

/**
 * Could you take this thing now? null = yes, else the reason for the prompt line. `place`: also check you stand
 * outdoors on your feet (a pick-up you start; not a thing the room already handed you).
 */
export function canTake(s: SimState, t: DropThing, place = true): string | null {
  if (!dropCodeOk(t.code) || !dataOk(t.code, t.a, t.b)) return "That's not something you can pick up.";
  if (place) {
    const why = placeWhy(s);
    if (why) return why;
  }
  const cat = Math.floor(t.code / 100) * 100,
    i = t.code - cat;
  const hand = s.carry?.hand;
  const full = !!hand && hand.sips > 0;
  const wp = s.crime?.weapon;
  const swing = wp && !isGun(wp.id) ? wp.id : null;
  switch (cat) {
    case CODE_WEAPON:
      if (full) return "Your hands are full of drink. Finish it (or put it down) first.";
      if (swing) return `You're holding ${WEAPONS[swing].a}. Put it down first.`;
      return null;
    case CODE_GUN: {
      const id = GUN_IDS[i];
      return s.crime?.guns?.[id] !== undefined ? `You already have ${WEAPONS[id].a}.` : null;
    }
    case CODE_DRINK:
      if (full) return "You already have a drink in your hand.";
      if (swing) return `You're holding ${WEAPONS[swing].a}. Put it down first.`;
      return null;
    case CODE_CIGS:
      return (s.carry?.cigs ?? 0) + t.a > CIGS_MAX ? "Your pockets can't take any more cigarettes." : null;
    case CODE_POCKET:
      return (s.loot?.pocket.length ?? 0) >= POCKET_MAX ? "Your pockets are full." : null;
    case CODE_SKIS:
      return s.stats.hasSkis && carriedOf(s) ? "You can't carry a third pair of skis." : null;
  }
  return "That's not something you can pick up.";
}

/** Put the thing into the inventory (after canTake said yes). */
function putIn(s: SimState, t: DropThing): void {
  const cat = Math.floor(t.code / 100) * 100,
    i = t.code - cat;
  const c = crimeOf(s);
  const carry = carryOf(s);
  switch (cat) {
    case CODE_WEAPON: {
      const id = weaponAt(i);
      if (!id) return;
      if (c.weapon && isGun(c.weapon.id)) c.weapon = null; // slung over the shoulder
      if (carry.hand) carry.hand = null; // an empty glass: it goes on the snowbank
      c.weapon = { id, dur: t.a };
      return;
    }
    case CODE_GUN: {
      const id = GUN_IDS[i];
      const g = (c.guns ??= {});
      g[id] = t.a;
      if (GUNS[id].mag) (c.loaded ??= {})[id] = Math.min(t.b, g[id]!, GUNS[id].mag);
      return;
    }
    case CODE_DRINK:
      if (c.weapon && isGun(c.weapon.id)) c.weapon = null;
      carry.hand = { item: DROP_DRINKS[i] as ItemId, sips: t.a, total: t.b };
      carry.emptyT = 0;
      return;
    case CODE_CIGS:
      carry.cigs += t.a;
      return;
    case CODE_POCKET: {
      const id = POCKET_IDS[i];
      lootOf(s).pocket.push({ id, n: t.a, ...(id === "wallet" ? { owner: Math.min(t.b, WALLET_OWNERS.length - 1) } : {}) });
      return;
    }
    case CODE_SKIS: {
      const m = STOLEN_MODELS[t.b] ?? STOLEN_MODELS[0];
      const stolen = { itemId: t.a, label: m.label, kind: m.kind };
      if (!s.stats.hasSkis) {
        driveOf(s).skis = stolen;
        s.stats.hasSkis = true;
      } else setCarried(s, stolen);
      return;
    }
  }
}

function outbox(s: SimState, t: DropThing, ahead: number, local: boolean): void {
  const p = s.player;
  dropsOf(s).out.push({
    code: t.code,
    a: t.a,
    b: t.b,
    x: p.x - Math.sin(p.yaw) * ahead,
    z: p.z - Math.cos(p.yaw) * ahead,
    yaw: p.yaw + 0.7,
    ...(local ? { local } : {}),
  });
}

export function applyDropCommand(s: SimState, cmd: DropCommand): void {
  if (cmd.a === "out") {
    const src = typeof cmd.what === "string" ? dropSource(s, cmd.what) : null;
    if (!src) return;
    if ("why" in src) return say(s, src.why);
    const spilt = spiltRounds(s, cmd.what, src.thing);
    takeOut(s, cmd.what, src.thing);
    outbox(s, src.thing, DROP_AHEAD, false);
    say(s, `You put ${thingName(src.thing)} down in the snow.${spilt > 0 ? ` The ${spilt} spare rounds that don't fit with it are no use to you now.` : ""}`);
    return;
  }
  const t = cmd.thing;
  if (!t || !dropCodeOk(t.code) || !dataOk(t.code, t.a, t.b)) return;
  const why = canTake(s, t, false);
  if (why) {
    // it never just vanishes: it stays at your feet (a refused drop of ours: where only you can see it)
    outbox(s, t, 0.4, !!cmd.back);
    return say(s, `${why} You leave ${thingName(t)} here.`);
  }
  putIn(s, t);
  say(s, cmd.back ? `You keep ${thingName(t)}.` : `You pick up ${thingName(t)}.`);
}

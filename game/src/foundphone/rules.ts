import { deed } from "../sim/deeds";
import type { SimState } from "../sim/types";
import { OWNERS, type Owner } from "./owners";
import type { FoundPhoneState, Held, Plan } from "./types";

declare module "../sim/deeds" {
  interface Deeds {
    phoneback: true;
  }
}

const FIRST_WAIT_S = 150;
const WAIT_S = 1500;
const WAIT_SPREAD_S = 600;
export const FIRST_MESSAGE_S = 40;
export const MESSAGE_S = 60;
export const LOCK_S = 25;
export const SENT_EUR = 20;
const SENT_AT = 2;
export const SOLD_HEAT = 8;
export const LOCKED_HEAT = 10;
export const BACK_HEAT = -10;

export const phoneOf = (s: SimState): FoundPhoneState => (s.foundPhone ??= { wait: FIRST_WAIT_S, found: 0 });
export const ownerOf = (h: Held): Owner => OWNERS[h.owner] ?? OWNERS[0];
export const nextOwner = (s: SimState): number => phoneOf(s).found % OWNERS.length;

export function find(s: SimState, at: { x: number; z: number }, r: number): Held {
  const f = phoneOf(s);
  const held: Held = { owner: nextOwner(s), x: at.x, z: at.z, read: 0, next: FIRST_MESSAGE_S };
  f.held = held;
  f.found++;
  rest(s, r);
  return held;
}

/** No other phone rings for a good while, also after one that nobody answered. */
export function rest(s: SimState, r: number): void {
  phoneOf(s).wait = WAIT_S + r * WAIT_SPREAD_S;
}

export function decide(s: SimState, plan: Plan): void {
  if (s.foundPhone?.held) s.foundPhone.held.plan = plan;
}

export type News = { text: string; eur: number } | "locked";

/** The owner's messages wait until the player has chosen, and on the way to give the phone back. */
export function pass(s: SimState, dt: number): News | null {
  const f = s.foundPhone;
  const h = f?.held;
  if (!f || !h?.plan || h.plan === "back") return null;
  h.next -= dt;
  if (h.next > 0) return null;
  const { messages } = ownerOf(h);
  if (h.read >= messages.length) {
    f.held = undefined;
    return "locked";
  }
  const text = messages[h.read];
  const eur = h.read === SENT_AT ? SENT_EUR : 0;
  h.read++;
  h.next = h.read < messages.length ? MESSAGE_S : LOCK_S;
  s.stats.fun += 2;
  return { text, eur };
}

export const feeFor = (h: Held): number => (h.read ? Math.round(ownerOf(h).fee / 2) : ownerOf(h).fee);

export function giveBack(s: SimState): { owner: Owner; eur: number; line: string } | null {
  const h = s.foundPhone?.held;
  if (!h) return null;
  const owner = ownerOf(h);
  s.foundPhone!.held = undefined;
  deed(s, "phoneback");
  return { owner, eur: feeFor(h), line: h.read ? owner.cold : owner.thanks };
}

export function sell(s: SimState): { owner: Owner; eur: number } | null {
  const h = s.foundPhone?.held;
  if (!h) return null;
  s.foundPhone!.held = undefined;
  const owner = ownerOf(h);
  return { owner, eur: owner.worth };
}

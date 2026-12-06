/**
 * (shotski) Shot ski: an old downhill ski with 4–6 shot glasses screwed on top, tipped by a row of people
 * at the same moment. Sim side: ordering (priced per glass), the slots, the 3-2-1 countdown, the Space
 * timing (clean drink / early / late spill), intox + fun, and the NPC guests who sometimes invite you.
 * Plain serialisable data on SimState.shotski (optional: old saves lack it). No three.js.
 *
 * Positions (x, z, yaw of the row) are world coordinates outdoors and interior-local coordinates when
 * `inside` is an interior id. The row stands side by side facing `yaw`; the ski is held in front of them.
 * Multiplayer is handled by the glue (src/player/shotski.ts): the host's sim owns the timeline, joiners get
 * "join" / "roster" / "start" commands when the host's messages arrive.
 */
import { countDrink, priceOf, sweet } from "./party";
import { bannedAt } from "./brawl";
import { clamp, rand, toast } from "./state";
import type { SimInput, SimState, SimWorld } from "./types";

export const SKI_MIN = 4;
export const SKI_MAX = 6;
/** metres between neighbours in the row */
export const SKI_SPACING = 0.55;
/** "get ready" (s) at the start of the count phase: a big centred prompt, Space is ignored */
export const SKI_READY = 2.0;
/** countdown step (s): "3" at READY, "2" at READY+BEAT, "1" at READY+2·BEAT, "KIPPIS" at GO_T */
export const SKI_BEAT = 1.2;
export const GO_T = SKI_READY + 3 * SKI_BEAT;
/** |offset| (s) that still counts as a clean drink */
export const SKI_GOOD = 0.25;
/** no press by then: late */
export const SKI_MISS = GO_T + 0.8;
/** count phase length (the tip is over), then a short "after" beat (result line, bubbles, lowering the ski) before control returns */
export const SKI_TIP_END = GO_T + 1.4;
export const SKI_AFTER = 1.8;
/** solo: NPCs fill at once, the countdown starts once they have walked over and the ski is out */
const SOLO_WAIT = 3.4;
/** with other players around: wait this long for them to press E before NPCs fill the rest */
export const SKI_FILL_MP = 15;
const MP_WAIT = SKI_FILL_MP + 2.6;
/** a joiner gives up when the host never starts */
const JOIN_WAIT = 24;
/** the glass the price is based on (per glass, happy hour / regulars apply like at the till) */
const GLASS = "kossu" as const;
const GLASS_INTOX = 13;

/** outcome per slot: 0 pending, 1 clean, 2 early (spilled on the neighbour), 3 late (spilled on yourself) */
export type SkiOutcome = 0 | 1 | 2 | 3;

export interface ShotRun {
  /** run id (host-local sequence) */
  id: number;
  /** host player id (0 = this player hosts, or offline) */
  host: number;
  /** the local player paid */
  buyer: boolean;
  /** an NPC group invited the local player (they paid) */
  invited: boolean;
  slots: number;
  /** the local player's slot */
  me: number;
  /** per slot: -2 me, -1 empty, 0 NPC, >0 remote player id */
  who: number[];
  x: number;
  z: number;
  yaw: number;
  /** interior id ("" outdoors) */
  inside: string;
  phase: "gather" | "count" | "after";
  /** seconds in this phase */
  t: number;
  /** gather: empty slots become NPCs at fillAt (host only), countdown at wait (joiners: give-up time) */
  fillAt: number;
  wait: number;
  /** per slot outcome (NPCs: decided at the countdown with rand(s); me: on Space / at SKI_MISS) */
  res: SkiOutcome[];
  /** my press offset from "now" (s); null = not pressed */
  off: number | null;
  /** seconds of movement input while gathering (walking away leaves) */
  away: number;
}

export interface ShotSkiState {
  run: ShotRun | null;
  seq: number;
  /** seconds spent near a bar (glue says when: command "near") */
  nearT: number;
  near: boolean;
  /** seconds until an NPC may invite again */
  cd: number;
  rollT: number;
  /** open NPC invitation: seconds left, line index, the round's size */
  inv: { t: number; n: number; slots: number } | null;
  rounds: number;
}

export type ShotSkiCommand =
  /** buy a ski (host). me = the buyer's slot; x/z/yaw = row centre + facing (world or interior-local); mp = wait for players */
  | { a: "order"; slots: number; me: number; x: number; z: number; yaw: number; inside: string; mp: boolean }
  /** accept an NPC group's invitation (they pay) */
  | { a: "accept"; me: number; x: number; z: number; yaw: number; inside: string; mp: boolean }
  /** join a remote player's ski (their "roster" gave us `slot`) */
  | { a: "join"; host: number; id: number; slots: number; slot: number; x: number; z: number; yaw: number; inside: string }
  /** host's roster for a ski we're in (who: -2 me, -1 empty, 0 NPC, >0 player) */
  | { a: "roster"; host: number; id: number; who: number[] }
  /** host started the countdown; npc = NPC outcomes, 2 bits per slot */
  | { a: "start"; host: number; id: number; npc: number }
  /** host: a remote player took a slot / left it (who as above) */
  | { a: "slot"; slot: number; who: number }
  | { a: "press" }
  | { a: "leave" }
  /** the player is near a bar counter (outdoor bar or inside a bar / club) */
  | { a: "near"; on: boolean };

export function shotskiOf(s: SimState): ShotSkiState {
  if (!s.shotski) s.shotski = { run: null, seq: 0, nearT: 0, near: false, cd: 60, rollT: 5, inv: null, rounds: 0 };
  return s.shotski;
}

/** Price of one glass right now (happy hour / regulars, sim/party.ts). */
export function glassPrice(s: SimState, w: SimWorld): number {
  return priceOf(s, GLASS, w);
}

/** Slot i's standing spot for a row centred at (x, z) facing yaw. right = (cos yaw, -sin yaw). */
export function slotPos(x: number, z: number, yaw: number, slots: number, i: number): { x: number; z: number } {
  const o = (i - (slots - 1) / 2) * SKI_SPACING;
  return { x: x + Math.cos(yaw) * o, z: z - Math.sin(yaw) * o };
}

/** Row centre so that slot `me` is at (px, pz). */
export function rowCentre(px: number, pz: number, yaw: number, slots: number, me: number): { x: number; z: number } {
  const o = (me - (slots - 1) / 2) * SKI_SPACING;
  return { x: px - Math.cos(yaw) * o, z: pz + Math.sin(yaw) * o };
}

/** Outcome for a press offset (s). Shared with the glue (remote players' marks). */
export function outcomeOf(off: number | null): SkiOutcome {
  if (off === null) return 3;
  return Math.abs(off) <= SKI_GOOD ? 1 : off < 0 ? 2 : 3;
}

/** Pack / unpack NPC outcomes (2 bits per slot) for the wire. */
export const packRes = (res: SkiOutcome[]): number => res.reduce<number>((a, r, i) => a | ((r & 3) << (i * 2)), 0);
export const unpackRes = (n: number, i: number): SkiOutcome => ((n >> (i * 2)) & 3) as SkiOutcome;

// ------------------------------------------------------------------ lines (glue picks them by a deterministic index)

export const SKI_LINES: Record<1 | 2 | 3, string[]> = {
  1: [
    "Kippis!",
    "Not a drop wasted.",
    "Smooth as a groomed piste.",
    "Yksi, kaksi, GULP.",
    "Like a Finnish national team.",
    "Perfect sync. The bartender nods.",
  ],
  2: [
    "Sorry! You're wearing my kossu.",
    "Too soon! Neighbour marinated.",
    "I jumped the gun. And the glass.",
    "Oops. Your jacket is 40% proof now.",
    "My shot went sideways. Into your ear.",
    "Early bird gets… your scarf wet.",
  ],
  3: [
    "Wait, now? …it's in my nose.",
    "Late! Wore it like aftershave.",
    "Everyone tipped. I was still on 'yksi'.",
    "Kossu up the nose. Very medicinal.",
    "My chin had a great time.",
    "Salmari down the collar. Brr.",
  ],
};

export const INVITE_LINES = [
  "Shot ski? We're one short!",
  "Oi! Shot ski, we need one more!",
  "You look like a shot ski person. Join us?",
  "Our friend fell asleep. Take his glass?",
  "Shot ski! Four glasses, three cowards. You in?",
  "Hey, ski boots! One slot left on the ski!",
  "Kippis practice? We're short one glass-holder.",
];

/** Deterministic line index (same on every client): no rng needed for flavour text. */
export function lineIndex(id: number, slot: number, out: number, n: number): number {
  let h = (id * 73856093) ^ (slot * 19349663) ^ (out * 83492791);
  h = Math.imul(h ^ (h >>> 13), 0x5bd1e995);
  return ((h ^ (h >>> 15)) >>> 0) % n;
}

// ------------------------------------------------------------------ commands

export function applyShotSkiCommand(s: SimState, c: ShotSkiCommand, w: SimWorld): void {
  const S = shotskiOf(s);
  const p = s.player;
  const where = (inside: string) => (inside ? s.interior?.id === inside && p.mode === "inside" : !s.interior && (p.mode === "walk" || p.mode === "ski"));
  const here = () => (s.interior ? { x: s.interior.x, z: s.interior.z } : { x: p.x, z: p.z });
  switch (c.a) {
    case "near":
      S.near = c.on;
      return;
    case "order":
    case "accept": {
      if (S.run || !where(c.inside)) return;
      const slots = clamp(Math.round(c.a === "order" ? c.slots : (S.inv?.slots ?? SKI_MIN)), SKI_MIN, SKI_MAX);
      const me = clamp(Math.round(c.me), 0, slots - 1);
      const sp = slotPos(c.x, c.z, c.yaw, slots, me);
      const h = here();
      if (!Number.isFinite(sp.x + sp.z + c.yaw) || Math.hypot(sp.x - h.x, sp.z - h.z) > 3) return;
      if (c.a === "accept") {
        if (!S.inv) return;
        S.inv = null;
      } else {
        if (bannedAt(s, p.venueId)) return say(s, '"You\'re the one who was punching people. No ski for you."', "bad");
        const price = glassPrice(s, w) * slots;
        if (s.stats.money < price) return say(s, `A shot ski is €${price}. Your card says "ei".`, "bad");
        s.stats.money -= price;
      }
      const who = new Array(slots).fill(-1);
      who[me] = -2;
      S.run = {
        id: ++S.seq,
        host: 0,
        buyer: c.a === "order",
        invited: c.a === "accept",
        slots,
        me,
        who,
        x: c.x,
        z: c.z,
        yaw: c.yaw,
        inside: c.inside,
        phase: "gather",
        t: 0,
        fillAt: c.mp ? SKI_FILL_MP : 0,
        wait: c.mp ? MP_WAIT : SOLO_WAIT,
        res: new Array(slots).fill(0),
        off: null,
        away: 0,
      };
      if (s.interior) s.interior.seat = -1;
      return;
    }
    case "join": {
      if (S.run || !where(c.inside)) return;
      const slots = clamp(Math.round(c.slots), SKI_MIN, SKI_MAX);
      const me = clamp(Math.round(c.slot), 0, slots - 1);
      const sp = slotPos(c.x, c.z, c.yaw, slots, me);
      const h = here();
      if (!Number.isFinite(sp.x + sp.z + c.yaw) || Math.hypot(sp.x - h.x, sp.z - h.z) > 4) return;
      const who = new Array(slots).fill(-1);
      who[me] = -2;
      S.run = {
        id: c.id,
        host: c.host,
        buyer: false,
        invited: false,
        slots,
        me,
        who,
        x: c.x,
        z: c.z,
        yaw: c.yaw,
        inside: c.inside,
        phase: "gather",
        t: 0,
        fillAt: Infinity,
        wait: JOIN_WAIT,
        res: new Array(slots).fill(0),
        off: null,
        away: 0,
      };
      if (s.interior) s.interior.seat = -1;
      return;
    }
    case "roster": {
      const r = S.run;
      if (!r || r.host !== c.host || r.id !== c.id || !r.host) return;
      for (let i = 0; i < r.slots; i++) r.who[i] = i === r.me ? -2 : Math.round(c.who[i] ?? -1);
      return;
    }
    case "slot": {
      const r = S.run;
      if (!r || r.host || r.phase !== "gather" || c.slot === r.me || c.slot < 0 || c.slot >= r.slots) return;
      r.who[c.slot] = c.who;
      return;
    }
    case "start": {
      const r = S.run;
      if (!r || r.host !== c.host || r.id !== c.id || !r.host || r.phase !== "gather") return;
      for (let i = 0; i < r.slots; i++) if (r.who[i] === 0) r.res[i] = unpackRes(c.npc, i) || 1;
      r.phase = "count";
      r.t = 0;
      return;
    }
    case "press": {
      const r = S.run;
      if (!r || r.phase !== "count" || r.res[r.me] !== 0 || r.t < SKI_READY) return; // during "get ready" Space does nothing
      r.off = r.t - GO_T;
      resolveMe(s, r, w);
      return;
    }
    case "leave": {
      const r = S.run;
      if (!r || r.phase === "count") return; // you're holding the ski: no backing out now
      S.run = null;
      if (r.phase === "gather") toast(s, r.buyer ? "You wander off. The others drink your ski without you. Kippis anyway." : "You let go of the ski.", "info");
      return;
    }
  }
}

function say(s: SimState, text: string, kind: "info" | "good" | "bad" | "drunk"): void {
  s.venueLine = text;
  toast(s, text, kind);
}

/** The local player's glass: intox, a drink on the tally, group fun. */
function resolveMe(s: SimState, r: ShotRun, w: SimWorld): void {
  const out = outcomeOf(r.off);
  r.res[r.me] = out;
  const st = s.stats;
  const k = out === 1 ? 1 : 0.5; // half of it went on a jacket
  st.intox = clamp(st.intox + GLASS_INTOX * k, 0, 100);
  s.record.drinks++;
  const v = s.player.venueId ? w.features.venues.find((q) => q.id === s.player.venueId) : undefined;
  countDrink(s, true, v?.id ?? null, v?.name);
  const others = r.who.filter((q, i) => i !== r.me && q !== -1).length;
  st.fun += (3 + others * 1.2 + (out === 1 ? 2 : 3)) * (0.6 + sweet(st.intox));
}

// ------------------------------------------------------------------ per tick

export function tickShotSki(s: SimState, input: SimInput, w: SimWorld, dt: number): void {
  const S = s.shotski;
  if (!S) return;
  if (S.cd > 0) S.cd -= dt;
  const p = s.player;
  const r = S.run;
  if (r) {
    // gone somewhere else (blackout, taxi, thrown out, teleport): the ski goes on without you
    const ok = r.inside ? s.interior?.id === r.inside && p.mode === "inside" : !s.interior && (p.mode === "walk" || p.mode === "ski");
    if (!ok || s.blackout) {
      S.run = null;
      return;
    }
    r.t += dt;
    if (r.phase === "gather") {
      // walking away (sustained movement input) leaves before the countdown
      if (Math.hypot(input.forward, input.right) > 0.3) r.away += dt;
      else r.away = Math.max(0, r.away - dt * 2);
      if (r.away > 0.6) {
        applyShotSkiCommand(s, { a: "leave" }, w);
        return;
      }
      // every slot taken by a player: no need to wait for more
      if (!r.host && r.t < r.fillAt && !r.who.includes(-1)) {
        r.fillAt = r.t;
        r.wait = Math.min(r.wait, r.t + 1.2);
      }
      if (!r.host && r.t >= r.fillAt) for (let i = 0; i < r.slots; i++) if (r.who[i] === -1) r.who[i] = 0;
      if (r.t >= r.wait) {
        if (r.host) {
          S.run = null; // the host never started
          return;
        }
        r.phase = "count";
        r.t = 0;
        // NPC timing: most of them are seasoned professionals
        for (let i = 0; i < r.slots; i++) {
          if (r.who[i] !== 0) continue;
          const x = rand(s);
          r.res[i] = x < 0.62 ? 1 : x < 0.82 ? 2 : 3;
        }
      }
    } else if (r.phase === "count") {
      if (r.res[r.me] === 0 && r.t >= SKI_MISS) resolveMe(s, r, w); // never pressed: late
      if (r.t >= SKI_TIP_END) {
        r.phase = "after";
        r.t = 0;
        S.rounds++;
        S.cd = Math.max(S.cd, 120);
      }
    } else if (r.t >= SKI_AFTER) {
      S.run = null;
      return;
    }
    if (S.run) lock(s, r, w);
    S.inv = null;
    return;
  }

  // NPC guests suggest a shot ski now and then when you hang around a bar
  if (S.inv) {
    S.inv.t -= dt;
    if (S.inv.t <= 0 || !S.near) S.inv = null; // lapses quietly
    return;
  }
  if (!S.near) {
    S.nearT = Math.max(0, S.nearT - dt * 2);
    return;
  }
  S.nearT += dt;
  if (S.nearT < 20 || S.cd > 0) return;
  S.rollT -= dt;
  if (S.rollT > 0) return;
  S.rollT = 6;
  if (rand(s) < 0.3) {
    S.inv = { t: 14, n: Math.floor(rand(s) * INVITE_LINES.length) % INVITE_LINES.length, slots: rand(s) < 0.5 ? 4 : 5 };
    S.cd = 150 + rand(s) * 150;
  }
}

/** Hold the participant at their slot, facing the ski. */
function lock(s: SimState, r: ShotRun, w: SimWorld): void {
  const sp = slotPos(r.x, r.z, r.yaw, r.slots, r.me);
  const p = s.player;
  p.vx = p.vz = 0;
  p.speed = 0;
  if (r.inside && s.interior) {
    const it = s.interior;
    it.x = sp.x;
    it.z = sp.z;
    it.yaw = r.yaw;
    it.seat = -1;
    it.y = w.interior?.(it.id)?.floorAt(sp.x, sp.z) ?? it.y;
    return;
  }
  p.x = sp.x;
  p.z = sp.z;
  p.yaw = r.yaw;
  if (p.grounded) p.y = w.heightAt(sp.x, sp.z);
}

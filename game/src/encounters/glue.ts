/**
 * Street encounters, client side: now and then, while the player walks about the village, a passer-by already on the
 * street stops and asks them something. They say it in their speech bubble and the prompt line offers E to say yes
 * and Hold E to say no; the sim rolls what comes of it (src/encounters/sim.ts) and the person answers in a bubble.
 *
 *   photo       a tourist wants their photo taken with the fell behind
 *   directions  a tourist asks the way to one of the village's venues (point the wrong way when drunk)
 *   coin        an après-skier bets €5 on kruuna vai klaava (heads or tails), evenings
 *   flask       a local offers a sip of salmiakki kossu from a pocket flask, evenings
 *   survey      a tourist office survey, daytime
 *
 * It only ever uses someone who is already standing or walking near the player, so nobody appears in view, and draws
 * nothing of its own. Local to this client: no network traffic of its own. Where another player's crowd is shown, a copy
 * of one of their villagers is made mine (Body.adopt) when it is picked. Debug: window.__levi.encounters.
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import { hourOfDay } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import { roleName, type Role } from "../npc/talk";
import { aimAt, focusEAction, PRIORITY, registerAction } from "../player/actions";
import { COIN_BET, ENCOUNTER_KINDS, type EncounterKind } from "./sim";

/** seconds of walking about the village before the first encounter, and between two */
const FIRST: [number, number] = [75, 150];
const GAP: [number, number] = [150, 300];
/** seconds before trying again when nobody suitable was near */
const RETRY = 8;
/** how near a passer-by must be to be picked, and to be answered */
const PICK_R = 6;
const ANSWER_R = 7;
/** an ask left unanswered this long, or the player this far away, ends it */
const PATIENCE = 14;
const WALK_OFF = 12;
/** m/s: the player counts as walking about above this */
const WALKING = 0.5;
/** the village: within this many metres of some venue's door */
const VILLAGE_R = 140;

interface Ask {
  who: Role[];
  /** hours of the day it can happen: [from, to), wrapping past midnight when from > to */
  hours: [number, number];
  label: string;
  open: (venue: string) => string[];
}

const ASKS: Record<EncounterKind, Ask> = {
  photo: {
    who: ["tourist"],
    hours: [9, 20],
    label: "Take their photo",
    open: () => ['"Excuse me! Could you take our photo? With the fell behind us?"', '"Sorry, one photo? Just press the big button."'],
  },
  directions: {
    who: ["tourist", "snowshoer"],
    hours: [9, 23],
    label: "Point the way",
    open: (v) => [`"Sorry, which way is ${v}?"`, `"Excuse me, we're looking for ${v}. Is it far?"`],
  },
  coin: {
    who: ["partier", "drunk"],
    hours: [15, 3],
    label: `Bet €${COIN_BET} on the coin`,
    open: () => [`"Hey! Kruuna vai klaava? €${COIN_BET} says I win."`, `"Coin toss! Heads or tails, €${COIN_BET}. Come on, it's Lapland."`],
  },
  flask: {
    who: ["local", "drunk"],
    hours: [16, 2],
    label: "Take a sip",
    open: () => ['"Cold, eh? Here. Salmiakki. For the cold."', '"Psst. A sip from the flask? Medicinal."'],
  },
  survey: {
    who: ["local", "tourist"],
    hours: [10, 18],
    label: "Answer the survey",
    open: () => ['"Hi! Thirty seconds, a quick survey for the tourist office?"', '"Excuse me, do you have a moment for Lapland?"'],
  },
};
const PLACES = new Set(["bar", "club", "restaurant", "cafe", "hotel"]);

export interface EncounterDeps {
  world: World;
  npcs: NpcSystem;
}

export interface Encounter {
  kind: EncounterKind;
  b: Body;
  t: number;
}

export function inHours(h: number, [from, to]: [number, number]): boolean {
  return from <= to ? h >= from && h < to : h >= from || h < to;
}

export class Encounters {
  cur: Encounter | null = null;
  /** seconds of eligible village time left before the next try */
  wait = between(FIRST);
  private seenSeq = -1;
  private answered: Body | null = null;
  private noAdopt = new WeakSet<Body>();
  private readonly v = new THREE.Vector3();
  private readonly places: string[];
  /** takes the E action away again */
  readonly dispose: () => void;

  constructor(private o: EncounterDeps) {
    this.places = o.world.features.venues.filter((v) => PLACES.has(v.kind)).map((v) => v.name);
    this.dispose = registerAction({
      id: "encounter",
      priority: PRIORITY.talk + 8,
      focus: "mobile",
      label: (s) => {
        const e = this.asking(s);
        return e ? ASKS[e.kind].label : null;
      },
      run: (s, c) => this.reply(s, c, true),
      holdLabel: (s) => (this.asking(s) ? "say no" : null),
      hold: (s, c) => {
        this.reply(s, c, false);
      },
      aim: (s) => {
        const e = this.asking(s);
        return e ? aimAt(s.player.x, s.player.z, s.player.yaw, e.b.x, e.b.z) : 0;
      },
      at: () => (this.cur ? { x: this.cur.b.x, y: this.cur.b.y, z: this.cur.b.z } : null),
    });
  }

  /** The open ask, if the player can still answer it. */
  asking(s: SimState): Encounter | null {
    const e = this.cur;
    if (!e || s.interior || s.player.mode !== "walk") return null;
    if (!this.o.npcs.bodies.includes(e.b) || Math.hypot(e.b.x - s.player.x, e.b.z - s.player.z) > ANSWER_R) return null;
    return e;
  }

  private reply(s: SimState, c: Command[], yes: boolean): boolean {
    const e = this.asking(s);
    if (!e) return false;
    c.push({ type: "encounter", cmd: { a: "answer", kind: e.kind, yes } });
    this.seenSeq = s.encounters?.seq ?? 0;
    this.answered = e.b;
    this.cur = null;
    this.wait = between(GAP);
    return true;
  }

  /** Whether the player is somewhere an encounter may start: on foot, outdoors, in the village. */
  eligible(s: SimState): boolean {
    const p = s.player;
    if (s.interior || s.blackout || p.mode !== "walk" || p.venueId) return false;
    for (const v of this.o.world.features.venues) if (Math.hypot(v.door[0] - p.x, v.door[1] - p.z) < VILLAGE_R) return true;
    return false;
  }

  /** Start an encounter now with someone near (debug and tests: any kind, ignoring the hour). */
  force(s: SimState, kind?: EncounterKind): boolean {
    return this.start(s, kind ? [kind] : ENCOUNTER_KINDS, true);
  }

  private start(s: SimState, kinds: EncounterKind[], anyHour: boolean): boolean {
    const p = s.player;
    const hour = hourOfDay(s);
    let best: Body | null = null,
      bestKind: EncounterKind | null = null,
      bd = PICK_R;
    // a random first kind so the nearest person does not always decide it
    const k0 = Math.floor(Math.random() * kinds.length);
    for (const b of this.o.npcs.bodies) {
      if (!b.role || b.kind !== "person" || b.fight || (!b.holdTalk && !b.adopt) || this.noAdopt.has(b) || b === this.answered) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d >= bd) continue;
      for (let i = 0; i < kinds.length; i++) {
        const k = kinds[(k0 + i) % kinds.length];
        const a = ASKS[k];
        if (!a.who.includes(b.role) || (!anyHour && !inHours(hour, a.hours)) || (k === "directions" && !this.places.length)) continue;
        best = b;
        bestKind = k;
        bd = d;
        break;
      }
    }
    if (!best || !bestKind) return false;
    if (best.adopt) {
      const mine = best.adopt();
      if (!mine) {
        this.noAdopt.add(best);
        return false;
      }
      best = mine;
    }
    this.cur = { kind: bestKind, b: best, t: 0 };
    best.onTalk?.(p.x, p.z);
    const venue = this.places.length ? pickOne(this.places) : "";
    this.say(best, pickOne(ASKS[bestKind].open(venue)));
    return true;
  }

  private say(b: Body, text: string): void {
    this.o.npcs.bubbles.say(text, this.v.set(b.x, b.y + b.h + 0.25, b.z), { who: roleName(b.role) });
  }

  update(dt: number, s: SimState, paused: boolean): void {
    const seq = s.encounters?.seq ?? 0;
    if (this.seenSeq < 0) this.seenSeq = seq;
    else if (seq !== this.seenSeq) {
      if (this.answered && s.encounters?.line) this.say(this.answered, s.encounters.line);
      this.seenSeq = seq;
    }
    if (paused) return;
    const e = this.cur;
    if (e) {
      e.t += dt;
      const gone = !this.o.npcs.bodies.includes(e.b);
      const far = Math.hypot(e.b.x - s.player.x, e.b.z - s.player.z) > WALK_OFF;
      if (gone || far || e.t > PATIENCE || s.interior) {
        if (!gone && !far) this.say(e.b, pickOne(['"…Never mind then."', '"Ok. Bye!"']));
        this.cur = null;
        this.wait = between(GAP);
      } else e.b.holdTalk?.(1);
      return;
    }
    if (!this.eligible(s)) return;
    // only someone walking past is stopped, and never while E is about something else (a seat, a door, a person)
    const p = s.player;
    if (!(Math.hypot(p.vx, p.vz) > WALKING) || focusEAction()) return;
    this.wait -= dt;
    if (this.wait > 0) return;
    this.wait = this.start(s, ENCOUNTER_KINDS, false) ? between(GAP) : RETRY;
  }
}

function between([a, b]: [number, number]): number {
  return a + Math.random() * (b - a);
}

function pickOne(a: string[]): string {
  return a[Math.floor(Math.random() * a.length)];
}

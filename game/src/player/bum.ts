/**
 * (bum) Bumming a cigarette, client side. The outcome is rolled in the sim (src/sim/bum.ts); this module decides who
 * is a smoker, offers the E prompt, and shows the person's answer as their subtitle.
 *
 *   - out of cigarettes next to a smoker (people outside bars smoke more): E "Bum a cigarette"
 *   - bumFrom(body): ask anyone (src/social's talk menu calls it for non-smokers too); kids are never asked
 *   - smoking outside a bar: now and then someone asks YOU for one (E give · Hold E say no), rare
 *   - player to player: src/social/give.ts (the general transfer) moves the cigarette with the sim commands
 *     { a: "giveCig", player } / { a: "gotCig", player } (sim/bum.ts)
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import { ROLE_LABEL, type Role } from "../npc/talk";
import { actionById, aimAt, PRIORITY, registerAction } from "./actions"; // (freeze) actionById
import { isSmoker, smokeClock, smokingPose } from "../npc/smoking"; // (bum2) the visible smokers
import { cueHand } from "../hands/cue";

/** roles you can ask at all (kids, animals, drivers, a shot animal: never) */
const ASKABLE = new Set<Role>([
  "local",
  "tourist",
  "drunk",
  "instructor",
  "skier",
  "boarder",
  "liftop",
  "partier",
  "bartender",
  "hunter",
  "herder",
  "guide",
  "snowshoer",
  "photographer",
  "camper",
  "lost",
  "police",
  "patrol",
  "bouncer",
]);
/** roles that are never smokers here (they refuse in their own words, sim/bum.ts) */
const NEVER_SMOKE = new Set<Role>(["police", "patrol", "bouncer", "instructor", "liftop"]);
/** real seconds between two "can I bum one?" asks from NPCs (plus a random wait) */
const ASK_CD = 240;

export interface BumDeps {
  world: World;
  npcs: NpcSystem;
}

const hash = (n: number) => {
  let h = (n * 2654435761) >>> 0;
  h ^= h >>> 15;
  h = Math.imul(h, 2246822519) >>> 0;
  return (h >>> 8) / 16777216;
};

export class Bum {
  private ids = new WeakMap<Body, number>();
  private nextId = 1;
  private seenSeq = 0;
  /** who was asked last (for the subtitle position) */
  private asked: Body | null = null;
  /** an NPC asking you for one right now */
  private asker: { b: Body; until: number } | null = null;
  private askCd = 60 + Math.random() * 120;
  private v = new THREE.Vector3();

  constructor(private o: BumDeps) {
    const near = (s: SimState) => {
      const p = s.player;
      if (s.interior || p.mode !== "walk" || this.o.world.venueNear(p.x, p.z, 1.5)) return null;
      const n = this.o.npcs.talkTarget(p.x, p.z, p.yaw);
      return n && ASKABLE.has(n.role) && n.body.kind !== "kid" ? n : null;
    };
    registerAction({
      id: "bum",
      priority: PRIORITY.talk + 5, // just above "Talk to": only for smokers, only when you're out
      focus: "mobile",
      label: (s) => {
        const c = s.carry;
        if (c?.smoke || (c?.cigs ?? 0) > 0) return null;
        const n = near(s);
        return n && this.smokingNow(n.body) ? "Bum a cigarette" : null; // (bum2) only at someone visibly smoking (others: the talk menu)
      },
      // (freeze) the same person as "Talk to": Hold E is still talk's own hold (the social menu: invite · give, say
      // goodbye to a companion); without it a smoking companion's menu could not be opened at all
      holdLabel: (s) => actionById("talk")?.holdLabel?.(s) ?? null,
      hold: (s, c) => actionById("talk")?.hold?.(s, c),
      release: (s, c) => actionById("talk")?.release?.(s, c),
      run: (s, c) => {
        const n = near(s);
        if (!n) return false;
        this.bumFrom(n.body, s, c);
      },
      aim: (s) => {
        const n = near(s);
        return n ? aimAt(s.player.x, s.player.z, s.player.yaw, n.body.x, n.body.z) : 0;
      },
      at: (s) => {
        const n = near(s);
        return n ? { x: n.body.x, y: n.body.y, z: n.body.z } : null;
      },
    });
    registerAction({
      id: "bum:give",
      priority: PRIORITY.talk + 6,
      focus: "mobile",
      label: (s) => {
        const a = this.asking(s);
        return a ? `Give the ${ROLE_LABEL[a.role!]} a cigarette` : null;
      },
      run: (s, c) => {
        const a = this.asking(s);
        if (!a) return false;
        c.push({ type: "carry", cmd: { a: "giveCig" } });
        cueHand({ kind: "give", item: "cig", body: a });
        this.asker = null;
        this.say(
          a,
          pickOne(['"Kiitos! You\'re a legend."', "\"Oh, thank you. Next one's on me. (It won't be.)\"", '"Kiitos. Smoking area friends for life."']),
        );
      },
      holdLabel: (s) => (this.asking(s) ? "say no" : null),
      hold: (s) => {
        const a = this.asking(s);
        if (!a) return;
        this.asker = null;
        this.say(a, pickOne(['"Fair enough. Eleven euros a pack, I get it."', '"No worries." They ask the next person.', '"Ok, ok."']));
      },
      aim: (s) => {
        const a = this.asking(s);
        return a ? Math.max(0.95, aimAt(s.player.x, s.player.z, s.player.yaw, a.x, a.z)) : 0; // they came to you: it's what E means now
      },
      at: () => (this.asker ? { x: this.asker.b.x, y: this.asker.b.y, z: this.asker.b.z } : null),
    });
  }

  /** a stable per-session id for a body (the sim's per-person cooldown key) */
  idOf(b: Body): number {
    let id = this.ids.get(b);
    if (!id) this.ids.set(b, (id = this.nextId++));
    return id;
  }

  /** next to a bar / club door (the smoking area) */
  private atBar(x: number, z: number, r = 18): boolean {
    for (const v of this.o.world.features.venues) if ((v.kind === "bar" || v.kind === "club") && Math.hypot(v.door[0] - x, v.door[1] - z) < r) return true;
    return false;
  }

  /** Smokes? Fixed per person (src/npc/smoking.ts isSmoker: the same trait that makes them visibly smoke). */
  smoker(b: Body): boolean {
    if (!b.role || NEVER_SMOKE.has(b.role) || b.kind === "kid" || !ASKABLE.has(b.role)) return false;
    return isSmoker(b); // (bum2)
  }

  /** (bum2) visibly smoking right now (a cigarette in hand) */
  smokingNow(b: Body): boolean {
    return this.smoker(b) && smokingPose(b, smokeClock.t) > 0;
  }

  /** Ask this person for a cigarette (E on a smoker; src/social's talk menu calls it for anyone). Kids: never. */
  bumFrom(b: Body, s: SimState, commands: Command[]): boolean {
    if (!b.role || !ASKABLE.has(b.role) || b.kind === "kid" || s.interior) return false;
    this.asked = b;
    b.onTalk?.(s.player.x, s.player.z);
    commands.push({
      type: "carry",
      cmd: {
        a: "bum",
        who: this.idOf(b),
        role: b.role,
        smoker: this.smoker(b),
        drunk: b.drunk ?? (b.role === "drunk" ? 0.8 : b.role === "partier" ? 0.4 : 0),
        bar: this.atBar(b.x, b.z),
        lit: this.smokingNow(b),
      },
    });
    return true;
  }

  private asking(s: SimState): Body | null {
    const a = this.asker;
    if (!a || performance.now() / 1000 > a.until || s.interior || (s.carry?.cigs ?? 0) <= 0) return null;
    if (!this.o.npcs.bodies.includes(a.b) || Math.hypot(a.b.x - s.player.x, a.b.z - s.player.z) > 4.5) return null;
    return a.b;
  }

  private say(b: Body, text: string): void {
    const role = b.role ?? "local";
    const who = ROLE_LABEL[role].charAt(0).toUpperCase() + ROLE_LABEL[role].slice(1);
    this.o.npcs.bubbles.say(text, this.v.set(b.x, b.y + b.h + 0.25, b.z), { who });
  }

  /** (bum) an NPC outside a bar asks you for one: debug / tests force it with force = true */
  npcAsksPlayer(s: SimState, force = false): boolean {
    const p = s.player;
    const c = s.carry;
    if (!c?.smoke || c.cigs <= 0 || s.interior || p.mode !== "walk" || (!force && !this.atBar(p.x, p.z, 20))) return false;
    let best: Body | null = null,
      bd = 4;
    for (const b of this.o.npcs.bodies) {
      // only someone who can stop and wait for the answer
      if (!b.role || !ASKABLE.has(b.role) || NEVER_SMOKE.has(b.role) || b.kind === "kid" || b.fight || !b.holdTalk) continue;
      const d = Math.hypot(b.x - p.x, b.z - p.z);
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    if (!best) return false;
    this.asker = { b: best, until: performance.now() / 1000 + 9 };
    best.onTalk?.(p.x, p.z);
    this.say(
      best,
      pickOne([
        '"Hey… could I bum one off you?"',
        '"Sorry, do you have a spare cigarette? I\'ll pay you back. In spirit."',
        '"Psst. One cigarette? Mine froze."',
      ]),
    );
    return true;
  }

  /** every frame (main.ts): the answer as a subtitle; now and then an NPC asks you */
  update(dt: number, s: SimState, paused: boolean): void {
    const b = s.carry?.bum;
    if (b && b.seq !== this.seenSeq) {
      if (this.asked && b.line) this.say(this.asked, b.line);
      // they hand it over (lit for you when your hands are free: then it goes to your lips, not a pocket)
      if (this.asked && b.ok) cueHand({ kind: "take", item: "cig", body: this.asked, pocket: !s.carry?.smoke });
      this.seenSeq = b.seq;
    }
    if (paused) return;
    // The asker waits for your answer, stopped and facing you: onTalk stops them for about 5 s and the ask lasts 9 s,
    // and they walked off out of reach while you read the prompt. Once you walk away or go in, they go on.
    if (this.asker) {
      const w = this.asking(s);
      if (w) w.holdTalk?.(1);
      else this.asker = null;
    }
    this.askCd -= dt;
    if (this.askCd <= 0) {
      this.askCd = 5;
      if (Math.random() < 0.15 && this.npcAsksPlayer(s)) this.askCd = ASK_CD + Math.random() * 180;
    }
  }
}

function pickOne(a: string[]): string {
  return a[Math.floor(Math.random() * a.length)];
}

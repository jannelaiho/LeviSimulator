import * as THREE from "three";
import type { Command, SimState } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import { ROLE_LABEL, type Role } from "../npc/talk";
import { actionById, aimAt, PRIORITY, registerAction } from "./actions";
import { isSmoker, smokeClock, smokingPose } from "../npc/smoking";
import { cueHand } from "../hands/cue";
import { dist2 } from "../sim/dist";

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
const NEVER_SMOKE = new Set<Role>(["police", "patrol", "bouncer", "instructor", "liftop"]);
const ASK_CD = 240;

export interface BumDeps {
  world: World;
  npcs: NpcSystem;
}

export class Bum {
  private ids = new WeakMap<Body, number>();
  private nextId = 1;
  private seenSeq = 0;
  private asked: Body | null = null;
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
      priority: PRIORITY.talk + 5,
      // the same person is there to talk to, and the prompt already showing would keep E
      beats: ["talk"],
      focus: "mobile",
      label: (s) => {
        const c = s.carry;
        if (c?.smoke || (c?.cigs ?? 0) > 0) return null;
        const n = near(s);
        return n && this.smokingNow(n.body) ? "Bum a cigarette" : null;
      },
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
        return a ? Math.max(0.95, aimAt(s.player.x, s.player.z, s.player.yaw, a.x, a.z)) : 0;
      },
      at: () => (this.asker ? { x: this.asker.b.x, y: this.asker.b.y, z: this.asker.b.z } : null),
    });
  }

  idOf(b: Body): number {
    let id = this.ids.get(b);
    if (!id) this.ids.set(b, (id = this.nextId++));
    return id;
  }

  private atBar(x: number, z: number, r = 18): boolean {
    for (const v of this.o.world.features.venues) if ((v.kind === "bar" || v.kind === "club") && dist2(v.door[0] - x, v.door[1] - z) < r) return true;
    return false;
  }

  smoker(b: Body): boolean {
    if (!b.role || NEVER_SMOKE.has(b.role) || b.kind === "kid" || !ASKABLE.has(b.role)) return false;
    return isSmoker(b);
  }

  smokingNow(b: Body): boolean {
    return this.smoker(b) && smokingPose(b, smokeClock.t) > 0;
  }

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
    if (!this.o.npcs.bodies.includes(a.b) || dist2(a.b.x - s.player.x, a.b.z - s.player.z) > 4.5) return null;
    return a.b;
  }

  private say(b: Body, text: string): void {
    const role = b.role ?? "local";
    const who = ROLE_LABEL[role].charAt(0).toUpperCase() + ROLE_LABEL[role].slice(1);
    this.o.npcs.bubbles.say(text, this.v.set(b.x, b.y + b.h + 0.25, b.z), { who });
  }

  npcAsksPlayer(s: SimState, force = false): boolean {
    const p = s.player;
    const c = s.carry;
    if (!c?.smoke || c.cigs <= 0 || s.interior || p.mode !== "walk" || (!force && !this.atBar(p.x, p.z, 20))) return false;
    let best: Body | null = null,
      bd = 4;
    for (const b of this.o.npcs.bodies) {
      if (!b.role || !ASKABLE.has(b.role) || NEVER_SMOKE.has(b.role) || b.kind === "kid" || b.fight || !b.holdTalk) continue;
      const d = dist2(b.x - p.x, b.z - p.z);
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

  update(dt: number, s: SimState, paused: boolean): void {
    const b = s.carry?.bum;
    if (b && b.seq !== this.seenSeq) {
      if (this.asked && b.line) this.say(this.asked, b.line);
      if (this.asked && b.ok) cueHand({ kind: "take", item: "cig", body: this.asked, pocket: !s.carry?.smoke });
      this.seenSeq = b.seq;
    }
    if (paused) return;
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

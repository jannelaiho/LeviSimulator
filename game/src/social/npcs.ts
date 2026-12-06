/**
 * (social) More than one line with an NPC. Tap E = talk (now with context small talk: weather, time of day, where
 * they're from, tonight's happening); Hold E on the same "Talk to …" prompt = a short menu (the venue / police-card
 * menu, so it works on touch too):
 *   Come for a drink? / Ski together? / Sauna?   they may tag along (MAX_FOLLOWERS): outdoors for a few minutes, then
 *                                                an excuse; into a venue with you (a drink together, out again after)
 *   Give them your drink / a cigarette            reactions + rapport (kids never get alcohol or smokes; poliisi refuse)
 *   Ask the way…                                  a direction line, sometimes they walk you there
 * Companions join your conga more readily (src/npc/pedestrians.ts keen ×4), cheer at karaoke, back you up (a line)
 * or flee when a fight starts. Each client simulates its own crowd: companions are local to your screen.
 *
 * No edits to src/player/actions.ts: the built-in "talk" action is decorated (hold / holdLabel / run wrapper).
 */
import * as THREE from "three";
import type { Command, SimState } from "../sim";
import { hourOfDay, day } from "../sim";
import type { World } from "../types";
import type { NpcSystem } from "../npc";
import type { Body } from "../npc/common";
import type { Ped, Pedestrians } from "../npc/pedestrians";
import { roleName, ROLE_LABEL, type Role } from "../npc/talk";
import type { EventSystem } from "../events";
import type { InteriorSystem } from "../interiors";
import type { Choice, ChoiceWheel } from "../ui/choiceWheel";
import { shortLabel } from "../ui/choiceLayout";
import { mmToClock } from "../events/schedule";
import { wxReport } from "../weather/report";
import { actionById } from "../player/actions";
import { seatUse } from "../world/seats"; // (freeze)
import { subtitles, type Sub } from "../ui/subtitles";
import { wantedStars } from "../sim/wanted";
import {
  ACCEPT,
  AFTER_VENUE_S,
  BACK_UP,
  CHEER,
  CONGA,
  CROWDED,
  EXCUSES,
  FLEE,
  FOLLOW_MAX_S,
  FOLLOW_MIN_S,
  GIVE_CIG,
  GIVE_DRINK,
  KIPPIS,
  LEAD_DONE,
  LEAD_START,
  MAX_FOLLOWERS,
  ON_DUTY_NO,
  REFUSE,
  WITH_FRIENDS,
  direction,
  inviteChance,
  invitesFor,
  isPerson,
  leadChance,
  pickR,
  rapportAfter,
  smallTalk,
  wayLine,
  type InviteKind,
} from "./rules";
import { isAlcohol, takeFrom } from "./give";
import { cueHand } from "../hands/cue";
import { drinkName } from "../sim";

export interface NpcSocialDeps {
  world: World;
  npcs: NpcSystem;
  events: EventSystem;
  interiors: InteriorSystem;
  getState: () => SimState;
  /** the choice wheel (src/ui/choiceWheel.ts) */
  choice: ChoiceWheel;
  commands: Command[];
  /** (bum) src/player/bum.ts: ask this person for a cigarette */
  bum?: { bumFrom(b: Body, s: SimState, commands: Command[]): boolean } | null;
}

interface Follower {
  p: Ped;
  kind: InviteKind | "lead";
  /** clock time it makes its excuse */
  until: number;
  lead?: { x: number; z: number; name: string };
  lineT: number;
  /** reacted to the current fight */
  fought?: boolean;
}
interface Inside {
  who: { look: Ped["look"]; role: Role | null; drunk: number; h: number; seed: number };
  kind: InviteKind;
  label: string;
}

const STAFF = new Set(["bouncer", "bartender", "liftop", "instructor", "patrol"]);
const cap = (t: string) => t.charAt(0).toUpperCase() + t.slice(1);

export class NpcSocial {
  readonly followers: Follower[] = [];
  /** companions who went into the venue with you */
  readonly inside: Inside[] = [];
  private rapport = new WeakMap<Body, number>();
  private refused = new WeakMap<Body, number>();
  private said = new WeakMap<Body, string>();
  private t = 0;
  private rng = mulberry(Date.now() >>> 0);
  /** tests: force every roll (0 = always yes, 0.999 = always no); null = random */
  force: number | null = null;
  /** tests: last lines said (plain) */
  readonly log: string[] = [];
  private lastIntox = 0;
  private kippisT = -1e9;
  private wasInside = "";
  private enteredAt: { x: number; z: number } | null = null;
  private fightT = -1e9;
  private cheerT = 0;
  private subs: Sub[] = [];
  private menuFor: Body | null = null;

  constructor(private d: NpcSocialDeps) {
    const talk = actionById("talk");
    if (talk) {
      const run0 = talk.run.bind(talk);
      talk.run = (s, c) => (this.talkRun(s) ? true : run0(s, c));
      talk.holdLabel = (s) => this.holdLabel(s);
      talk.hold = (s) => void this.openFor(s);
    }
  }

  private get peds(): Pedestrians {
    return (this.d.npcs as unknown as { peds: Pedestrians }).peds;
  }
  private roll(): number {
    return this.force ?? this.rng();
  }
  private target(s: SimState): { body: Body; role: Role; label: string } | null {
    const p = s.player;
    if (s.interior || (p.mode !== "walk" && p.mode !== "ski")) return null;
    const n = this.d.npcs.talkTarget(p.x, p.z, p.yaw);
    return n && isPerson(n.role) ? n : null;
  }

  // ------------------------------------------------------------------ talking

  private say(b: Body, text: string, who?: string): void {
    const pos = new THREE.Vector3(b.x, b.y + b.h + 0.25, b.z);
    this.d.npcs.bubbles.say(text, pos, { who: who ?? roleName(b.role) ?? "Someone", follow: () => pos.set(b.x, b.y + b.h + 0.25, b.z) });
    this.log.push(text);
    if (this.log.length > 40) this.log.shift();
  }
  /** indoors: a subtitle line from a companion (their figure stays outside the room's crowd) */
  private sayInside(text: string, who: string): void {
    const sub = subtitles.offer(text, who, 2, 4);
    if (sub) this.subs.push(sub);
    this.log.push(text);
  }

  /** Tap E: sometimes a context line instead of the role's stock line (null-ish → the old talk). */
  private talkRun(s: SimState): boolean {
    const n = this.target(s);
    if (!n) return false;
    const b = n.body;
    this.rapport.set(b, rapportAfter(this.rapport.get(b) ?? 0, "talk"));
    if ((this.force === null ? this.rng() : 0) > 0.45) return false; // tests (force set): always the context line
    const w = safeWx();
    const line = smallTalk({
      role: n.role,
      hour: hourOfDay(s),
      tempC: w?.tempC ?? null,
      wxName: w?.event?.name ?? null,
      next: this.nextHappening(s),
      roll: this.rng(),
      roll2: hashBody(b),
    });
    if (!line || line === this.said.get(b)) return false;
    this.said.set(b, line);
    b.onTalk?.(s.player.x, s.player.z);
    this.say(b, line);
    return true;
  }

  private nextHappening(s: SimState): string | null {
    try {
      const plan = this.d.events.rules.plan(day(s));
      const now = s.time;
      const h = plan.filter((q) => !q.surprise && q.end > now && q.start < now + 12 * 60).sort((a, b) => a.start - b.start)[0];
      if (!h) return null;
      return h.start <= now ? `${h.title} is on right now` : `${h.title} at ${mmToClock(h.start % 1440)}`;
    } catch {
      return null;
    }
  }

  private holdLabel(s: SimState): string | null {
    const n = this.target(s);
    if (!n) return null;
    if (this.onChair(n.body)) return null; // (freeze) Hold E at a terrace chair someone sits on takes the chair (src/player/sit.ts)
    return this.isFollower(n.body) ? "say goodbye · give" : n.role === "kid" ? "ask the way" : "invite · give · ask the way";
  }

  /** (freeze) seated on a terrace chair (a "w:chair:…" slot): Hold E there is the chair pick-up, not this menu */
  private onChair(b: Body): boolean {
    for (const [k, c] of seatUse.claims) if (c.who === b && c.hard && k.startsWith("w:chair")) return true;
    return false;
  }

  private isFollower(b: Body): Follower | undefined {
    return this.followers.find((f) => f.p === b);
  }

  /** Hold E: the menu for the NPC in front of you. */
  openFor(s: SimState): boolean {
    const n = this.target(s);
    if (!n) return false;
    const b = n.body,
      role = n.role;
    const entries: Choice[] = [];
    const fol = this.isFollower(b);
    if (fol) entries.push({ id: "soc:bye", label: '"See you later!"', sub: "let them go" });
    else {
      const lab: Record<InviteKind, string> = { drink: '"Come for a drink?"', slopes: '"Ski together?"', sauna: '"Sauna?"' };
      for (const k of invitesFor(role, hourOfDay(s))) entries.push({ id: `soc:inv:${k}`, label: lab[k], sub: "invite" });
    }
    const c = s.carry;
    if (c?.hand && c.hand.sips > 0 && !(role === "kid" && isAlcohol(c.hand.item))) {
      const full = `Give them your ${drinkName(c.hand.item)}`;
      entries.push({ id: "soc:give:drink", label: "Give your drink", full, sub: shortLabel(drinkName(c.hand.item)) });
    }
    if ((c?.cigs ?? 0) > 0 && role !== "kid") entries.push({ id: "soc:give:cig", label: "Offer a cigarette" });
    else if (role !== "kid" && this.d.bum && !fol) entries.push({ id: "soc:bum", label: "Bum a cigarette" }); // (bum)
    entries.push({ id: "soc:way", label: "Ask the way" });
    entries.push({ id: "soc:chat", label: "Just chat" });
    this.menuFor = b;
    this.d.choice.open({
      title: cap(ROLE_LABEL[role]),
      line: `The ${ROLE_LABEL[role]} looks at you, waiting.`,
      choices: entries,
      onPick: (e) => this.pick(e.id),
    });
    return true;
  }

  /** A menu pick (also callable from tests: pick("soc:inv:drink")). */
  pick(id: string, body?: Body): void {
    const s = this.d.getState();
    const b = body ?? this.menuFor;
    if (!b) return this.d.choice.close();
    if (id === "soc:way") return this.openWay(s, b);
    this.d.choice.close();
    this.menuFor = null;
    const role = (b.role ?? "tourist") as string;
    if (id.startsWith("soc:inv:")) this.invite(s, b, id.slice(8) as InviteKind);
    else if (id === "soc:give:drink") this.giveDrink(s, b);
    else if (id === "soc:give:cig") this.giveCig(s, b);
    else if (id === "soc:bum")
      this.d.bum?.bumFrom(b, s, this.d.commands); // (bum) their answer comes as the person's subtitle
    else if (id === "soc:bye") {
      const f = this.isFollower(b);
      if (f) this.drop(f, "See you around! Kiitos!");
    } else if (id.startsWith("soc:way:")) this.way(s, b, Number(id.slice(8)));
    else if (id === "soc:chat") {
      const w = safeWx();
      this.say(
        b,
        smallTalk({
          role,
          hour: hourOfDay(s),
          tempC: w?.tempC ?? null,
          wxName: w?.event?.name ?? null,
          next: this.nextHappening(s),
          roll: this.rng(),
          roll2: this.rng(),
        }) ?? "Nice day. Well. A day.",
      );
    }
  }

  // ------------------------------------------------------------------ invites

  invite(s: SimState, b: Body, kind: InviteKind): boolean {
    const role = (b.role ?? "") as string;
    if (ON_DUTY_NO[role]) {
      this.say(b, ON_DUTY_NO[role]);
      return false;
    }
    if (this.followers.length >= MAX_FOLLOWERS) {
      this.say(b, CROWDED);
      return false;
    }
    const chance = inviteChance({
      role,
      kind,
      hour: hourOfDay(s),
      intox: s.stats.intox,
      dignity: s.brawl?.dignity ?? 100,
      stars: wantedStars(s),
      rapport: this.rapport.get(b) ?? 0,
      refusedRecently: this.t - (this.refused.get(b) ?? -1e9) < 60,
    });
    if (this.roll() >= chance) {
      this.refused.set(b, this.t);
      this.say(b, pickR(REFUSE[kind], this.rng()));
      return false;
    }
    const p = this.peds.socialClaim(b);
    if (!p) {
      this.say(b, pickR(WITH_FRIENDS, this.rng()));
      return false;
    }
    this.followers.push({ p, kind, until: this.t + FOLLOW_MIN_S + this.rng() * (FOLLOW_MAX_S - FOLLOW_MIN_S), lineT: this.t + 25 });
    this.say(b, pickR(ACCEPT[kind], this.rng()));
    s.stats.fun += 1;
    return true;
  }

  private drop(f: Follower, line: string | null, door?: { x: number; z: number } | null): void {
    const i = this.followers.indexOf(f);
    if (i >= 0) this.followers.splice(i, 1);
    if (line) this.say(f.p, line);
    if (f.p.soc) this.peds.socialRelease(f.p, door);
  }

  // ------------------------------------------------------------------ giving to NPCs

  giveDrink(s: SimState, b: Body): boolean {
    const role = (b.role ?? "") as string;
    const h = s.carry?.hand;
    if (!h || h.sips <= 0) return false;
    if (role === "kid" && isAlcohol(h.item)) return false; // never offered; never works
    if (role === "police") return (this.say(b, GIVE_DRINK.police), false);
    if (STAFF.has(role) && isAlcohol(h.item)) return (this.say(b, GIVE_DRINK.staff), false);
    if (!takeFrom(s, { kind: "drink", item: h.item, n: 1 })) return false;
    cueHand({ kind: "give", item: h.item, body: b, carried: true });
    this.rapport.set(b, rapportAfter(this.rapport.get(b) ?? 0, "drink"));
    s.stats.fun += 2;
    this.say(b, pickR(GIVE_DRINK.ok, this.rng()));
    if (b.drunk !== undefined && isAlcohol(h.item)) b.drunk = Math.min(1, (b.drunk ?? 0) + 0.15);
    return true;
  }

  giveCig(s: SimState, b: Body): boolean {
    const role = (b.role ?? "") as string;
    if (role === "kid" || (s.carry?.cigs ?? 0) < 1) return false;
    if (role === "police") return (this.say(b, GIVE_CIG.police), false);
    // some people just don't smoke (deterministic per person)
    if (hashBody(b) < 0.3) return (this.say(b, pickR(GIVE_CIG.quit, this.rng())), false);
    this.d.commands.push({ type: "carry", cmd: { a: "giveCig" } }); // (bum) sim/bum.ts: one fewer, the smoking-area friendship
    cueHand({ kind: "give", item: "cig", body: b });
    this.rapport.set(b, rapportAfter(this.rapport.get(b) ?? 0, "cig"));
    this.say(b, pickR(GIVE_CIG.ok, this.rng()));
    return true;
  }

  // ------------------------------------------------------------------ directions

  private wayList(s: SimState): { name: string; x: number; z: number; d: number }[] {
    const p = s.player;
    const seen = new Set<string>();
    return this.d.world.features.venues
      .map((v) => ({ name: v.name, x: v.door[0], z: v.door[1], d: Math.hypot(v.door[0] - p.x, v.door[1] - p.z) }))
      .filter((v) => v.d > 25 && v.d < 2500 && !/^(bar|club|restaurant|cafe|shop|hotel)$/i.test(v.name))
      .sort((a, b) => a.d - b.d)
      .filter((v) => (seen.has(v.name) ? false : (seen.add(v.name), true)))
      .slice(0, 5);
  }
  private openWay(s: SimState, b: Body): void {
    const list = this.wayList(s);
    const entries: Choice[] = list.map((v, i) => ({
      id: `soc:way:${i}`,
      label: shortLabel(v.name),
      full: `The way to ${v.name}?`,
      sub: v.d < 1000 ? `${Math.round(v.d / 10) * 10} m` : `${(v.d / 1000).toFixed(1)} km`,
    }));
    this.d.choice.open({
      title: cap(ROLE_LABEL[(b.role ?? "tourist") as Role]),
      key: "soc:way",
      line: '"Where do you want to go?"',
      choices: entries,
      idle: "Ask the way",
      onPick: (e) => this.pick(e.id, b),
      // back to what else you could say to them
      // (they may have walked on: then there is nobody to go back to)
      onBack: () => {
        if (!this.openFor(this.d.getState())) this.d.choice.close();
      },
    });
    this.menuFor = b;
  }
  way(s: SimState, b: Body, i: number): void {
    const v = this.wayList(s)[i];
    if (!v) return;
    const role = (b.role ?? "tourist") as string;
    const dir = direction(b.x, b.z, v.x, v.z);
    if (!this.isFollower(b) && this.followers.length < MAX_FOLLOWERS && this.roll() < leadChance(role, dir.d)) {
      const p = this.peds.socialClaim(b);
      if (p) {
        this.followers.push({ p, kind: "lead", until: this.t + 240, lead: { x: v.x, z: v.z, name: v.name }, lineT: this.t + 1e9 });
        this.say(b, pickR(LEAD_START, this.rng()));
        return;
      }
    }
    this.say(b, wayLine(v.name, dir, role, this.rng()));
  }

  // ------------------------------------------------------------------ per frame

  update(dt: number, s: SimState, paused: boolean): void {
    for (let i = this.subs.length - 1; i >= 0; i--) {
      const u = this.subs[i];
      u.ttl -= dt;
      u.el.style.opacity = String(Math.min(1, u.ttl * 2.5));
      if (u.ttl <= 0) {
        subtitles.drop(u);
        this.subs.splice(i, 1);
      }
    }
    if (paused) return;
    this.t += dt;
    const p = s.player;
    const inside = s.interior?.id ?? (p.mode === "inside" ? (p.venueId ?? "in") : "");
    // went in through a door: companions near you come in too
    if (inside && !this.wasInside) {
      const door = this.enteredAt ?? { x: p.x, z: p.z };
      for (const f of this.followers.slice()) {
        const d = Math.hypot(f.p.x - door.x, f.p.z - door.z);
        if (d < 30 && f.kind !== "lead") {
          this.inside.push({
            who: { look: f.p.look, role: f.p.role, drunk: f.p.drunk ?? 0, h: f.p.h, seed: f.p.seed },
            kind: f.kind as InviteKind,
            label: roleName(f.p.role) ?? "Friend",
          });
          this.peds.socialVanish(f.p);
          this.followers.splice(this.followers.indexOf(f), 1);
        } else this.drop(f, null);
      }
      this.lastIntox = s.stats.intox;
      if (this.inside.length)
        this.sayInside(pickR(["Nice place! First round's on you.", "Ooh, warm. I can feel my face again."], this.rng()), this.inside[0].label);
    }
    // came out: they step out after you and stay a little longer
    if (!inside && this.wasInside && this.inside.length) {
      for (const c of this.inside.splice(0)) {
        const q = this.peds.socialRevive(p.x + (this.rng() - 0.5) * 1.5, p.z + (this.rng() - 0.5) * 1.5, c.who);
        if (q) this.followers.push({ p: q, kind: c.kind, until: this.t + AFTER_VENUE_S, lineT: this.t + 20 });
      }
    }
    this.wasInside = inside;
    if (!inside) this.enteredAt = { x: p.x, z: p.z };
    if (inside) return this.updateInside(s);

    const fx = -Math.sin(p.yaw),
      fz = -Math.cos(p.yaw);
    const fighting = (s.brawl?.downT ?? 0) > 0 || !!s.brawl?.swing || this.d.npcs.angryCount > 0;
    if (fighting) this.fightT = this.t;
    const karaoke = this.d.events.karaoke.active;
    let k = 0;
    for (const f of this.followers.slice()) {
      const q = f.p;
      if (!q.active || q.fight) {
        this.drop(f, null);
        continue;
      }
      if (q.conga) {
        // joined your conga line (pedestrians recruit)
        q.soc = null;
        this.followers.splice(this.followers.indexOf(f), 1);
        this.say(q, pickR(CONGA, this.rng()));
        continue;
      }
      const dPl = Math.hypot(q.x - p.x, q.z - p.z);
      if (dPl > 70 || p.mode === "lift" || p.mode === "drive") {
        // lost you (lift, taxi, skiing off)
        this.drop(f, dPl < 25 ? (p.mode === "lift" ? "See you at the top! (I'm not going up there.)" : "I'll… catch up. Moi!") : null);
        continue;
      }
      if (f.lead) {
        const dd = Math.hypot(f.lead.x - q.x, f.lead.z - q.z);
        if (dd < 4 || this.t > f.until) {
          this.drop(f, dd < 4 ? pickR(LEAD_DONE, this.rng()) : "Hmm. It was here last winter. Good luck!");
          continue;
        }
        const wait = dPl > 7;
        q.soc = { x: f.lead.x, z: f.lead.z, spd: wait ? 0 : 1.5, face: wait };
        continue;
      }
      if (this.t > f.until) {
        this.drop(f, pickR(EXCUSES, this.rng()));
        continue;
      }
      if (this.t - this.fightT > 10) f.fought = false;
      if (!f.fought && this.t - this.fightT < 0.5 && dPl < 25) {
        f.fought = true;
        if (this.roll() < (q.role === "drunk" || q.role === "partier" ? 0.5 : 0.15))
          this.say(q, pickR(BACK_UP, this.rng())); // stays: verbal back-up only (no ally notion in the brawl yet)
        else {
          this.drop(f, pickR(FLEE, this.rng()));
          continue;
        }
      }
      if (karaoke && this.t > this.cheerT && dPl < 30) {
        this.cheerT = this.t + 6 + this.rng() * 5;
        this.say(q, pickR(CHEER, this.rng()));
      }
      // walk beside / behind you
      const side = k % 2 === 0 ? 1 : -1,
        back = 1.4 + Math.floor(k / 2) * 0.9;
      const tx = p.x - fx * back + fz * side * 0.9,
        tz = p.z - fz * back - fx * side * 0.9;
      const dt2 = Math.hypot(tx - q.x, tz - q.z);
      const spd = dt2 < 0.4 ? 0 : Math.min(4.2, Math.max(1.2, p.speed + 0.4, dt2 * 0.9));
      q.soc = { x: tx, z: tz, spd, face: true };
      if (f.lineT && this.t > f.lineT && dPl < 6) {
        f.lineT = this.t + 40 + this.rng() * 40;
        const w = safeWx();
        const l = smallTalk({
          role: q.role ?? "tourist",
          hour: hourOfDay(s),
          tempC: w?.tempC ?? null,
          wxName: w?.event?.name ?? null,
          next: this.nextHappening(s),
          roll: this.rng(),
          roll2: this.rng(),
        });
        if (l) this.say(q, l);
      }
      k++;
    }
  }

  private updateInside(s: SimState): void {
    if (!this.inside.length) return;
    const up = s.stats.intox - this.lastIntox;
    this.lastIntox = s.stats.intox;
    // you had a drink: they have one with you
    if (up >= 3 && this.t - this.kippisT > 20) {
      this.kippisT = this.t;
      const c = this.inside[Math.floor(this.rng() * this.inside.length)];
      this.sayInside(pickR(KIPPIS, this.rng()), c.label);
      s.stats.fun += 1;
    }
    if (this.d.events.karaoke.active && this.t > this.cheerT) {
      this.cheerT = this.t + 7 + this.rng() * 5;
      this.sayInside(pickR(CHEER, this.rng()), this.inside[0].label);
    }
  }

  /** debug / tests */
  debug(): unknown {
    return {
      followers: this.followers.map((f) => ({
        role: f.p.role,
        kind: f.kind,
        x: +f.p.x.toFixed(1),
        z: +f.p.z.toFixed(1),
        left: Math.round(f.until - this.t),
        active: f.p.active,
      })),
      inside: this.inside.map((c) => c.label),
      t: +this.t.toFixed(1),
      log: this.log.slice(-6),
    };
  }
  /** tests: make followers leave now */
  expireAll(): void {
    for (const f of this.followers) f.until = this.t - 1;
  }
}

function safeWx(): ReturnType<typeof wxReport> | null {
  try {
    return wxReport();
  } catch {
    return null;
  }
}
function hashBody(b: Body): number {
  const v = Math.sin((b as { seed?: number }).seed ?? b.x * 12.9898 + b.z * 78.233) * 43758.5453;
  return v - Math.floor(v);
}
function mulberry(a: number): () => number {
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

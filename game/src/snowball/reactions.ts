/**
 * (snowball) How the village takes a snowball: kids and tourists laugh and throw a few back (badly), locals
 * grumble, skiers wobble (and fall to a head shot or at speed), bouncers warn you and then come for you,
 * bartenders shut the terrace bar to you for a while, the poliisi count it as a (small) offence, reindeer and
 * other animals startle. Never a brawl over one snowball by itself.
 */
import type { Body, NpcSystem } from "../npc";
import type { Command, SimState } from "../sim";
import { brawlState } from "../sim/brawl";
import { Rng } from "../npc/rng";
import type { World } from "../types";
import type { AttackMod } from "../combat/weapons";

const LAUGH = ["Hah! Lumisota!", "Oh, it's ON!", "You missed! …no you didn't.", "Snowball fight!", "Hihihi!", "Revenge!", "Got me!"];
const KID = ["LUMISOTAA!", "Hahaha! Again!", "You can't catch me!", "My turn!", "Äiti, look!"];
const GRUMBLE = ["Hmph.", "Perkele, tourists…", "Very funny.", "Kids these days. And you're not even a kid.", "*brushes snow off, slowly*", "No."];
const SKIER = ["Whoa— whoa!", "Hey! I'm skiing here!", "Not cool!", "Aaah!"];
const BOUNCER_WARN = ["Not on my terrace.", "One more and you're in the snowbank.", "Do that again. I dare you.", "Cute. Now stop."];
const BOUNCER_MAD = ["That's it.", "OK. Outside. More outside.", "You're done here."];
const BARTENDER = ["Hey! No terrace service for you!", "You're off my terrace list. Go cool down.", "Ei! Terassi on kiinni sulta!"];
const POLICE = ["Poliisi. Did you just…?", "Snow. On a uniform. Really.", "That's going in the report.", "Hei! Lopeta."];
const POLICE_CAR = ["My windscreen!", "Hei! The car!", "Who threw that?!"];

/** an NPC throwing snowballs back at the player for a bit */
interface Thrower {
  b: Body;
  left: number;
  next: number;
  /** stop if they're this far from us */
  range: number;
}

export interface ReactOptions {
  world: World;
  npcs: NpcSystem;
  commands: Command[];
  getState: () => SimState;
  /** an NPC throws a snowball at (tx, ty, tz) from body b, missing by `err` (m) */
  throwFrom: (b: Body, tx: number, ty: number, tz: number, err: number) => void;
  toast: (text: string, kind?: "info" | "good" | "bad" | "drunk") => void;
}

export class Reactions {
  private rng = new Rng(9182);
  private throwers: Thrower[] = [];
  /** recently hit bodies (no repeat lines within a few s) */
  private seen = new WeakMap<Body, { n: number; t: number }>();
  private time = 0;
  private bouncerHits = 0;
  private bouncerT = -1e9;
  /** test counters per reaction */
  readonly stats: Record<string, number> = {};

  constructor(private o: ReactOptions) {}

  private count(k: string): void {
    this.stats[k] = (this.stats[k] ?? 0) + 1;
  }

  private say(b: Body, lines: readonly string[], p = 1): void {
    if (this.rng.chance(p)) this.o.npcs.say(this.rng.pick(lines), b.x, b.y + b.h + 0.3, b.z);
  }

  /** a gentle flinch / stagger that ends in nothing (no fight, no running off) */
  private flinch(b: Body, fx: number, fz: number, k: number): void {
    this.o.npcs.bump(b, fx * k, fz * k);
    if (b.fight) b.fight.after = null;
  }

  private heat(amount: number, reason: string): void {
    this.o.commands.push({ type: "crime", cmd: { a: "heat", amount, reason } });
  }

  /**
   * A snowball hit NPC body b. mine = the local player threw it (heat, bans, throw-backs are ours); fx/fz =
   * flight direction; big = a packed big one.
   */
  hit(b: Body, head: boolean, fx: number, fz: number, mine: boolean, big: boolean): void {
    const s = this.o.getState();
    const rec = this.seen.get(b);
    const again = !!rec && this.time - rec.t < 30;
    this.seen.set(b, { n: (rec?.n ?? 0) + 1, t: this.time });
    const kind = b.kind ?? "person",
      role = b.role;
    const push = big ? 1.6 : 0.9;
    // animals: startle (reindeer bolt; bears / moose / forest animals have their own reactions)
    if (kind === "deer") {
      this.o.npcs.bump(b, fx * push, fz * push); // reindeer bolt after the jolt
      this.count("animal");
      return;
    }
    if (kind === "bear" || kind === "moose" || kind === "wild" || b.react) {
      const mod: AttackMod = { range: 0, dmg: 0.05, push: 0.3, burst: "" };
      this.o.npcs.hitBody(b, fx, fz, mod);
      this.count("animal");
      return;
    }
    // ski patrol / poliisi
    if (role === "police" || this.o.npcs.police.isOfficer(b)) {
      this.flinch(b, fx, fz, push);
      this.say(b, POLICE, 0.9);
      if (mine) this.heat(head ? 7 : 5, "throwing snowballs at the poliisi");
      this.count("police");
      return;
    }
    if (kind === "patrol") {
      this.flinch(b, fx, fz, push);
      this.say(b, ["Ski patrol. Knock it off.", "Seriously?"], 0.8);
      if (mine) this.heat(2, "snowballing the ski patrol");
      this.count("patrol");
      return;
    }
    if (kind === "bouncer") {
      this.count("bouncer");
      if (!mine) return this.say(b, BOUNCER_WARN, 0.6);
      if (this.time - this.bouncerT > 60) this.bouncerHits = 0;
      this.bouncerT = this.time;
      this.bouncerHits++;
      if (this.bouncerHits >= 2 || big) {
        this.o.npcs.provoke(b, this.rng.pick(BOUNCER_MAD), 1);
        this.heat(4, "snowballing a bouncer");
      } else this.say(b, BOUNCER_WARN);
      return;
    }
    if (role === "bartender") {
      this.flinch(b, fx, fz, push * 0.6);
      this.say(b, BARTENDER);
      this.count("bartender");
      if (mine) {
        // a short ban from that bar's terrace (the same ban list a bar fight uses, just much shorter)
        const v = this.o.world.venueNear(b.x, b.z, 30);
        if (v) {
          const bans = brawlState(s).bans;
          const was = (bans[v.id] ?? 0) > s.time;
          bans[v.id] = Math.max(bans[v.id] ?? 0, s.time + 30);
          if (!was) this.o.toast(`The bartender at ${v.name} points at you, then at the street. No terrace service for half an hour.`, "bad");
        }
      }
      return;
    }
    // skiers on the move: a wobble; a head shot or real speed puts them down
    if (role === "skier" || role === "boarder" || role === "instructor") {
      const moving = ((b as Body & { v?: number }).v ?? 0) > 6; // (skiers carry their speed in v)
      if (head || moving || big) {
        const mod: AttackMod = { range: 0, dmg: 0.4, push: big ? 6 : 4.5, burst: "" };
        const r = this.o.npcs.hitBody(b, fx, fz, mod);
        if (b.fight) b.fight.after = null;
        this.count(r.knockedDown ? "skierDown" : "skier");
      } else {
        this.flinch(b, fx, fz, push);
        this.count("skier");
      }
      this.say(b, SKIER, 0.7);
      return;
    }
    // kids, tourists, party people: they laugh and throw back
    const playful = kind === "kid" || role === "kid" || role === "tourist" || role === "partier" || role === "drunk";
    if (playful) {
      // a big packed one on a drunk tourist sits them down
      if (big && (b.drunk ?? 0) > 0.5) {
        const r = this.o.npcs.hitBody(b, fx, fz, { range: 0, dmg: 3, push: 6, burst: "" });
        if (b.fight) b.fight.after = null;
        this.count(r.knockedDown ? "drunkDown" : "playful");
        return;
      }
      this.flinch(b, fx, fz, push * 0.7);
      this.say(b, kind === "kid" ? KID : LAUGH, 0.85);
      this.count("playful");
      if (mine && !this.throwers.some((t) => t.b === b) && this.throwers.length < 4) {
        const n = again ? 1 + this.rng.int(2) : 1 + this.rng.int(3);
        this.throwers.push({ b, left: n, next: 0.9 + this.rng.next() * 0.8, range: 30 });
      }
      return;
    }
    // locals & everyone else: a grumble
    this.flinch(b, fx, fz, push * 0.8);
    this.say(b, GRUMBLE, 0.8);
    this.count("grumble");
    if (big && head && (b.drunk ?? 0) > 0.6) this.o.npcs.hitBody(b, fx, fz, { range: 0, dmg: 3, push: 5, burst: "" });
  }

  /** a snowball on a poliisi van */
  policeCar(x: number, y: number, z: number, mine: boolean): void {
    if (!mine) return;
    this.o.npcs.say(this.rng.pick(POLICE_CAR), x, y + 1.6, z);
    this.heat(9, "a snowball on a poliisi windscreen");
    this.count("policeCar");
  }

  /** NPCs throwing back (a couple each, imperfect aim) */
  update(dt: number, px: number, py: number, pz: number, canHit: boolean): void {
    this.time += dt;
    for (let i = this.throwers.length - 1; i >= 0; i--) {
      const t = this.throwers[i];
      const b = t.b;
      const d = Math.hypot(b.x - px, b.z - pz);
      const alive = this.o.npcs.bodies.includes(b) && !(b.fight && b.fight.mode !== "stagger");
      if (!alive || d > t.range || t.left <= 0 || !canHit) {
        this.throwers.splice(i, 1);
        continue;
      }
      t.next -= dt;
      if (t.next > 0 || (b.fight && b.fight.mode === "stagger")) continue;
      // face us, wind up, throw: a miss by 0.4 .. 2.5 m (kids worse)
      b.yaw = Math.atan2(-(px - b.x), -(pz - b.z));
      const err = (b.kind === "kid" ? 0.9 : 0.5) + this.rng.next() * 1.6 + d * 0.04;
      this.o.throwFrom(b, px, py + 1.2, pz, this.rng.chance(0.3) ? 0.15 : err);
      this.count("throwback");
      t.left--;
      t.next = 1.4 + this.rng.next() * 1.6;
    }
  }

  get throwing(): number {
    return this.throwers.length;
  }
}

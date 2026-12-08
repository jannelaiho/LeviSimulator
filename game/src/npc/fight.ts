/**
 * Brawling. The player's punches/shoves are resolved here against NPC bodies; victims
 * stagger back, get knocked down (src/npc/ragdoll.ts falls), get up, then fight back, flee, or call their friends. Bouncers and
 * ski patrol step in; reindeer charge. While body.fight is set the owning subsystem skips its own
 * movement and renders fightPose() instead.
 */
import { roleName } from "./talk"; // (subtitles)
import * as THREE from "three";
import { drunkOverlay, stridePhase, walkPose } from "./anim";
import { FallAnim, groundNormal, type FallInput } from "./ragdoll";
import type { Body, Ctx, FightMode, FightState } from "./common";
import { resetPose, type Pose } from "./rig";
import { angDiff, Rng } from "./rng";
import { OUT as WALL, slideMove, wallsOf, type WallMem, type WallWorld } from "./walls"; // (navcol) fleeing / angry NPCs round building corners
import type { AttackMod } from "../combat/weapons";
import { MOVES, isKick, type MoveId, type Zone } from "../combat/moves"; // (fight2)
import { guardArms, movePose, reactPose } from "../combat/poses"; // (fight2)
import type { SweepHit } from "../combat/hit"; // (fight2)
import { propPhysicsRegistry } from "../world/propPhysics"; // (fight2) bodies sliding into street furniture

export type AttackKind = "punch" | "haymaker" | "shove";
export interface FightWorld extends WallWorld {
  collide(pos: THREE.Vector3, radius: number): boolean;
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  venueNear?: Ctx["world"]["venueNear"];
}
export type FightCtx = Pick<Ctx, "bodies" | "dt" | "hour" | "pmode" | "px" | "py" | "pyaw" | "pz" | "say" | "time"> & { world: FightWorld };

export interface AttackResult {
  hit: boolean;
  /** text for the impact burst */
  burst: string;
  x: number;
  y: number;
  z: number;
  knockedDown: boolean;
  victim: Body | null;
  /** (fight2) where it landed; blocked by a raised guard; it was a body already on the ground */
  zone?: Zone;
  blocked?: boolean;
  onDowned?: boolean;
}

/** (fight2) How an NPC fights: guard skill 0..1, time stretch, chance of a kick, chance of flailing past you. */
export function skillOf(b: Body): { guard: number; slow: number; kick: number; miss: number } {
  if (b.kind === "bouncer") return { guard: 0.85, slow: 1, kick: 0.1, miss: 0.05 };
  if (b.kind === "patrol") return { guard: 0.6, slow: 1, kick: 0.1, miss: 0.1 };
  const d = b.drunk ?? 0;
  if (d > 0.4) return { guard: 0.05, slow: 1.3 + d * 0.2, kick: 0.25, miss: 0.25 + d * 0.25 };
  if (b.role === "local") return { guard: 0.4, slow: 1.05, kick: 0.3, miss: 0.12 };
  if (b.kind === "kid") return { guard: 0, slow: 1.15, kick: 0.3, miss: 0.35 };
  return { guard: 0.2, slow: 1.15, kick: 0.15, miss: 0.2 };
}

/** What NPCs do to the player (main.ts turns these into sim commands). */
export interface PlayerHit {
  strength: number; // 1 = punch, 2 = big hit, 3 = thrown / headbutted
  dx: number; // push direction (unit)
  dz: number;
  by: "person" | "bouncer" | "patrol" | "deer" | "bear" | "moose"; // (bear) src/npc/bear.ts (moose) src/npc/moose.ts
  text: string;
  /** (fight2) */
  zone?: Zone;
  side?: number;
  move?: MoveId;
  breaksGuard?: boolean;
}

const AIR = new THREE.Vector3();
const NRM = new THREE.Vector3();
const CAND: { b: Body; score: number }[] = [];
const PROPS: import("../world/props").Knockable[] = []; // (fight2)
const G = 9.81;
/** seconds of a knockdown spent getting up */
const GET_UP = 1.2;
const FIN: FallInput = { vx: 0, vz: 0, air: 0, lieYaw: 0, back: true, getUp: -1, roll: true, nx: 0, ny: 1, nz: 0 };
const MISS = ["whiff…", "swoosh!", "*misses*", "air punch!"];
const ANGRY = ["Hey! HEY!", "Perkele! Come here!", "You want some, tourist?", "Oi! Not cool!", "Nyt riitti! (That's it!)"];
const FLEE = ["AAAAH!", "Help! Apua!", "Not the face!", "Poliisi! POLIISI!", "I'm just here for the skiing!"];
const DOWN = ["Ooof…", "Ugh…", "Mummo…?", "Owww…"];
const GETUP = ["…okay. Okay.", "Round two!", "I'm fine. I'm FINE."];

export class Brawl {
  private list: Body[] = [];
  private rng = new Rng(777);
  /** callbacks set by NpcSystem */
  onPlayerHit: ((h: PlayerHit) => void) | null = null;
  onBurst: ((text: string, x: number, y: number, z: number, big: boolean) => void) | null = null;
  /** a body slammed into the snow at (x, z) (powder puff) */
  onPuff: ((x: number, z: number, amount: number) => void) | null = null;
  /** legacy hook (knockout stars are gone); never called */
  onStars: ((b: Body, seconds: number) => void) | null = null;
  private heightAt: ((x: number, z: number) => number) | null = null;
  /** a launched body hit the ground (final = it stays down now) */
  onLand: ((b: Body, final: boolean) => void) | null = null;
  /** player is down / unable: NPCs stop swinging */
  playerDown = false;
  /** last time any fight happened (seconds, ctx time) */
  lastFight = -1e9;
  /** the attacker's ground velocity at the strike (src/player/brawl.ts sets it): a run-up carries into the hit */
  attackerVx = 0;
  attackerVz = 0;
  /** counters for tests (window.__levi.npcs.brawl.stats) */
  readonly stats = { hits: 0, blocked: 0, wallHits: 0, chain: 0, lastDv: 0, /** (fight2) */ guarded: 0, props: 0, npcSwings: 0, npcKicks: 0 };
  /** (fight2) the player's swing in progress (src/player/brawl.ts sets it each frame): NPCs with some skill raise a guard */
  playerSwing: { id: number; move: MoveId; t: number; hitAt: number } | null = null;
  /** (fight2) the player's guard is up (NPCs throw more kicks / wait) */
  playerGuard = false;

  get active(): number {
    return this.list.length;
  }
  /** angry NPCs (for HUD / heat) */
  get angry(): number {
    let n = 0;
    for (const b of this.list) if (b.fight && (b.fight.mode === "angry" || b.fight.mode === "charge")) n++;
    return n;
  }

  private start(b: Body, mode: FightMode, t: number): FightState {
    if (!b.fight) {
      const hp = b.kind === "bouncer" ? 7 : b.kind === "patrol" ? 5 : b.kind === "deer" ? 99 : b.kind === "kid" ? 1 : 3 - (b.drunk ?? 0) * 1.6;
      b.fight = { mode, t, hp, swing: -0.5, vx: 0, vz: 0, age: 0, after: null };
      this.list.push(b);
    }
    b.fight.mode = mode;
    b.fight.t = t;
    return b.fight;
  }

  /** How a body reacts once the stagger is over. */
  private reaction(b: Body): FightMode {
    if (b.kind === "deer") return "charge";
    if (b.kind === "bouncer" || b.kind === "patrol") return "angry";
    if (b.kind === "kid") return "flee";
    const d = b.drunk ?? 0;
    return this.rng.chance(0.55 + d * 0.3) ? "angry" : "flee";
  }

  /** Recruit friends / bouncers / ski patrol near a fight. */
  private escalate(c: FightCtx, b: Body): void {
    if (b.friends)
      for (const f of b.friends) {
        if (f === b || f.fight) continue;
        const m = this.reaction(f);
        this.start(f, m, m === "flee" ? 6 : 20);
        if (this.rng.chance(0.5)) this.say(c, f, m === "flee" ? this.rng.pick(FLEE) : this.rng.pick(ANGRY));
      }
    for (const o of c.bodies) {
      if (o.fight || (o.kind !== "bouncer" && o.kind !== "patrol")) continue;
      const d = Math.hypot(o.x - c.px, o.z - c.pz);
      if (d < (o.kind === "bouncer" ? 30 : 80)) {
        this.start(o, "angry", 25);
        this.say(c, o, o.kind === "bouncer" ? "OUT. Now." : "Ski patrol! Stop right there!");
      }
    }
  }

  private say(c: FightCtx, b: Body, text: string): void {
    c.say(text, b.x, b.y + b.h + 0.3, b.z, true, b.role === "police" ? "Poliisi" : roleName(b.role), b); // (subtitles) who
  }

  /**
   * Launch a body (hit by a car / a skier): it flies along (vx, vy, vz) m/s tumbling, lands, lies down
   * with stars for `downFor` seconds, then gets up angry or flees. Returns false if it is already flying.
   */
  launch(c: FightCtx, b: Body, vx: number, vy: number, vz: number, downFor = 5): boolean {
    if (b.react) return b.react.launch(vx, vy, vz); // (bear) own reactions, no fight state
    if (b.fight && b.fight.mode === "air") return false;
    const was = b.fight?.mode;
    const f = this.start(b, "air", downFor);
    // a real knock: carried along at most a bit slower than the hitter, only a little lift
    const hs0 = Math.hypot(vx, vz);
    // momentum: a light kid is carried further than a heavy bouncer
    const hs = Math.min(12, (hs0 * 0.85) / Math.max(0.8, Math.min(1.4, massOf(b))));
    const k = hs0 > 1e-4 ? hs / hs0 : 0;
    f.vx = Number.isFinite(vx) ? vx * k : 0;
    f.vz = Number.isFinite(vz) ? vz * k : 0;
    f.vy = Math.max(0, Math.min(Number.isFinite(vy) ? vy : 0, 0.8 + hs * 0.12, 3));
    f.hy = 0.05;
    f.ang = 0;
    f.spin = 0;
    f.landed = false;
    f.back = this.rng.chance(0.5);
    f.feet = this.rng.chance(0.6);
    if (was !== "down" || !f.fa) {
      f.fa = new FallAnim(b.yaw, this.rng.next(), null);
      f.faT = c.time;
    }
    f.fa.kick(Math.min(6, 1.5 + hs * 0.4));
    f.hp = 0;
    f.after =
      b.kind === "deer" ? "flee" : b.kind === "bouncer" || b.kind === "patrol" ? "angry" : this.rng.chance(0.3 + (b.drunk ?? 0) * 0.4) ? "angry" : "flee";
    b.yaw = Math.atan2(-vx, -vz); // facing the thing that hit them
    this.lastFight = c.time;
    return true;
  }

  /** A low-speed bump: a short stagger with a push. */
  bump(c: FightCtx, b: Body, vx: number, vz: number): void {
    if (b.react) return; // (bear)
    if (b.fight && (b.fight.mode === "air" || b.fight.mode === "down")) return;
    if (!Number.isFinite(vx + vz)) return;
    const k = 1 / massOf(b);
    const f = this.start(b, "stagger", Math.min(1, 0.35 + Math.hypot(vx, vz) * k * 0.12));
    f.vx = vx * k;
    f.vz = vz * k;
    f.after = b.kind === "deer" ? "flee" : this.reaction(b);
    void c;
  }

  /** Caught pickpocketing / robbing: b shouts and either goes for the player or runs. */
  provoke(c: FightCtx, b: Body, text: string, fightBack = 0.6): void {
    if (b.react) return; // (bear)
    if (b.fight && (b.fight.mode === "down" || b.fight.mode === "air")) return;
    const m: FightMode =
      b.kind === "kid" ? "flee" : b.kind === "bouncer" || b.kind === "patrol" ? "angry" : this.rng.chance(fightBack + (b.drunk ?? 0) * 0.3) ? "angry" : "flee";
    this.start(b, m, m === "flee" ? 7 : 18);
    this.lastFight = c.time;
    this.say(c, b, text);
    if (m === "angry") this.escalate(c, b);
  }

  /** Bystander panic: run away from (x, z) for a few seconds. */
  scare(b: Body, seconds = 5): void {
    if (b.fight || b.react) return; // (bear: react)
    this.start(b, "flee", seconds);
  }

  /**
   * Resolve a player attack. A body is hit when its near surface is within arm (or weapon) reach of the
   * attacker and inside the swing's arc (a straight punch is narrow, a haymaker / weapon swing sweeps
   * wider); nothing is hit through a wall or across a parked car. mod = an improvised weapon (src/combat/weapons.ts).
   */
  attack(
    c: FightCtx,
    kind: AttackKind,
    px: number,
    pz: number,
    yaw: number,
    miss: boolean,
    mod?: AttackMod | null,
    opt?: { move?: MoveId; sweep?: SweepHit | null },
  ): AttackResult {
    const fx = -Math.sin(yaw),
      fz = -Math.cos(yaw);
    if (opt?.move && !mod) {
      // (fight2) fists and feet: the victim is whoever the swept limb touched (src/combat/hit.ts)
      const res: AttackResult = { hit: false, burst: "", x: px + fx, y: 0, z: pz + fz, knockedDown: false, victim: null };
      const h = opt.sweep;
      if (!h || miss) {
        res.burst = this.rng.pick(MISS);
        return res;
      }
      const v = h.ref as Body;
      if (!this.clearLine(c, px, pz, v.x, v.z, v)) {
        this.stats.blocked++;
        return res;
      }
      res.victim = v;
      res.zone = h.zone;
      if (MOVES[opt.move].downOnly) return this.nudgeDowned(c, v, h, res);
      let hx = fx * 0.55 + h.fx * 0.45,
        hz = fz * 0.55 + h.fz * 0.45;
      const n = Math.hypot(hx, hz) || 1;
      hx /= n;
      hz /= n;
      const av = this.attackerVx * hx + this.attackerVz * hz;
      return this.strikeBody(c, v, kind, hx, hz, null, res, Number.isFinite(av) ? Math.max(0, Math.min(8, av)) : 0, {
        move: opt.move,
        zone: h.zone,
        side: h.side,
      });
    }
    // reach from the attacker's centre to the victim's surface: shoulder (~0.25 m) + arm / weapon
    const reach = mod ? Math.max(0.9, mod.range - 0.55) : kind === "haymaker" ? 1.05 : kind === "shove" ? 0.85 : 0.95;
    // half-arc of the swing (cosine): jab narrow, shove a bit wider, haymaker / weapon swing a wide sweep
    const arc = mod ? 0.3 : kind === "haymaker" ? 0.25 : kind === "shove" ? 0.5 : 0.6;
    CAND.length = 0;
    for (const b of c.bodies) {
      if (!b.role || b.role === "driver") continue;
      if (b.fight && b.fight.mode === "down") continue;
      if (b.fight && b.fight.mode === "air" && (b.fight.hy ?? 0) > 0.6) continue;
      const dx = b.x - px,
        dz = b.z - pz;
      const dist = Math.hypot(dx, dz);
      const d = dist - b.r;
      if (d > reach || !Number.isFinite(d)) continue;
      // angle to the nearest part of the body (a wide body is easier to clip with a hook)
      const fwd = dx * fx + dz * fz;
      const lat = Math.abs(dx * fz - dz * fx);
      const latC = Math.max(0, lat - b.r * 0.8);
      const cos = dist < 0.3 ? 1 : fwd / Math.max(1e-3, Math.hypot(fwd, latC));
      if (cos < arc) continue;
      CAND.push({ b, score: d + (1 - cos) * 1.2 });
    }
    CAND.sort((a, b) => a.score - b.score);
    let best: Body | null = null;
    for (const k of CAND) {
      if (this.clearLine(c, px, pz, k.b.x, k.b.z, k.b)) {
        best = k.b;
        break;
      }
      this.stats.blocked++;
    }
    const res: AttackResult = { hit: false, burst: "", x: px + fx, y: 0, z: pz + fz, knockedDown: false, victim: best };
    if (!best || miss) {
      res.burst = this.rng.pick(MISS);
      return res;
    }
    // the blow travels along the swing, pushing the body away from the attacker
    let hx = best.x - px,
      hz = best.z - pz;
    const hl = Math.hypot(hx, hz);
    if (hl > 1e-3) {
      hx = fx * 0.55 + (hx / hl) * 0.45;
      hz = fz * 0.55 + (hz / hl) * 0.45;
      const n = Math.hypot(hx, hz) || 1;
      hx /= n;
      hz /= n;
    } else {
      hx = fx;
      hz = fz;
    }
    const av = this.attackerVx * hx + this.attackerVz * hz;
    return this.strikeBody(c, best, kind, hx, hz, mod ?? null, res, Number.isFinite(av) ? Math.max(0, Math.min(8, av)) : 0);
  }

  /** Nothing solid between (ax, az) and (bx, bz): no building footprint, no parked / moving car. */
  clearLine(c: FightCtx, ax: number, az: number, bx: number, bz: number, skip: Body | null): boolean {
    const dx = bx - ax,
      dz = bz - az;
    const L = Math.hypot(dx, dz);
    if (!Number.isFinite(L)) return false;
    const n = Math.ceil(L / 0.2);
    for (let i = 1; i < n; i++) {
      const t = i / n;
      AIR.set(ax + dx * t, 0, az + dz * t);
      if (c.world.collide(AIR, 0.04)) return false;
    }
    for (const o of c.bodies) {
      if (o === skip || o.r <= 1.2) continue;
      if (segDist(o.x, o.z, ax, az, bx, bz) < o.r * 0.7) return false;
    }
    return true;
  }

  /** A thrown thing (snowball, bottle) hits body b travelling along (fx, fz). */
  hitBody(c: FightCtx, b: Body, fx: number, fz: number, mod: AttackMod): AttackResult {
    if (b.fight && (b.fight.mode === "down" || b.fight.mode === "air")) return { hit: false, burst: "", x: b.x, y: b.y, z: b.z, knockedDown: false, victim: b };
    const res: AttackResult = { hit: false, burst: "", x: b.x, y: b.y, z: b.z, knockedDown: false, victim: b };
    return this.strikeBody(c, b, "punch", fx, fz, mod, res);
  }

  /**
   * A blow lands on b along (fx, fz). The velocity it gets is momentum-based: the swing's (or weapon's)
   * impulse plus part of the attacker's run-up, divided by the victim's mass. A big enough shove puts
   * the victim on the ground even with hp left (off balance); a drunk one goes down easier.
   */
  private strikeBody(
    c: FightCtx,
    b: Body,
    kind: AttackKind,
    fx: number,
    fz: number,
    mod: AttackMod | null,
    res: AttackResult,
    run = 0,
    opt?: { move?: MoveId; zone?: Zone; side?: number },
  ): AttackResult {
    if (b.react) {
      // (bear) src/npc/bear.ts handles its own hits; a bare fist does 1 (and the bear doesn't care)
      res.hit = true;
      res.x = b.x;
      res.y = b.y + b.h * 0.6;
      res.z = b.z;
      res.burst = mod ? mod.burst : "";
      b.react.strike(mod ? mod.dmg : opt?.move ? MOVES[opt.move].dmg : kind === "haymaker" ? 2.6 : kind === "punch" ? 1 : 0.4, fx, fz, !!mod);
      this.stats.hits++;
      return res;
    }
    this.lastFight = c.time;
    this.stats.hits++;
    res.hit = true;
    res.x = b.x;
    res.y = b.y + b.h * 0.8;
    res.z = b.z;
    const md = opt?.move && !mod ? MOVES[opt.move] : null; // (fight2)
    const zone: Zone = opt?.zone ?? (kind === "shove" ? "body" : "head");
    // (fight2) a raised guard (an NPC that saw it coming) takes a jab / cross / hook on the forearms
    const g = b.fight;
    let broke = false;
    if (g && (g.guard ?? 0) > 0 && g.mode === "angry" && Math.sin(b.yaw) * fx + Math.cos(b.yaw) * fz > 0.2) {
      if (md && !md.breaksGuard) {
        g.vx += fx * 0.8;
        g.vz += fz * 0.8;
        g.guard = Math.max(g.guard ?? 0, 0.4);
        this.stats.guarded++;
        res.blocked = true;
        res.zone = "body";
        return res;
      }
      broke = true;
      g.guard = 0;
    }
    const m = massOf(b);
    const base = md ? md.push : mod ? mod.push : kind === "shove" ? 2.6 : kind === "haymaker" ? 2.1 : 1.1;
    // momentum carried from a run-up (shoves put the whole body into it, a jab hardly any)
    const carry = run * (opt?.move === "dropkick" ? 0.6 : kind === "shove" ? 0.55 : kind === "haymaker" ? 0.35 : 0.2);
    const dv = Math.min(9, ((base + carry) / m) * (broke ? 0.7 : 1));
    this.stats.lastDv = dv;
    const dmg = (md ? md.dmg : mod ? mod.dmg : kind === "haymaker" ? 2.6 : kind === "punch" ? 1 : 0.4) * (1 + Math.min(0.6, run * 0.08)) * (broke ? 0.6 : 1);
    const f = this.start(b, "stagger", Math.min(1.1, 0.3 + dv * 0.13));
    f.hp -= dmg;
    f.vx = fx * dv;
    f.vz = fz * dv;
    f.zone = zone;
    f.side = opt?.side ?? 0;
    f.hitT = 0;
    f.nmove = null;
    f.guard = 0;
    b.yaw = Math.atan2(fx, fz); // face the attacker
    // (fight2) footing: on skis there's no stance at all, a kicked leg gives way, drink makes it all worse
    const onSkis = b.role === "skier" || b.role === "instructor";
    const offBalance = dv > 3.4 - (b.drunk ?? 0) * 1.2 - (onSkis ? 0.8 : 0) - (zone === "leg" ? 0.9 : 0) || opt?.move === "dropkick";
    if (b.kind === "deer") {
      res.burst = "*snort*";
      f.after = "charge";
      f.hp = 99;
      this.say(c, b, "…");
    } else if (f.hp <= 0 || offBalance) {
      // knocked down: topples backwards (head in the push direction), lies there, gets up
      this.knockDown(c, b, fx * dv * 1.1, fz * dv * 1.1, 2.1 + this.rng.next() * 2.2);
      f.after = this.reaction(b);
      res.knockedDown = true;
      res.burst = mod ? mod.burst : "";
      if (this.rng.chance(0.6)) this.say(c, b, this.rng.pick(DOWN));
    } else {
      f.after = this.reaction(b);
      res.burst = mod ? mod.burst : "";
      if (this.rng.chance(0.5)) this.say(c, b, f.after === "flee" ? this.rng.pick(FLEE) : this.rng.pick(ANGRY));
    }
    this.escalate(c, b);
    return res;
  }

  /** (fight2) A boot-prod at somebody already on the ground: a roll in the snow, a longer lie, an outraged line. */
  private nudgeDowned(c: FightCtx, b: Body, h: SweepHit, res: AttackResult): AttackResult {
    const f = b.fight;
    if (!f || (f.mode !== "down" && f.mode !== "air") || b.kind === "kid") return res; // (fight2) never a downed kid
    this.lastFight = c.time;
    this.stats.hits++;
    res.hit = true;
    res.onDowned = true;
    res.x = b.x;
    res.y = b.y + 0.3;
    res.z = b.z;
    f.vx += (h.fx * 0.7) / massOf(b);
    f.vz += (h.fz * 0.7) / massOf(b);
    f.t = Math.min(f.t + 0.8, 12);
    f.hp -= 0.4;
    if (f.fa) f.fa.kick(1.2);
    this.say(c, b, this.rng.pick(["Hey! I'm DOWN here!", "Not cool! NOT COOL!", "Ow! Rude!", "Seriously?!"]));
    f.after = this.reaction(b);
    this.escalate(c, b);
    return res;
  }

  /** Put b on the ground sliding with (vx, vz); it lies for `lie` seconds then gets up. */
  private knockDown(c: FightCtx, b: Body, vx: number, vz: number, lie: number): void {
    const was = b.fight?.mode;
    const f = this.start(b, "down", lie + GET_UP);
    if (!Number.isFinite(vx + vz)) vx = vz = 0;
    f.back = true;
    f.feet = false;
    if ((was !== "down" && was !== "air") || !f.fa) {
      f.fa = new FallAnim(b.yaw, this.rng.next(), null);
      f.faT = c.time;
    }
    f.fa.kick(Math.min(5, 1 + Math.hypot(vx, vz) * 0.7));
    f.vx = vx;
    f.vz = vz;
    if (f.after === undefined) f.after = null;
  }

  update(c: FightCtx): void {
    const dt = c.dt;
    const world = c.world;
    this.heightAt ??= (x, z) => world.heightAt(x, z);
    for (let i = this.list.length - 1; i >= 0; i--) {
      const b = this.list[i];
      const f = b.fight;
      if (!f) {
        this.list.splice(i, 1);
        continue;
      }
      f.age += dt;
      f.t -= dt;
      const dx = c.px - b.x,
        dz = c.pz - b.z;
      const d = Math.hypot(dx, dz) || 1e-3;
      const toYaw = Math.atan2(-dx, -dz);
      const airborne = f.mode === "air" && ((f.hy ?? 0) > 0.001 || (f.vy ?? 0) > 0);
      if (f.mode === "air" || f.mode === "down") {
        // on the ground: a body sliding / tumbling over snow (friction ~0.5-0.6 g, more when fast)
        if (!airborne) {
          let v = Math.hypot(f.vx, f.vz);
          if (v > 0.25 && f.t > GET_UP) {
            // still sliding: the slope keeps pulling it downhill (kinetic friction only)
            world.normalAt(b.x, b.z, NRM);
            if (Number.isFinite(NRM.x + NRM.z) && NRM.y > 0.5) {
              f.vx += G * NRM.x * NRM.y * dt;
              f.vz += G * NRM.z * NRM.y * dt;
              v = Math.hypot(f.vx, f.vz);
            }
          }
          if (v > 1e-4) {
            const nv = Math.max(0, v - (f.mode === "air" ? 5.5 + 0.04 * v * v : 5) * dt);
            f.vx *= nv / v;
            f.vz *= nv / v;
          }
        }
      } else if (f.mode === "stagger") {
        // stumbling steps: the feet brake hard but snow gives (ice / packed snow ~0.4 g plus leg drag)
        const v = Math.hypot(f.vx, f.vz);
        if (v > 1e-4) {
          const nv = Math.max(0, v * Math.exp(-3 * dt) - 2 * dt);
          f.vx *= nv / v;
          f.vz *= nv / v;
        }
      } else if (f.mode !== "angry") {
        const k = Math.exp(-5 * dt);
        f.vx *= k;
        f.vz *= k;
      }
      if (!Number.isFinite(f.vx + f.vz)) f.vx = f.vz = 0;
      let mx = f.vx * dt,
        mz = f.vz * dt;
      switch (f.mode) {
        case "air": {
          if (airborne) {
            f.vy = (f.vy ?? 0) - G * dt;
            f.hy = (f.hy ?? 0) + f.vy * dt;
          }
          if ((f.hy ?? 0) <= 0 && (f.vy ?? 0) < 0) {
            const vy = f.vy ?? 0;
            f.hy = 0;
            // a heavy body barely bounces
            f.vy = vy < -4 ? -vy * 0.12 : 0;
            if (!f.landed) {
              f.landed = true;
              this.onLand?.(b, true);
            }
          }
          const v = Math.hypot(f.vx, f.vz);
          if (!airborne && v > 0.5) b.yaw = lieYawOf(f);
          if ((!airborne && v < 0.3) || f.age > 12) {
            f.mode = "down";
            f.vx = f.vz = 0;
            f.hy = 0;
            f.t = Math.max(f.t, 1.8) + GET_UP;
            if (!f.landed) this.onLand?.(b, true);
            if (b.kind !== "deer") {
              if (this.rng.chance(0.6)) this.say(c, b, this.rng.pick(DOWN));
            } else f.t = Math.min(f.t, 1.2);
          }
          break;
        }
        case "stagger":
          if (f.t <= 0) {
            if (!f.after) {
              // jostled by somebody else's fall: catches their balance and carries on
              b.fight = null;
              break;
            }
            f.mode = f.after;
            f.t = f.mode === "flee" ? 6 : f.mode === "charge" ? 6 : 18;
            f.swing = -0.4;
          }
          break;
        case "down":
          if (f.t <= 0) {
            if (!f.after) {
              // a bystander bowled over by somebody else's fall: dusts off and walks on
              b.fight = null;
              break;
            }
            f.hp = b.kind === "bouncer" ? 4 : 2;
            f.mode = f.after === "angry" && this.rng.chance(0.6) ? "angry" : "flee";
            f.t = f.mode === "flee" ? 6 : 12;
            if (this.rng.chance(0.5)) this.say(c, b, this.rng.pick(GETUP));
          }
          break;
        case "flee": {
          const sp = b.kind === "deer" ? 6 : 4.2;
          mx -= (dx / d) * sp * dt;
          mz -= (dz / d) * sp * dt;
          b.yaw += angDiff(b.yaw, Math.atan2(dx, dz)) * Math.min(1, dt * 6);
          if (f.t <= 0 || d > 30) b.fight = null;
          break;
        }
        case "charge": {
          // reindeer: lower the antlers and run at the player
          b.yaw += angDiff(b.yaw, toYaw) * Math.min(1, dt * 5);
          if (d > 1.3) {
            mx += (dx / d) * 7 * dt;
            mz += (dz / d) * 7 * dt;
          } else if (!this.playerDown) {
            this.onPlayerHit?.({ strength: 3, dx: dx / d, dz: dz / d, by: "deer", text: "The reindeer headbutts you into the snow. It does not look sorry." });
            f.mode = "flee";
            f.t = 5;
          }
          if (f.t <= 0) b.fight = null;
          break;
        }
        case "angry": {
          b.yaw += angDiff(b.yaw, toYaw) * Math.min(1, dt * 8);
          const sk = skillOf(b); // (fight2)
          if (this.playerDown || c.pmode === "inside" || c.pmode === "drive") {
            if (f.t > 3) f.t = 3;
            const brake = Math.exp(-14 * dt);
            f.vx *= brake;
            f.vz *= brake;
            mx = f.vx * dt;
            mz = f.vz * dt;
          } else if (d > 1.05) {
            const sp = b.kind === "bouncer" ? 3.4 : b.kind === "patrol" ? 4 : 3 - (b.drunk ?? 0);
            const follow = 1 - Math.exp(-10 * dt);
            f.vx += ((dx / d) * sp - f.vx) * follow;
            f.vz += ((dz / d) * sp - f.vz) * follow;
            mx = f.vx * dt;
            mz = f.vz * dt;
          } else {
            const brake = Math.exp(-14 * dt);
            f.vx *= brake;
            f.vz *= brake;
            mx = f.vx * dt;
            mz = f.vz * dt;
          }
          // (fight2) seeing the player wind up: the ones who know how get their hands up
          const ps = this.playerSwing;
          if (ps && ps.id !== f.seenSwing && d < 2.4 && f.swing <= 0) {
            f.seenSwing = ps.id;
            if (this.rng.chance(sk.guard)) f.guard = 0.75;
          }
          if (f.guard) f.guard = Math.max(0, f.guard - dt);
          if (f.nmove && f.mt !== undefined) {
            f.mt += dt;
            if (f.swing <= 0 && f.mt > MOVES[f.nmove].dur * sk.slow) f.nmove = null;
          }
          if (f.swing < 0) f.swing = Math.min(0, f.swing + dt);
          else if (f.swing > 0) {
            f.swing -= dt;
            if (f.swing <= 0) {
              f.swing = -(0.9 + this.rng.next() * 0.9) * sk.slow;
              const mv = f.nmove ?? "cross";
              const md = MOVES[mv];
              const by = b.kind === "bouncer" ? "bouncer" : b.kind === "patrol" ? "patrol" : "person";
              const hitReach = mv === "pushkick" ? 1.75 : mv === "lowkick" ? 1.5 : mv === "haymaker" ? 1.45 : 1.35;
              // the blow has to reach (arm's / leg's length) and nothing solid may be in between
              if (
                d < hitReach &&
                !this.playerDown &&
                c.pmode !== "inside" &&
                this.clearLine(c, b.x, b.z, c.px, c.pz, b) &&
                (by !== "person" || !this.rng.chance(sk.miss))
              ) {
                const strength = by === "bouncer" ? 3 : by === "patrol" ? 2 : md.strength;
                const zone: Zone = mv === "lowkick" ? "leg" : mv === "pushkick" || mv === "shove" ? "body" : this.rng.chance(0.75) ? "head" : "body";
                this.onPlayerHit?.({
                  strength,
                  dx: dx / d,
                  dz: dz / d,
                  by,
                  text:
                    by === "bouncer"
                      ? "The bouncer lifts you like a sack of potatoes and throws you into a snowbank."
                      : by === "patrol"
                        ? "Ski patrol tackles you. Textbook technique, honestly."
                        : "",
                  zone,
                  side: md.limb === "handL" ? -1 : md.limb === "handR" ? 1 : 0,
                  move: mv,
                  breaksGuard: md.breaksGuard || by !== "person",
                });
                if (by === "bouncer") {
                  f.mode = "flee"; // walk back to the door
                  f.t = 0.01;
                }
              } else if (by === "person" && (mv === "haymaker" || isKick(mv)) && this.rng.chance((b.drunk ?? 0) * 0.6)) {
                // a drunk's haymaker / kick into thin air: over they go
                this.knockDown(c, b, (dx / d) * 1.2, (dz / d) * 1.2, 1.2 + this.rng.next() * 1.5);
                f.after = "angry";
                if (this.rng.chance(0.6)) this.say(c, b, this.rng.pick(["Whoa—", "…I meant to do that.", "Perkele…"]));
                break;
              }
            }
          } else if (d < 1.6 && !this.playerDown && !(f.guard && f.guard > 0.3)) {
            // (fight2) pick a move (skill profile), wind up long enough to be seen and blocked
            let mv: MoveId;
            if (b.kind === "bouncer" || b.kind === "patrol") mv = "shove";
            else {
              const kickP = sk.kick + (this.playerGuard ? 0.25 : 0);
              const r = this.rng.next();
              mv =
                r < kickP
                  ? d > 1.2
                    ? "pushkick"
                    : "lowkick"
                  : r < kickP + 0.12 + (this.playerGuard ? 0.15 : 0)
                    ? "haymaker"
                    : this.rng.chance(0.5)
                      ? "jab"
                      : "cross";
            }
            f.nmove = mv;
            f.mt = 0;
            f.swing = Math.max(0.3, MOVES[mv].hitAt * sk.slow * (mv === "jab" || mv === "cross" ? 1.8 : 1.15));
            f.mt = -(f.swing - MOVES[mv].hitAt * sk.slow); // the pose holds the guard first, then runs the move into the impact
            this.stats.npcSwings++;
            if (isKick(mv)) this.stats.npcKicks++;
          }
          if (f.t <= 0 || d > 28 || f.age > 40) b.fight = null;
          break;
        }
      }
      if (!Number.isFinite(mx + mz)) mx = mz = 0;
      const ox = b.x,
        oz = b.z;
      if ((mx || mz) && dt > 0 && (f.mode === "flee" || f.mode === "angry" || f.mode === "charge")) {
        // (navcol) on foot: instead of grinding straight into a wall (away from / towards the player), follow it
        // round the corner (short wall-follow memory on the body). The resulting step then goes through the usual
        // World.collide below (props, map edge).
        slideMove(wallsOf(c.world), b, mx, mz, Math.max(0.3, b.r), b as WallMem, dt);
        mx = b.x - ox;
        mz = b.z - oz;
        b.x = ox;
        b.z = oz;
      }
      if (mx || mz) {
        // walls: the body is pushed back out of building footprints, and a fast one bounces off with a thud
        const lying = f.mode === "down" || f.mode === "air";
        const rad = Math.max(0.3, b.r) * (lying ? 1.2 : 1);
        const tx = b.x + mx,
          tz = b.z + mz;
        AIR.set(tx, 0, tz);
        if (c.world.collide(AIR, rad) && Number.isFinite(AIR.x + AIR.z)) {
          let nx = AIR.x - tx,
            nz = AIR.z - tz;
          const nl = Math.hypot(nx, nz);
          if (nl > 1e-5 && b.fight) {
            nx /= nl;
            nz /= nl;
            this.wallHit(c, b, nx, nz);
          }
        }
        if (Number.isFinite(AIR.x) && Number.isFinite(AIR.z)) {
          b.x = AIR.x;
          b.z = AIR.z;
        }
      }
      if (b.fight && (b.fight.mode === "flee" || b.fight.mode === "angry") && dt > 0) {
        // walk cycle driven by the ground actually covered (walls / knockback included) so the feet stay planted
        const sc = (b as { look?: { scale?: number } }).look?.scale ?? 1;
        const moved = Math.hypot(b.x - ox, b.z - oz) / sc;
        const ff = b.fight;
        const v = Number.isFinite(moved) ? moved / dt : 0;
        ff.wsp = (ff.wsp ?? v) + (v - (ff.wsp ?? v)) * Math.min(1, dt * 10);
        ff.wph = ((ff.wph ?? 0) + stridePhase(Number.isFinite(moved) ? moved : 0, Math.max(0.3, ff.wsp))) % (Math.PI * 200);
      }
      if (b.fight && b.kind !== "deer") this.bodyContacts(c, b, b.fight);
      if (b.fight) {
        if (b.fight.hitT !== undefined) b.fight.hitT += dt; // (fight2) reaction pose clock
        if (b.kind !== "deer" && "venueNear" in c.world) this.knockProps(c, b, b.fight); // (fight2) outdoors only
      }
      // (navcol) shoved by somebody else's momentum: still stops at the wall
      if (
        b.fight &&
        b.kind !== "deer" &&
        wallsOf(c.world).pushOut(b.x, b.z, Math.max(0.3, b.r) * (b.fight.mode === "down" || b.fight.mode === "air" ? 1.2 : 1))
      ) {
        b.x = WALL.x;
        b.z = WALL.z;
      }
      b.y = c.world.heightAt(b.x, b.z) + (b.fight?.mode === "air" ? (b.fight.hy ?? 0) : 0);
      if (b.fight === null) this.list.splice(i, 1);
    }
  }

  /**
   * (fight2) A body sent flying / sliding / staggering into street furniture (bins, benches, fences, signs,
   * terrace heaters, market racks: src/world/propPhysics.ts) knocks it over and loses some of its momentum.
   */
  private knockProps(c: FightCtx, b: Body, f: FightState): void {
    if (f.mode !== "air" && f.mode !== "down" && f.mode !== "stagger") return;
    const v = Math.hypot(f.vx, f.vz);
    if (v < 1.6) return;
    const pp = propPhysicsRegistry.current;
    if (!pp) return;
    for (const k of pp.near(b.x + (f.vx / v) * 0.3, b.z + (f.vz / v) * 0.3, 0.45, PROPS)) {
      if (!pp.knock(k, f.vx / v, f.vz / v, v * 0.9 * massOf(b))) continue;
      this.stats.props++;
      f.vx *= 0.65;
      f.vz *= 0.65;
      if (f.mode === "stagger" && v > 2.4 && b.kind !== "bear" && b.kind !== "moose") {
        // tripped over it
        const after = f.after;
        this.knockDown(c, b, f.vx, f.vz, 1.5 + this.rng.next() * 1.5);
        f.after = after;
      }
      break;
    }
  }

  /** A body moving at (f.vx, f.vz) met a wall with outward normal (nx, nz). */
  private wallHit(c: FightCtx, b: Body, nx: number, nz: number): void {
    const f = b.fight;
    if (!f) return;
    const vn = f.vx * nx + f.vz * nz;
    if (vn >= 0) return;
    // the normal part is lost (a body is soft: restitution ~0.15), the rest scrapes along the wall
    const e = 0.15;
    f.vx -= (1 + e) * vn * nx;
    f.vz -= (1 + e) * vn * nz;
    f.vx *= 0.7;
    f.vz *= 0.7;
    const hit = -vn;
    if (hit > 1.5) {
      this.stats.wallHits++;
      this.onPuff?.(b.x, b.z, Math.min(0.6, hit / 10));
    }
    // slammed into a wall while still on the feet: legs go, slide down it
    if (f.mode === "stagger" && hit > 2.6 && b.kind !== "deer") {
      const after = f.after;
      this.knockDown(c, b, f.vx * 0.5, f.vz * 0.5, 2 + this.rng.next() * 2);
      f.after = after;
    }
  }

  /**
   * A body moving under a hit (stagger / slide / tumble) runs into other people: momentum is shared
   * (masses, restitution ~0.2), the two are separated, and a big enough bump makes the other one stagger
   * or go down as well (a falling body taking out a bystander). Cars count as solid.
   */
  private bodyContacts(c: FightCtx, b: Body, f: FightState): void {
    if ((f.hy ?? 0) > 1) return;
    const v = Math.hypot(f.vx, f.vz);
    const lying = f.mode === "down" || f.mode === "air";
    const rb = lying ? Math.max(0.45, b.r * 1.4) : b.r;
    const mb = massOf(b);
    for (const o of c.bodies) {
      if (o === b) continue;
      const dx = o.x - b.x,
        dz = o.z - b.z;
      const reach = rb + o.r;
      if (Math.abs(dx) > reach || Math.abs(dz) > reach) continue;
      const d = Math.hypot(dx, dz);
      if (d >= reach || d < 1e-4) continue;
      const nx = dx / d,
        nz = dz / d;
      const over = reach - d;
      if (o.r > 1.2) {
        // a vehicle: solid
        b.x -= nx * over;
        b.z -= nz * over;
        this.wallHit(c, b, -nx, -nz);
        continue;
      }
      const of = o.fight;
      // someone already lying in the snow is only stepped over / slid against
      if (of && (of.mode === "down" || of.mode === "air") && lying) continue;
      const mo = massOf(o);
      // separate (by mass) so nobody ends up inside anybody
      const sb = mo / (mb + mo),
        so = mb / (mb + mo);
      b.x -= nx * over * sb;
      b.z -= nz * over * sb;
      if (o.role !== "driver" && !(of && (of.mode === "down" || of.mode === "air"))) {
        AIR.set(o.x + nx * over * so, 0, o.z + nz * over * so);
        c.world.collide(AIR, Math.max(0.3, o.r));
        if (Number.isFinite(AIR.x + AIR.z)) {
          o.x = AIR.x;
          o.z = AIR.z;
        }
      }
      if (v < 0.4) continue;
      const ovx = of ? of.vx : 0,
        ovz = of ? of.vz : 0;
      const rel = (f.vx - ovx) * nx + (f.vz - ovz) * nz;
      if (rel <= 0) continue;
      const e = 0.2;
      const J = ((1 + e) * rel) / (1 / mb + 1 / mo);
      f.vx -= (J / mb) * nx;
      f.vz -= (J / mb) * nz;
      const dvo = J / mo;
      if (!Number.isFinite(dvo) || !o.role || o.role === "driver" || o.react) continue; // (bear: react)
      if (of && (of.mode === "stagger" || of.mode === "down" || of.mode === "air")) {
        of.vx += dvo * nx;
        of.vz += dvo * nz;
        continue;
      }
      if (dvo < 0.7) continue;
      this.stats.chain++;
      if (dvo > 3.2 - (o.drunk ?? 0) && o.kind !== "deer" && o.kind !== "bouncer") {
        const keep = of ? of.after : null;
        this.knockDown(c, o, dvo * nx, dvo * nz, 1.5 + this.rng.next() * 2);
        o.fight!.after = keep ?? (this.rng.chance(0.5) ? "flee" : null);
        if (this.rng.chance(0.4)) this.say(c, o, this.rng.pick(DOWN));
      } else {
        const keep = of ? of.after : null;
        const g = this.start(o, "stagger", Math.min(0.9, 0.3 + dvo * 0.15));
        g.vx = dvo * nx; // J / mo: already mass-scaled
        g.vz = dvo * nz;
        g.after = keep;
        o.yaw = Math.atan2(nx, nz);
      }
    }
  }

  /** Pose for a body in a fight. Returns false if not fighting. */
  pose(b: Body, p: Pose, t: number): boolean {
    const f = b.fight;
    if (!f) return false;
    const seed = (b.x * 13.7) % 7;
    if ((f.mode === "air" || f.mode === "down") && b.kind !== "deer") {
      // falls: the shared ragdoll (topple / tumble / slide / lie / get up)
      if (!f.fa) {
        f.fa = new FallAnim(b.yaw, Math.abs(seed) / 7, null);
        f.faT = t;
      }
      const dt = Math.min(0.1, Math.max(0, t - (f.faT ?? t)));
      f.faT = t;
      FIN.vx = f.vx;
      FIN.vz = f.vz;
      FIN.air = f.mode === "air" ? (f.hy ?? 0) : 0;
      FIN.lieYaw = f.mode === "air" && Math.hypot(f.vx, f.vz) > 0.5 ? lieYawOf(f) : b.yaw;
      FIN.back = f.back ?? true;
      FIN.roll = f.mode === "air";
      FIN.getUp = f.mode === "down" && f.t < GET_UP ? 1 - Math.max(0, f.t) / GET_UP : -1;
      if (this.heightAt) groundNormal(this.heightAt, b.x, b.z, FIN as { nx: number; ny: number; nz: number });
      f.fa.update(dt, FIN);
      if (f.fa.impact > 2.5) this.onPuff?.(b.x, b.z, Math.min(1.2, f.fa.impact / 6));
      const sc = (b as { look?: { scale?: number } }).look?.scale ?? 1;
      f.fa.apply(p, b.yaw, sc, t);
      return true;
    }
    switch (f.mode) {
      case "stagger": {
        // rocked back by the hit: head snaps back, a step backwards, hands come up
        resetPose(p);
        const a = Math.min(1, f.t * 3);
        if (f.zone) {
          // (fight2) where it landed: head snaps / body folds / leg buckles
          reactPose(p, f.zone, a * Math.min(1, 0.4 + (f.hitT ?? 1) * 12), f.side ?? 0);
          break;
        }
        p.rootPitch = 0.16 * a;
        p.torsoPitch = -0.22 * a;
        p.headPitch = -0.4 * a;
        p.hipR = -0.35 * a;
        p.kneeR = 0.3 * a;
        p.kneeL = 0.2 * a;
        p.shL = 0.7 * a;
        p.shR = 0.55 * a;
        p.elbowL = p.elbowR = 1.3 * a;
        p.armOutL = p.armOutR = 0.35 * a;
        break;
      }
      case "air":
      case "down":
        resetPose(p); // deer (own animation)
        break;
      case "flee":
        walkPose(p, f.wph ?? seed, f.wsp ?? 0);
        p.torsoPitch += 0.05; // leaning into the run (runanim: walkPose now leans runners itself)
        p.headYaw = Math.sin(t * 1.7 + seed) * 0.6; // glancing back
        break;
      case "charge":
        return false; // deer use their own animation
      case "angry": {
        walkPose(p, f.wph ?? seed, f.wsp ?? 0);
        // boxing guard, then a big wind-up and swing
        p.shL = p.shR = 1.25;
        p.elbowL = p.elbowR = 1.9;
        p.armOutL = p.armOutR = 0.1;
        p.torsoPitch = 0.15;
        // (fight2) the move being thrown (same poses as the players'), or a raised guard
        if (f.nmove && (f.mt ?? -1) >= 0) movePose(p, f.nmove, f.mt ?? 0, skillOf(b).slow);
        else if (f.guard) guardArms(p, Math.min(1, f.guard * 4));
        break;
      }
    }
    p.expr = 1; // shouting / "ooof"
    drunkOverlay(p, (b.drunk ?? 0) * 0.5, t, seed);
    return true;
  }
}

/** Lying-frame yaw of a launched body from its slide direction (src/sim/fall.ts lieYaw). */
function lieYawOf(f: FightState): number {
  const v = Math.hypot(f.vx, f.vz);
  const h = v > 0.3 ? Math.atan2(-f.vx, -f.vz) : 0;
  return h + ((f.feet ?? true) === (f.back ?? true) ? 0 : Math.PI);
}

/** Body mass relative to an adult in winter gear (momentum sharing). */
export function massOf(b: Body): number {
  switch (b.kind) {
    case "kid":
      return 0.5;
    case "bouncer":
      return 1.4;
    case "patrol":
      return 1.1;
    case "deer":
      return 2.4;
    case "bear":
      return 5; // (bear) ~250 kg
    case "moose":
      return 9; // (moose) ~450 kg
    default:
      return 1;
  }
}

/** Distance from (px, pz) to the segment (ax, az)-(bx, bz). */
function segDist(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax,
    dz = bz - az;
  const l2 = dx * dx + dz * dz;
  const t = l2 > 1e-9 ? Math.max(0, Math.min(1, ((px - ax) * dx + (pz - az) * dz) / l2)) : 0;
  return Math.hypot(px - (ax + dx * t), pz - (az + dz * t));
}

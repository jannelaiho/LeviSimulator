/**
 * Brawling. The player's punches/shoves are resolved here against NPC bodies; victims
 * stagger back, get knocked down (src/npc/ragdoll.ts falls), get up, then fight back, flee, or call their friends. Bouncers and
 * ski patrol step in; reindeer charge. While body.fight is set the owning subsystem skips its own
 * movement and renders fightPose() instead.
 */
import * as THREE from "three";
import { drunkOverlay, walkPose } from "./anim";
import { FallAnim, groundNormal, type FallInput } from "./ragdoll";
import type { Body, Ctx, FightMode, FightState } from "./common";
import { resetPose, type Pose } from "./rig";
import { angDiff, Rng } from "./rng";
import type { AttackMod } from "../combat/weapons";

export type AttackKind = "punch" | "haymaker" | "shove";

export interface AttackResult {
  hit: boolean;
  /** text for the impact burst */
  burst: string;
  x: number;
  y: number;
  z: number;
  knockedDown: boolean;
  victim: Body | null;
}

/** What NPCs do to the player (main.ts turns these into sim commands). */
export interface PlayerHit {
  strength: number; // 1 = punch, 2 = big hit, 3 = thrown / headbutted
  dx: number; // push direction (unit)
  dz: number;
  by: "person" | "bouncer" | "patrol" | "deer";
  text: string;
}

const AIR = new THREE.Vector3();
const G = 9.81;
/** seconds of a knockdown spent getting up */
const GET_UP = 1.6;
const FIN: FallInput = { vx: 0, vz: 0, air: 0, lieYaw: 0, back: true, getUp: -1, roll: true, nx: 0, ny: 1, nz: 0 };
const BURSTS = ["POW!", "KLONK!", "BONK!", "THWACK!", "PERKELE!", "BIFF!", "SMACK!", "KAPOW!", "TÖMPS!"];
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
  private escalate(c: Ctx, b: Body): void {
    if (b.friends) for (const f of b.friends) {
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

  private say(c: Ctx, b: Body, text: string): void {
    c.say(text, b.x, b.y + b.h + 0.3, b.z, true);
  }

  /**
   * Launch a body (hit by a car / a skier): it flies along (vx, vy, vz) m/s tumbling, lands, lies down
   * with stars for `downFor` seconds, then gets up angry or flees. Returns false if it is already flying.
   */
  launch(c: Ctx, b: Body, vx: number, vy: number, vz: number, downFor = 5): boolean {
    if (b.fight && b.fight.mode === "air") return false;
    const was = b.fight?.mode;
    const f = this.start(b, "air", downFor);
    // a real knock: carried along at most a bit slower than the hitter, only a little lift
    const hs0 = Math.hypot(vx, vz);
    const hs = Math.min(12, hs0 * 0.85);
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
    f.after = b.kind === "deer" ? "flee" : b.kind === "bouncer" || b.kind === "patrol" ? "angry" : this.rng.chance(0.3 + (b.drunk ?? 0) * 0.4) ? "angry" : "flee";
    b.yaw = Math.atan2(-vx, -vz); // facing the thing that hit them
    this.lastFight = c.time;
    return true;
  }

  /** A low-speed bump: a short stagger with a push. */
  bump(c: Ctx, b: Body, vx: number, vz: number): void {
    if (b.fight && (b.fight.mode === "air" || b.fight.mode === "down")) return;
    const f = this.start(b, "stagger", 0.55);
    f.vx = vx;
    f.vz = vz;
    f.after = b.kind === "deer" ? "flee" : this.reaction(b);
    void c;
  }

  /** Caught pickpocketing / robbing: b shouts and either goes for the player or runs. */
  provoke(c: Ctx, b: Body, text: string, fightBack = 0.6): void {
    if (b.fight && (b.fight.mode === "down" || b.fight.mode === "air")) return;
    const m: FightMode = b.kind === "kid" ? "flee" : b.kind === "bouncer" || b.kind === "patrol" ? "angry" : this.rng.chance(fightBack + (b.drunk ?? 0) * 0.3) ? "angry" : "flee";
    this.start(b, m, m === "flee" ? 7 : 18);
    this.lastFight = c.time;
    this.say(c, b, text);
    if (m === "angry") this.escalate(c, b);
  }

  /** Bystander panic: run away from (x, z) for a few seconds. */
  scare(b: Body, seconds = 5): void {
    if (b.fight) return;
    this.start(b, "flee", seconds);
  }

  /** Resolve a player attack (cone in front of the player). mod = an improvised weapon (src/combat/weapons.ts). */
  attack(c: Ctx, kind: AttackKind, px: number, pz: number, yaw: number, miss: boolean, mod?: AttackMod | null): AttackResult {
    const fx = -Math.sin(yaw), fz = -Math.cos(yaw);
    const range = mod ? mod.range : kind === "haymaker" ? 1.9 : kind === "shove" ? 1.5 : 1.6;
    let best: Body | null = null, bd = Infinity;
    for (const b of c.bodies) {
      if (!b.role || b.role === "driver") continue;
      if (b.fight && b.fight.mode === "down") continue;
      const dx = b.x - px, dz = b.z - pz;
      const d = Math.hypot(dx, dz) - b.r * 0.5;
      if (d > range) continue;
      const cos = d < 0.4 ? 1 : (dx * fx + dz * fz) / Math.hypot(dx, dz);
      if (cos < 0.45) continue;
      if (d < bd) {
        bd = d;
        best = b;
      }
    }
    const res: AttackResult = { hit: false, burst: "", x: px + fx, y: 0, z: pz + fz, knockedDown: false, victim: best };
    if (!best || miss) {
      res.burst = this.rng.pick(MISS);
      return res;
    }
    return this.strikeBody(c, best, kind, fx, fz, mod ?? null, res);
  }

  /** A thrown thing (snowball, bottle) hits body b travelling along (fx, fz). */
  hitBody(c: Ctx, b: Body, fx: number, fz: number, mod: AttackMod): AttackResult {
    if (b.fight && (b.fight.mode === "down" || b.fight.mode === "air")) return { hit: false, burst: "", x: b.x, y: b.y, z: b.z, knockedDown: false, victim: b };
    const res: AttackResult = { hit: false, burst: "", x: b.x, y: b.y, z: b.z, knockedDown: false, victim: b };
    return this.strikeBody(c, b, "punch", fx, fz, mod, res);
  }

  private strikeBody(c: Ctx, b: Body, kind: AttackKind, fx: number, fz: number, mod: AttackMod | null, res: AttackResult): AttackResult {
    this.lastFight = c.time;
    res.hit = true;
    res.x = b.x;
    res.y = b.y + b.h * 0.8;
    res.z = b.z;
    const dmg = mod ? mod.dmg : kind === "haymaker" ? 2.6 : kind === "punch" ? 1 : 0.4;
    const push = mod ? mod.push : kind === "shove" ? 3.2 : kind === "haymaker" ? 2.2 : 1.1;
    const f = this.start(b, "stagger", kind === "shove" ? 0.7 : 0.45);
    f.hp -= dmg;
    f.vx = fx * push;
    f.vz = fz * push;
    b.yaw = Math.atan2(fx, fz); // face the attacker
    if (b.kind === "deer") {
      res.burst = "*snort*";
      f.after = "charge";
      f.hp = 99;
      this.say(c, b, "…");
    } else if (f.hp <= 0) {
      // knocked down: topples backwards (head in the push direction), lies there, gets up
      f.mode = "down";
      f.t = 3.5 + this.rng.next() * 3 + GET_UP;
      f.after = this.reaction(b);
      f.back = true;
      f.feet = false;
      f.fa = new FallAnim(b.yaw, this.rng.next(), null);
      f.faT = c.time;
      f.fa.kick(1 + push * 0.8);
      f.vx = fx * push * 1.2;
      f.vz = fz * push * 1.2;
      res.knockedDown = true;
      res.burst = mod ? mod.burst : this.rng.pick(BURSTS);
      if (this.rng.chance(0.6)) this.say(c, b, this.rng.pick(DOWN));
    } else {
      f.after = this.reaction(b);
      res.burst = mod ? mod.burst : this.rng.pick(BURSTS);
      if (this.rng.chance(0.5)) this.say(c, b, f.after === "flee" ? this.rng.pick(FLEE) : this.rng.pick(ANGRY));
    }
    this.escalate(c, b);
    return res;
  }

  update(c: Ctx): void {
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
      const dx = c.px - b.x, dz = c.pz - b.z;
      const d = Math.hypot(dx, dz) || 1e-3;
      const toYaw = Math.atan2(-dx, -dz);
      const airborne = f.mode === "air" && ((f.hy ?? 0) > 0.001 || (f.vy ?? 0) > 0);
      if (f.mode === "air" || f.mode === "down") {
        // on the ground: a body sliding / tumbling over snow (friction ~0.6 g, more when fast)
        if (!airborne) {
          const v = Math.hypot(f.vx, f.vz);
          if (v > 1e-4) {
            const nv = Math.max(0, v - (f.mode === "air" ? 6 + 0.04 * v * v : 5) * dt);
            f.vx *= nv / v;
            f.vz *= nv / v;
          }
        }
      } else {
        const k = Math.exp(-5 * dt);
        f.vx *= k;
        f.vz *= k;
      }
      if (!Number.isFinite(f.vx + f.vz)) f.vx = f.vz = 0;
      let mx = f.vx * dt, mz = f.vz * dt;
      switch (f.mode) {
        case "air": {
          if (airborne) {
            f.vy = (f.vy ?? 0) - G * dt;
            f.hy = (f.hy ?? 0) + f.vy * dt;
          }
          // into a wall: the body stops dead against it and drops
          AIR.set(b.x + mx, 0, b.z + mz);
          if (c.world.collide(AIR, b.r * 0.6)) {
            mx = mz = 0;
            f.vx *= -0.1;
            f.vz *= -0.1;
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
            f.t = Math.max(f.t, 2.5) + GET_UP;
            if (!f.landed) this.onLand?.(b, true);
            if (b.kind !== "deer") {
              if (this.rng.chance(0.6)) this.say(c, b, this.rng.pick(DOWN));
            } else f.t = Math.min(f.t, 1.2);
          }
          break;
        }
        case "stagger":
          if (f.t <= 0) {
            f.mode = f.after ?? "angry";
            f.t = f.mode === "flee" ? 6 : f.mode === "charge" ? 6 : 18;
            f.swing = -0.4;
          }
          break;
        case "down":
          if (f.t <= 0) {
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
          if (this.playerDown || c.pmode === "inside" || c.pmode === "drive") {
            if (f.t > 3) f.t = 3;
          } else if (d > 1.05) {
            const sp = b.kind === "bouncer" ? 3.4 : b.kind === "patrol" ? 4 : 3 - (b.drunk ?? 0);
            mx += (dx / d) * sp * dt;
            mz += (dz / d) * sp * dt;
          }
          if (f.swing < 0) f.swing = Math.min(0, f.swing + dt);
          else if (f.swing > 0) {
            f.swing -= dt;
            if (f.swing <= 0) {
              f.swing = -1.1 - this.rng.next() * 0.8;
              if (d < 1.6 && !this.playerDown && c.pmode !== "inside") {
                const by = b.kind === "bouncer" ? "bouncer" : b.kind === "patrol" ? "patrol" : "person";
                const strength = by === "bouncer" ? 3 : by === "patrol" ? 2 : this.rng.chance(0.25) ? 2 : 1;
                this.onPlayerHit?.({
                  strength, dx: dx / d, dz: dz / d, by,
                  text: by === "bouncer" ? "The bouncer lifts you like a sack of potatoes and throws you into a snowbank." : by === "patrol" ? "Ski patrol tackles you. Textbook technique, honestly." : "",
                });
                if (by === "bouncer") {
                  f.mode = "flee"; // walk back to the door
                  f.t = 0.01;
                }
              }
            }
          } else if (d < 1.35 && !this.playerDown) f.swing = 0.38; // wind up
          if (f.t <= 0 || d > 28 || f.age > 40) b.fight = null;
          break;
        }
      }
      if ((mx || mz) && b.fight?.mode !== "air") {
        // chasing / fleeing on foot: slide along walls instead of walking through buildings
        AIR.set(b.x + mx, 0, b.z + mz);
        c.world.collide(AIR, Math.max(0.3, b.r));
        if (Number.isFinite(AIR.x) && Number.isFinite(AIR.z)) {
          b.x = AIR.x;
          b.z = AIR.z;
        }
      } else {
        b.x += mx;
        b.z += mz;
      }
      b.y = c.world.heightAt(b.x, b.z) + (b.fight?.mode === "air" ? b.fight.hy ?? 0 : 0);
      if (b.fight === null) this.list.splice(i, 1);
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
      FIN.air = f.mode === "air" ? f.hy ?? 0 : 0;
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
        walkPose(p, t * 11 + seed, 4.2);
        p.torsoPitch += 0.15; // leaning into the run
        p.headYaw = Math.sin(t * 1.7 + seed) * 0.6; // glancing back
        break;
      case "charge":
        return false; // deer use their own animation
      case "angry": {
        const moving = true;
        walkPose(p, t * 8 + seed, moving ? 2.4 : 0);
        // boxing guard, then a big wind-up and swing
        p.shL = p.shR = 1.25;
        p.elbowL = p.elbowR = 1.9;
        p.armOutL = p.armOutR = 0.1;
        p.torsoPitch = 0.15;
        if (f.swing > 0) {
          const w = 1 - f.swing / 0.38;
          p.shR = 0.5 + w * 0.2;
          p.elbowR = 2.2;
          p.torsoYaw = -0.6 * w;
        } else if (f.swing < -0.8) {
          p.shR = 1.6;
          p.elbowR = 0.15;
          p.torsoYaw = 0.5;
        }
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

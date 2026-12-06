/**
 * Scripted characters for happenings (spectators, instructors, racers, Santa, tourists, polttarit…),
 * drawn through the NPC system's character batch (NpcSystem.extras hook) so they cost no extra draw
 * calls. Actors are persistent per key so brawls / talking keep working on them.
 */
import { crashPose, drunkOverlay, idlePose, seatedPose, skiPose, stridePhase, walkPose } from "../npc/anim";
import { lodFor, unseen, type Body, type Ctx } from "../npc/common";
import type { Brawl } from "../npc/fight";
import { makeLook, type Outfit } from "../npc/look";
import { newPose, type Look } from "../npc/rig";
import { Rng } from "../npc/rng";
import type { Role } from "../npc/talk";
import { OUT as WALL, wallsOf } from "../npc/walls"; // (navcol) actors never stand / walk inside a building

export type Act = "idle" | "walk" | "ski" | "sit" | "cheer" | "point" | "dance" | "shovel" | "torch" | "phone" | "wave" | "lie";

export interface Actor extends Body {
  look: Look;
  act: Act;
  seed: number;
  phase: number;
  speed: number;
  /** seen this frame (else dropped) */
  live: boolean;
  /** for "point": world target direction (yaw) */
  aim: number;
  variant: number;
  /** never a body: a scripted figure that cannot step aside, on a line players ski along (the torchlight descent) */
  soft?: boolean;
  /** seconds spent walking off after its happening stopped placing it (removed once unseen) */
  leaving?: number;
  /** not drawn until its spot has been out of view once (a newcomer who must not pop up in sight) */
  hidden?: boolean;
  /** last drawn position and the smoothed ground speed measured from it (drives the walk cycle) */
  lx?: number;
  lz?: number;
  gsp?: number;
}

export class Actors {
  private map = new Map<string, Actor>();
  private pose = newPose();
  brawl: Brawl | null = null;
  /** true while an ended happening's props are drawn: get() places nobody, set() is a no-op (its actors walk off) */
  ghost = false;
  private stub: Actor | null = null;

  /**
   * Get (or create) the actor for key. `make` decides the outfit on first use. `hidden`: a new actor is not drawn
   * until its spot is out of view once, so it never pops up in sight.
   */
  get(key: string, outfit: Outfit, role: Role, tweak?: (l: Look, r: Rng) => void, hidden = false): Actor {
    let a = this.map.get(key);
    // wind-down of an ended happening (EventSystem linger): hand out a throwaway, nobody gets placed
    if (this.ghost) return a ?? (this.stub ??= this.make("stub", "street", "tourist"));
    if (!a) {
      a = this.make(key, outfit, role, tweak);
      if (hidden) a.hidden = true;
      this.map.set(key, a);
    }
    a.live = true;
    a.leaving = undefined;
    return a;
  }

  private make(key: string, outfit: Outfit, role: Role, tweak?: (l: Look, r: Rng) => void): Actor {
    let h = 2166136261;
    for (let i = 0; i < key.length; i++) h = Math.imul(h ^ key.charCodeAt(i), 16777619);
    const r = new Rng(h >>> 0);
    const look = makeLook(r, outfit);
    tweak?.(look, r);
    return {
      x: 0,
      y: 0,
      z: 0,
      yaw: 0,
      r: 0.38,
      h: 1.95 * look.scale,
      role,
      look,
      act: "idle",
      seed: r.next() * 100,
      phase: r.next() * 6,
      speed: 0,
      live: true,
      aim: 0,
      variant: r.int(5),
      kind: outfit === "kid" ? "kid" : "person",
      fight: null,
      friends: null,
      drunk: 0,
    };
  }

  /** Place an actor this frame. Skips position updates while it is in a brawl (fight.ts moves it). */
  set(a: Actor, x: number, y: number, z: number, yaw: number, act: Act, speed = 0): void {
    if (a.fight || this.ghost) return;
    a.x = x;
    a.y = y;
    a.z = z;
    a.yaw = yaw;
    a.act = act;
    a.speed = speed;
  }

  /** (busfix) Take an actor out at once: it went in through a door (like a pedestrian entering a venue), no walking off. */
  remove(key: string): void {
    const a = this.map.get(key);
    if (a && !a.fight) this.map.delete(key);
  }

  /** Start of frame: mark everything stale. */
  begin(): void {
    for (const a of this.map.values()) a.live = false;
  }
  /** End of frame: actors nobody placed walk off (draw() removes them once out of view, or after 60 s). */
  end(): void {
    for (const a of this.map.values()) if (!a.live && !a.fight && a.leaving === undefined) a.leaving = 0;
  }

  get count(): number {
    return this.map.size;
  }

  /** NpcSystem.extras callback. */
  draw = (c: Ctx): void => {
    const pose = this.pose;
    for (const [k, a] of this.map) {
      if (!a.live && !a.fight && a.leaving !== undefined) {
        // its happening ended (or moved on): never pop out in view, walk away and vanish once unseen
        if (a.leaving > 60 || unseen(c, a.x, a.y, a.z)) {
          this.map.delete(k);
          continue;
        }
        if (a.leaving === 0) a.yaw += Math.PI * (0.6 + (a.seed % 0.8));
        a.leaving += c.dt;
        a.act = "walk";
        a.speed = 1.3;
        a.x += -Math.sin(a.yaw) * 1.3 * c.dt;
        a.z += -Math.cos(a.yaw) * 1.3 * c.dt;
        if (wallsOf(c.world).pushOut(a.x, a.z, 0.35)) {
          // (navcol) walked into a wall: slide along it and turn away from it
          a.x = WALL.x;
          a.z = WALL.z;
          a.yaw = Math.atan2(-WALL.nx, -WALL.nz) + (a.seed % 1 < 0.5 ? 0.9 : -0.9);
        }
        a.y = c.world.heightAt(a.x, a.z);
      } else if (!a.live && !a.fight) continue;
      if (a.hidden) {
        if (!unseen(c, a.x, a.y, a.z)) continue;
        a.hidden = false;
      }
      // (navcol) scripted spots / routes (spectator rings, polttarit, celebrity entourage) can clip a facade: push out.
      // Kinematic placement each frame, so this is visual only (positions stay deterministic for multiplayer).
      if (!a.fight && a.act !== "ski" && wallsOf(c.world).pushOut(a.x, a.z, 0.3)) {
        a.x = WALL.x;
        a.z = WALL.z;
        a.y = c.world.heightAt(a.x, a.z);
      }
      // skiing past on a scripted line, or soft, they are not bodies: a player skiing with them is not knocked down
      // by someone who cannot step aside
      if (!a.soft && a.act !== "ski" && a.act !== "lie") c.bodies.push(a);
      const lod = lodFor(c, a.x, a.y, a.z);
      if (lod < 0) continue;
      if (this.brawl && this.brawl.pose(a, pose, c.time)) {
        c.batch.add(a.x, a.y, a.z, a.yaw, pose, a.look, lod);
        continue;
      }
      const t = c.time;
      // walk cycle: happenings place actors by game time, so measure the ground actually covered (smoothed,
      // the placement can step with the sim ticks) and advance the phase by it: feet stay planted (src/npc/anim.ts)
      const sc = a.look.scale || 1;
      if (c.dt > 0) {
        const moved = a.lx === undefined ? 0 : Math.hypot(a.x - a.lx, a.z - (a.lz ?? a.z));
        const v = Number.isFinite(moved) && moved < 15 * c.dt + 0.5 ? moved / c.dt : a.speed; // teleport: nominal
        a.gsp = Math.min(8, (a.gsp ?? a.speed) + (v - (a.gsp ?? a.speed)) * Math.min(1, c.dt * 4));
        a.lx = a.x;
        a.lz = a.z;
      }
      const gsp = (a.gsp ?? 0) / sc;
      if (a.act === "walk") a.phase = (a.phase + stridePhase(gsp * c.dt, Math.max(0.3, gsp))) % (Math.PI * 200);
      switch (a.act) {
        case "walk":
          walkPose(pose, a.phase, gsp);
          break;
        case "ski":
          // (skiers) carving sway only while actually moving: a racer braking into the finish pen / standing used
          // to keep rocking ±20° at a standstill
          skiPose(pose, Math.sin(t * 1.3 + a.seed) * 0.35 * Math.min(1, Math.max(0, ((a.gsp ?? a.speed) - 1.5) / 4)), 0.1, 0, -0.25, t, a.seed);
          break;
        case "torch":
          skiPose(pose, Math.sin(t * 1.3 + a.seed) * 0.3 * Math.min(1, Math.max(0, ((a.gsp ?? a.speed) - 1.5) / 4)), 0, 0.2, -0.25, t, a.seed); // (skiers) no sway when stopped
          pose.shR = 2.7;
          pose.elbowR = 0.2;
          pose.armOutR = 0.15;
          pose.poleR = 0;
          break;
        case "sit":
          seatedPose(pose, t, a.seed, false);
          break;
        case "cheer": {
          idlePose(pose, t, 0, a.seed);
          const j = Math.max(0, Math.sin(t * 5 + a.seed));
          pose.shL = 2.5 + Math.sin(t * 7 + a.seed) * 0.3;
          pose.shR = 2.5 - Math.sin(t * 7 + a.seed) * 0.3;
          pose.elbowL = pose.elbowR = 0.3;
          pose.rootY = j * 0.12;
          pose.expr = 1;
          break;
        }
        case "point":
          idlePose(pose, t, 2, a.seed);
          pose.shR = 2.3;
          pose.elbowR = 0.05;
          pose.armOutR = 0.1;
          pose.headPitch = -0.55;
          pose.headYaw = 0;
          pose.expr = 1;
          break;
        case "dance": {
          idlePose(pose, t, 1, a.seed);
          const b = t * 4 + a.seed;
          pose.rootY = Math.abs(Math.sin(b)) * 0.15;
          pose.torsoRoll = Math.sin(b) * 0.2;
          pose.shL = 1.5 + Math.sin(b * 0.5) * 1.2;
          pose.shR = 1.5 - Math.sin(b * 0.5) * 1.2;
          pose.kneeL = pose.kneeR = 0.3 + Math.abs(Math.sin(b)) * 0.3;
          pose.expr = 2;
          break;
        }
        case "shovel": {
          idlePose(pose, t, 0, a.seed);
          const ph = (t * 0.7 + a.seed) % 1;
          const s = ph < 0.55 ? ph / 0.55 : 1 - (ph - 0.55) / 0.45;
          pose.shovel = true;
          pose.torsoPitch = 0.65 - s * 0.5;
          pose.torsoYaw = s * 0.7;
          pose.kneeL = pose.kneeR = 0.45 - s * 0.3;
          pose.shR = 0.7 + s * 0.5;
          pose.elbowR = 0.5;
          pose.poleR = -1.2 + s * 0.4;
          pose.shL = 0.95 + s * 0.4;
          pose.elbowL = 0.9;
          break;
        }
        case "phone":
          idlePose(pose, t, 4, a.seed);
          pose.shR = 2.2;
          pose.elbowR = 0.4;
          break;
        case "wave":
          idlePose(pose, t, 0, a.seed);
          pose.shR = 2.6;
          pose.armOutR = 0.4 + Math.sin(t * 8 + a.seed) * 0.35;
          pose.elbowR = 0.3;
          pose.expr = 2;
          break;
        case "lie":
          crashPose(pose, 0, t, 0);
          break;
        default:
          idlePose(pose, t, a.variant, a.seed);
      }
      if ((a.drunk ?? 0) > 0) drunkOverlay(pose, a.drunk!, t, a.seed);
      c.batch.add(a.x, a.y, a.z, a.yaw, pose, a.look, lod);
    }
  };
}

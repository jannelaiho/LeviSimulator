import { IDLE_CHAT, crashPose, drunkOverlay, idlePose, seatedPose, skiPose, stridePhase, walkPose } from "../npc/anim";
import { shovelPose } from "../player/shovelPose";
import { lodFor, unseen, type Body, type Ctx } from "../npc/common";
import type { Brawl } from "../npc/fight";
import { makeLook, type Outfit } from "../npc/look";
import { HELD_TORCH, newPose, torchTip, type HandPose, type Look, type Pose } from "../npc/rig";
import { Rng } from "../npc/rng";
import type { Role } from "../npc/talk";
import { touchesSolid } from "../world/standingRoom";
import { APART_M, nearestSpot, ROOM_M, type Solid, type Watcher } from "./watchers";
import { OUT as WALL, wallsOf } from "../npc/walls"; // actors never stand / walk inside a building

export type Act = "idle" | "walk" | "ski" | "sit" | "cheer" | "point" | "dance" | "shovel" | "torch" | "phone" | "wave" | "lie" | "hurt" | "kneel" | "ride";

export interface Actor extends Body {
  look: Look;
  act: Act;
  seed: number;
  phase: number;
  speed: number;
  live: boolean;
  aim: number;
  variant: number;
  soft?: boolean;
  /** stands exactly where it was put, also when that is inside a building */
  pinned?: boolean;
  plough?: number;
  leaving?: number;
  /** another player may be watching: it does not go while only this player looks away */
  watched?: boolean;
  /** Poses this one in its own way instead of by `act`. */
  own?: (pose: Pose, a: Actor, time: number, speed: number) => void;
  lx?: number;
  lz?: number;
  gsp?: number;
  watching?: Watcher["watching"];
  /** how far the vehicle under a rider points up the slope */
  pitch?: number;
  /** where it stands instead of the place it was given, when that is taken */
  aside?: Aside;
  /** seconds until somebody who leaves looks again where to go */
  looks?: number;
  /** the way somebody who leaves turns to */
  goes?: number;
  wants?: number;
  /** seconds until they turn back to it after going round something */
  round?: number;
  /** how many times they have had to go round something */
  detours?: number;
  /** where the torch burns, from the feet */
  flame?: { x: number; y: number; z: number };
}

interface Aside {
  /** how far it stands from its given place now */
  x: number;
  z: number;
  /** the given place, and how far from it there is room */
  forX: number;
  forZ: number;
  toX: number;
  toZ: number;
  market: readonly number[] | undefined;
  frames: number;
}

const LEAVE_MPS = 1.3;
const LEAVE_ROOM_M = 0.35;
const LEAVE_LOOKS_M = [0.45, 0.9];
const LEAVE_FAR_LOOKS_M = [0.45, 0.9, 1.6, 2.4, 3.2, 4];
const LEAVE_LOOK_S = 0.15;
const LEAVE_ROUND_S = 1.5;
const LEAVE_GIVES_IN = 0.1;
const LEAVE_PATIENCE = 5;
const LEAVE_GIVES_UP = 0.6;
const LEAVE_TURN = 7;
const LEAVE_TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3, Math.PI];
const ASIDE_MPS = 1.2;
/** A happening's own props are solid from the end of its first frame. */
const SETTLED_FRAMES = 3;

/** Everybody of a happening who was drawn in this frame and in the last one. */
let present: Actor[] = [];
let presentBefore: Actor[] = [];
let presentAt = Number.NaN;

function isPresent(c: Ctx, a: Actor): void {
  if (c.dt === 0) return;
  if (presentAt !== c.time) {
    [present, presentBefore] = [presentBefore, present];
    present.length = 0;
    presentAt = c.time;
  }
  present.push(a);
}

const TOUCHING_M = 0.6;

function leaveOther(a: Actor, others: readonly { x: number; z: number }[]): boolean {
  for (const b of others) {
    if (b === a || (b.x - a.x) ** 2 + (b.z - a.z) ** 2 > TOUCHING_M ** 2) continue;
    a.goes = Math.atan2(b.x - a.x, b.z - a.z);
    return true;
  }
  return false;
}

const nears = (bx: number, bz: number, room: number, a: Actor, x: number, z: number): boolean => {
  const d2 = (bx - x) ** 2 + (bz - z) ** 2;
  return d2 < room * room && d2 < (bx - a.x) ** 2 + (bz - a.z) ** 2;
};

const meets = (a: Actor, others: readonly Body[], x: number, z: number): boolean => {
  for (const b of others) if (b !== a && nears(b.x, b.z, b.r + LEAVE_ROOM_M, a, x, z)) return true;
  return false;
};

function wayIsFree(c: Ctx, a: Actor, yaw: number, looks = LEAVE_LOOKS_M): boolean {
  for (const far of looks) {
    const x = a.x - Math.sin(yaw) * far,
      z = a.z - Math.cos(yaw) * far;
    if (touchesSolid(c.world, x, z, LEAVE_ROOM_M) || nears(c.px, c.pz, APART_M, a, x, z)) return false;
    if (meets(a, c.bodies, x, z) || meets(a, presentBefore, x, z)) return false;
  }
  return true;
}

const LEAVE_S = 60;
const LEAVE_MOST_S = 75;
const LEAVE_NEAR_M = 45;

const outOfTime = (c: Ctx, a: Actor): boolean =>
  a.leaving! > LEAVE_MOST_S || (a.leaving! > LEAVE_S && (a.x - c.px) ** 2 + (a.z - c.pz) ** 2 > LEAVE_NEAR_M ** 2);

function walkAway(c: Ctx, a: Actor): void {
  if (a.leaving === 0) {
    a.goes = a.wants = a.yaw + Math.PI * (0.6 + (a.seed % 0.8));
    a.looks = a.round = a.detours = 0;
    a.soft = false;
  }
  a.leaving! += c.dt;
  a.act = "walk";
  a.looks! -= c.dt;
  if (a.looks! <= 0) {
    a.looks = LEAVE_LOOK_S;
    a.round! -= LEAVE_LOOK_S;
    if (a.round! <= 0 && wayIsFree(c, a, a.wants!, LEAVE_FAR_LOOKS_M)) a.goes = a.wants;
    if (!leaveOther(a, presentBefore)) leaveOther(a, c.bodies);
    for (const turn of LEAVE_TURNS)
      if (wayIsFree(c, a, a.goes! + turn)) {
        a.goes! += turn;
        if (turn) {
          a.round = LEAVE_ROUND_S;
          a.detours!++;
          a.wants! += Math.atan2(Math.sin(a.goes! - a.wants!), Math.cos(a.goes! - a.wants!)) * (a.detours! > LEAVE_PATIENCE ? LEAVE_GIVES_UP : LEAVE_GIVES_IN);
        }
        break;
      }
  }
  const off = Math.atan2(Math.sin(a.goes! - a.yaw), Math.cos(a.goes! - a.yaw));
  const most = LEAVE_TURN * c.dt;
  a.yaw += Math.max(-most, Math.min(most, off));
  a.speed = LEAVE_MPS * Math.max(0, Math.cos(off));
  a.x -= Math.sin(a.yaw) * a.speed * c.dt;
  a.z -= Math.cos(a.yaw) * a.speed * c.dt;
  if (wallsOf(c.world).pushOut(a.x, a.z, 0.35)) {
    a.x = WALL.x;
    a.z = WALL.z;
    a.goes = a.wants = Math.atan2(-WALL.nx, -WALL.nz) + ((a.look.seed ?? 0) < 0.5 ? 0.9 : -0.9);
  }
  a.y = c.world.heightAt(a.x, a.z);
}

function trackGroundSpeed(c: Ctx, a: Actor): void {
  const moved = a.lx === undefined ? 0 : Math.hypot(a.x - a.lx, a.z - (a.lz ?? a.z));
  const v = Number.isFinite(moved) && moved < 15 * c.dt + 0.5 ? moved / c.dt : a.speed;
  a.gsp = Math.min(8, (a.gsp ?? a.speed) + (v - (a.gsp ?? a.speed)) * Math.min(1, c.dt * 4));
  a.lx = a.x;
  a.lz = a.z;
}

function actPose(pose: Pose, a: Actor, t: number, gsp: number): void {
  if (a.own) return a.own(pose, a, t, gsp);
  switch (a.act) {
    case "walk":
      walkPose(pose, a.phase, gsp);
      break;
    case "ski":
      skiPose(pose, Math.sin(t * 1.3 + a.seed) * 0.35 * Math.min(1, Math.max(0, ((a.gsp ?? a.speed) - 1.5) / 4)), 0.1, a.plough ?? 0, -0.25, t, a.seed);
      break;
    case "torch":
      skiPose(pose, Math.sin(t * 1.3 + a.seed) * 0.3 * Math.min(1, Math.max(0, ((a.gsp ?? a.speed) - 1.5) / 4)), 0, 0.2, -0.25, t, a.seed);
      pose.shR = 2.7;
      pose.elbowR = 0.2;
      pose.armOutR = 0.15;
      pose.poles = false;
      (pose as HandPose).held = HELD_TORCH;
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
      shovelPose(pose, (t * 0.7 + a.seed) % 1, a.look.scale, a.look.bulk);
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
    case "hurt": {
      crashPose(pose, 0, t, 0);
      const w = Math.sin(t * 2.4 + a.seed);
      pose.shR = 2.6;
      pose.armOutR = 0.35 + w * 0.28;
      pose.elbowR = 0.5 + w * 0.2;
      pose.shL = 0.7;
      pose.armOutL = 0.25;
      pose.elbowL = 1.1;
      pose.hipR = 1.0;
      pose.kneeR = 1.35;
      pose.hipL = 0.1;
      pose.kneeL = 0.15;
      pose.headYaw = 0.5 + Math.sin(t * 0.7 + a.seed) * 0.25;
      pose.headPitch = 0.15;
      pose.expr = 1;
      break;
    }
    case "kneel":
      idlePose(pose, t, 0, a.seed);
      pose.crouch = 0.55;
      pose.hipL = 1.5;
      pose.kneeL = 1.5;
      pose.hipR = 0.25;
      pose.kneeR = 1.75;
      pose.torsoPitch = 0.55;
      pose.shL = pose.shR = 1.25;
      pose.elbowL = pose.elbowR = 0.5;
      pose.headPitch = 0.35;
      break;
    case "ride":
      seatedPose(pose, t, a.seed, false);
      pose.rootPitch = a.pitch ?? 0;
      pose.crouch = 0.14;
      pose.torsoPitch = 0.28;
      pose.shL = pose.shR = 1.15;
      pose.elbowL = pose.elbowR = 0.45;
      pose.fistL = pose.fistR = 0.9;
      pose.armOutL = pose.armOutR = 0.2;
      pose.legOutL = pose.legOutR = 0.2;
      pose.headYaw = 0;
      pose.headPitch = -0.1;
      break;
    default:
      idlePose(pose, t, a.variant || IDLE_CHAT, a.seed);
  }
}

export interface Clearing {
  solid: Solid;
  heightAt: (x: number, z: number) => number;
  market: readonly number[] | undefined;
  dt: number;
}

export class Actors {
  private map = new Map<string, Actor>();
  private pose = newPose();
  brawl: Brawl | null = null;
  ghost = false;
  /** right after somebody near is drawn, with the pose they got */
  onDrawn: ((key: string, a: Actor, pose: Pose) => void) | null = null;
  private stub: Actor | null = null;

  get(key: string, outfit: Outfit, role: Role, tweak?: (l: Look, r: Rng) => void): Actor {
    let a = this.map.get(key);
    if (this.ghost) return a ?? (this.stub ??= this.make("stub", "street", "tourist"));
    if (!a) {
      a = this.make(key, outfit, role, tweak);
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

  set(a: Actor, x: number, y: number, z: number, yaw: number, act: Act, speed = 0): void {
    if (a.fight || this.ghost) return;
    a.x = x;
    a.y = y;
    a.z = z;
    a.yaw = yaw;
    a.act = act;
    a.speed = speed;
  }

  /**
   * Like `set`, for somebody who must not end up inside a thing or another one: who stands gets the nearest spot with
   * room, and who walks comes back to the given way.
   */
  setClear(a: Actor, x: number, z: number, yaw: number, act: Act, speed: number, by: Clearing, sunk = 0): void {
    if (a.fight || this.ghost) return;
    const stands = act !== "walk";
    const s = (a.aside ??= { x: 0, z: 0, forX: Number.NaN, forZ: 0, toX: 0, toZ: 0, market: undefined, frames: 0 });
    const settling = s.frames < SETTLED_FRAMES;
    if (settling) s.frames++;
    if (!stands) s.toX = s.toZ = 0;
    if (!stands) s.forX = Number.NaN;
    else if (settling || s.forX !== x || s.forZ !== z || s.market !== by.market) {
      s.forX = x;
      s.forZ = z;
      s.market = by.market;
      const [sx, sz] = nearestSpot(x, z, (px, pz) => !by.solid(px, pz, ROOM_M) && !this.standsNear(a, px, pz));
      s.toX = sx - x;
      s.toZ = sz - z;
    }
    const dx = s.toX - s.x,
      dz = s.toZ - s.z,
      d = Math.hypot(dx, dz);
    const k = settling || d < 1e-3 ? 1 : Math.min(1, (ASIDE_MPS * by.dt) / d);
    s.x += dx * k;
    s.z += dz * k;
    const y = by.heightAt(x + s.x, z + s.z) - sunk;
    if (stands && k < 1) this.set(a, x + s.x, y, z + s.z, Math.atan2(-dx, -dz), "walk", ASIDE_MPS);
    else this.set(a, x + s.x, y, z + s.z, yaw, act, speed);
  }

  private standsNear(a: Actor, x: number, z: number): boolean {
    for (const o of this.map.values()) {
      const s = o.aside;
      const steps = s !== undefined && !Number.isNaN(s.forX);
      if (o === a || !o.live || (o.act === "walk" && !steps)) continue;
      const ox = s ? s.forX + s.toX : o.x,
        oz = s ? s.forZ + s.toZ : o.z;
      if ((ox - x) ** 2 + (oz - z) ** 2 < APART_M ** 2) return true;
    }
    return false;
  }

  remove(key: string): void {
    const a = this.map.get(key);
    if (a && !a.fight) this.map.delete(key);
  }

  placed(key: string): boolean {
    const a = this.map.get(key);
    return !!a && a.leaving === undefined;
  }

  has(key: string): boolean {
    return this.map.has(key);
  }

  begin(): void {
    for (const a of this.map.values()) a.live = false;
  }
  end(): void {
    for (const a of this.map.values()) if (!a.live && !a.fight && a.leaving === undefined) a.leaving = 0;
  }

  get count(): number {
    return this.map.size;
  }

  draw = (c: Ctx): void => {
    const pose = this.pose;
    for (const [k, a] of this.map) {
      if (!a.live && !a.fight && a.leaving !== undefined) {
        // its happening ended (or moved on): never pop out in view, walk away and vanish once unseen
        if (outOfTime(c, a) || (!a.watched && unseen(c, a.x, a.y, a.z))) {
          this.map.delete(k);
          continue;
        }
        walkAway(c, a);
      } else if (!a.live && !a.fight) continue;
      isPresent(c, a);
      if (!a.fight && !a.pinned && a.act !== "ski" && wallsOf(c.world).pushOut(a.x, a.z, 0.3)) {
        a.x = WALL.x;
        a.z = WALL.z;
        a.y = c.world.heightAt(a.x, a.z);
      }
      if (!a.soft && a.act !== "ski" && a.act !== "lie" && a.act !== "hurt" && a.act !== "ride") c.bodies.push(a);
      const lod = lodFor(c, a.x, a.y, a.z);
      if (lod < 0) continue;
      if (this.brawl && this.brawl.pose(a, pose, c.time)) {
        c.batch.add(a.x, a.y, a.z, a.yaw, pose, a.look, lod);
        continue;
      }
      const t = c.time;
      const sc = a.look.scale || 1;
      if (c.dt > 0) trackGroundSpeed(c, a);
      const gsp = (a.gsp ?? 0) / sc;
      if (a.act === "walk") a.phase = (a.phase + stridePhase(gsp * c.dt, Math.max(0.3, gsp))) % (Math.PI * 200);
      actPose(pose, a, t, gsp);
      if ((a.drunk ?? 0) > 0) drunkOverlay(pose, a.drunk!, t, a.seed);
      c.batch.add(a.x, a.y, a.z, a.yaw, pose, a.look, lod);
      if (lod < 2 && a.act === "torch") {
        a.flame ??= { x: 0, y: 0, z: 0 };
        a.flame.x = torchTip.x - a.x;
        a.flame.y = torchTip.y - a.y;
        a.flame.z = torchTip.z - a.z;
      }
      if (lod < 2) this.onDrawn?.(k, a, pose);
    }
  };
}

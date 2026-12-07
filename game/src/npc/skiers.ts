/**
 * Slope life: skiers and snowboarders carving S-turns down the real downhill pistes, ski-school
 * trains of kids in snowplough, the odd comedic wipe-out, and short queues at the busy lift bottoms.
 */
import * as THREE from "three";
import type { World } from "../types";
import type { Brawl } from "./fight";
import { boardOnShoulder, boardPose, crashPose, idlePose, skiPose, stridePhase, walkPose } from "./anim"; // (skiers) walk off the run-out
import { lodFor, slopeLife, spawnHidden, unseen, type Body, type Ctx } from "./common"; // (popin) spawnHidden
import { makeLook } from "./look";
import { newPose, type Look } from "./rig";
import { FallAnim, groundNormal, type FallInput } from "./ragdoll";
import { angDiff, clamp, hash01, Rng } from "./rng";
import type { Role } from "./talk";
import { spotFree } from "./walls"; // (navcol) no queue / selfie member inside a building
import { OUT as WALL, slideMove, wallsOf, type WallMem, type Walls } from "./walls"; // (skiers) run-out glide / walk-off never enters a building
import { forestRegistry } from "../world/trees"; // (skicol) tree trunks
import { liftTowers } from "../world/lifts"; // (skicol) lift pylons
import { wxCrowd } from "../weather/runtime"; // (wx) (season) crowds follow the weather and the season

/** (skicol) a collision of an NPC skier with the local player, for src/drive/impacts.ts (which owns the sim side) */
export interface SkierHit {
  /** the NPC (so impacts can mark it as just hit) */
  b: Body;
  /** relative speed (m/s) and its direction (unit, NPC → player) */
  rel: number;
  ux: number;
  uz: number;
  /** NPC velocity (m/s) */
  vx: number;
  vz: number;
}
/** (skicol) relative speed above which an NPC skier hitting the player is a crash (both fall), m/s */
const SKICOL_CRASH = 4.2;
/** (skicol) lateral avoidance limit (m off its line) */
const AV_MAX = 9;
const GRID = 1024;
const CELL = 6;
const cellOf = (x: number, z: number) => ((Math.floor(x / CELL) * 73856093) ^ (Math.floor(z / CELL) * 19349663)) & (GRID - 1);

const STEP = 4;
/** seconds of a fall spent getting back up */
const FALL_UP = 1.4;
const FIN: FallInput = { vx: 0, vz: 0, air: 0, lieYaw: 0, back: true, getUp: -1, roll: true, nx: 0, ny: 1, nz: 0 };
const MAX_SKIERS = 160;
const SPAWN_R = 700;
const DESPAWN_R = 850;

interface Run {
  /** x, z triples… actually [x, z] pairs, resampled every STEP m, ordered downhill */
  pts: Float32Array;
  n: number;
  diff: string;
  /** continuation candidates: [runIndex, sampleIndex] pairs */
  next: number[];
  cx: number;
  cz: number;
  rad: number;
}

interface Skier extends Body, WallMem {
  active: boolean;
  /** visual offset that eases out after a jump in the run position (run hand-offs), so nobody teleports */
  jx: number;
  jz: number;
  look: Look;
  seed: number;
  run: number;
  s: number;
  v: number;
  vTarget: number;
  amp: number;
  wave: number;
  phase: number;
  base: number;
  yaw: number;
  yawRate: number;
  board: boolean;
  plough: boolean;
  /** >0 lying in the snow */
  fallT: number;
  fallStyle: number;
  /** the fall animation (src/npc/ragdoll.ts) while fallT > 0 */
  fa?: FallAnim | null;
  /** >0 stopped for a breather */
  restT: number;
  leader: Skier | null;
  lag: number;
  slope: number;
  edge: number;
  talkT: number;
  patrol: boolean;
  akja: boolean;
  victim: Look | null;
  groanT: number;
  /**
   * (skiers) run-out at the end of a run with no continuation: 0 on the piste, 1 braking (hockey stop / snowplough)
   * and gliding to its own free spot, 2 standing there, 3 skis off and walking to the lift queue / a hut door /
   * away, 4 waiting at the queue tail. Despawned once unseen in any of these.
   */
  out: number;
  /** (skiers) run-out goal (1: glide spot, 3: walk target) */
  gx: number;
  gz: number;
  /** (skiers) run-out timer (stand / give up walking) */
  outT: number;
  /** (skiers) 1 = the walk ends at a door: go inside (despawn) on arrival; 2 = queue tail: wait; 0 = just away */
  dest: number;
  /** (skiers) hockey-stop side (+1 / -1) */
  stopS: number;
  /** (skiers) rendered lean: f(speed, smoothed turn rate), clamped, low-passed, 0 when slow */
  leanS: number;
  /** (skiers) walk cycle phase */
  wph: number;
  /** (skicol) lateral avoidance offset (m, added to its line) and the collision cooldown */
  av: number;
  hitCD: number;
  /** (skijam) walking away (dest 0): legs walked so far, and where the current leg started */
  legs: number;
  wx: number;
  wz: number;
}

interface QueueMember extends Body {
  look: Look;
  yaw: number;
  seed: number;
  board: boolean;
  /** 0 queue, 1 selfie taker, 2 posing for the selfie */
  act: number;
}

const pt = [0, 0, 0, 0];
// (skicol) lines
const HIT_ANGRY = ["Hey! Watch it!", "Varo!! (Look out!)", "Are you blind?!", "Get off the piste!", "Perkele!", "You can't just STAND there!"];
const HIT_KID = ["Waaah!", "MUMMY!", "You knocked me over!", "Again! …no wait, ow."];
const HIT_SOFT = ["Oops, sorry!", "Anteeksi! (Sorry!)", "Excuse me!", "Whoa, close one!", "Hey, careful!"];
const NPC_NPC = ["Hey! Watch it!", "Varo!", "Track left!!", "Learn to ski!", "Sorry, sorry!"];
const PATROL_RED = new THREE.Color("#d0141a");
const PATROL_BLACK = new THREE.Color("#18191c");
const AKJA = new THREE.Color("#ff5a14");

export class Skiers {
  private runs: Run[] = [];
  private skiers: Skier[] = [];
  private rng: Rng;
  private pose = newPose();
  private queues = new Map<string, QueueMember[]>();
  private views = new Map<string, QueueMember[]>();
  private spots: number[] = [];
  private hot: number[] = [];
  brawl: Brawl | null = null;

  constructor(
    private world: World,
    seed: number,
  ) {
    this.rng = new Rng(seed);
    const f = world.features;
    for (const p of f.pistes) {
      if (p.type !== "downhill" || p.area || p.points.length < 2) continue;
      // resample
      const raw: number[] = [];
      let carry = 0;
      for (let i = 1; i < p.points.length; i++) {
        const [ax, az] = p.points[i - 1];
        const [bx, bz] = p.points[i];
        const L = Math.hypot(bx - ax, bz - az);
        if (L < 1e-3) continue;
        for (let s = carry; s < L; s += STEP) raw.push(ax + ((bx - ax) * s) / L, az + ((bz - az) * s) / L);
        carry = STEP - ((L - carry) % STEP);
        if (carry >= STEP) carry -= STEP;
      }
      const last = p.points[p.points.length - 1];
      raw.push(last[0], last[1]);
      const n = raw.length / 2;
      if (n < 6) continue;
      const h0 = world.heightAt(raw[0], raw[1]);
      const h1 = world.heightAt(raw[raw.length - 2], raw[raw.length - 1]);
      if (Math.abs(h0 - h1) < 8) continue; // flat connector: skip
      const pts = new Float32Array(raw.length);
      if (h0 >= h1) pts.set(raw);
      else
        for (let i = 0; i < n; i++) {
          pts[i * 2] = raw[(n - 1 - i) * 2];
          pts[i * 2 + 1] = raw[(n - 1 - i) * 2 + 1];
        }
      let cx = 0,
        cz = 0;
      for (let i = 0; i < n; i++) {
        cx += pts[i * 2];
        cz += pts[i * 2 + 1];
      }
      cx /= n;
      cz /= n;
      let rad = 0;
      for (let i = 0; i < n; i++) rad = Math.max(rad, Math.hypot(pts[i * 2] - cx, pts[i * 2 + 1] - cz));
      this.runs.push({ pts, n, diff: p.difficulty, next: [], cx, cz, rad });
    }
    // continuation: where a run ends near another run (start or middle), carry on down that one
    for (let a = 0; a < this.runs.length; a++) {
      const A = this.runs[a];
      const ex = A.pts[(A.n - 1) * 2],
        ez = A.pts[(A.n - 1) * 2 + 1];
      const eh = world.heightAt(ex, ez);
      for (let b = 0; b < this.runs.length; b++) {
        if (a === b) continue;
        const B = this.runs[b];
        if (Math.hypot(B.cx - ex, B.cz - ez) > B.rad + 30) continue;
        let bj = -1,
          bd = 30 * 30;
        for (let j = 0; j < B.n - 4; j++) {
          const d = (B.pts[j * 2] - ex) ** 2 + (B.pts[j * 2 + 1] - ez) ** 2;
          if (d < bd) {
            bd = d;
            bj = j;
          }
        }
        if (bj < 0 || world.heightAt(B.pts[bj * 2], B.pts[bj * 2 + 1]) > eh + 3) continue;
        // (skijam) only a run that really carries on DOWN from here: was any run passing within 30 m, so two runs
        // sharing a bottom (most lift bases) were each other's continuation 16 m before the shared end, and every
        // skier arriving there looped through those last 16 m at full speed for as long as you watched: a growing
        // knot of skiers colliding and knocking each other down beside the lift queue. A strictly lower end also
        // makes a cycle impossible. Runs that lose their continuation are dead ends: the run-out below.
        const bex = B.pts[(B.n - 1) * 2],
          bez = B.pts[(B.n - 1) * 2 + 1];
        if ((B.n - 1 - bj) * STEP < 24 || Math.hypot(bex - ex, bez - ez) < 20 || world.heightAt(bex, bez) > eh - 0.3) continue;
        A.next.push(b, bj);
      }
    }
    for (let i = 0; i < MAX_SKIERS; i++) this.skiers.push(this.blank());
    // busy areas: the Front Slope base and the tops of the gondolas; viewpoints at lift tops and the summit
    this.hot.push(-1360, -1605);
    for (const l of f.lifts) {
      const n = l.points.length;
      const [tx, tz] = l.points[n - 1];
      if (l.type === "gondola") this.hot.push(tx, tz);
      if (l.type === "gondola" || l.type === "chair_lift") {
        const [px, pz] = l.points[n - 2];
        const d = Math.hypot(tx - px, tz - pz) || 1;
        this.spots.push(tx + ((tx - px) / d) * 22, tz + ((tz - pz) / d) * 22);
      }
    }
    for (const sp of f.spawns) if (sp.id === "summit") this.spots.push(sp.x, sp.z);
  }

  get activeCount(): number {
    let n = 0;
    for (const s of this.skiers) if (s.active) n++;
    return n;
  }
  get runLines(): Run[] {
    return this.runs;
  }
  get queueCount(): number {
    let n = 0;
    for (const q of this.queues.values()) n += q.length;
    return n;
  }

  private blank(): Skier {
    return {
      active: false,
      x: 0,
      y: 0,
      z: 0,
      r: 0.5,
      h: 1.9,
      role: "skier",
      look: makeLook(this.rng, "ski"),
      seed: 0,
      run: 0,
      s: 0,
      v: 0,
      vTarget: 8,
      amp: 4,
      wave: 22,
      phase: 0,
      base: 0,
      yaw: 0,
      yawRate: 0,
      board: false,
      plough: false,
      fallT: 0,
      fallStyle: 0,
      restT: 0,
      leader: null,
      lag: 0,
      slope: 0,
      edge: 0,
      talkT: 0,
      patrol: false,
      akja: false,
      victim: null,
      groanT: 0,
      kind: "person",
      fight: null,
      friends: null,
      jx: 0,
      jz: 0,
      out: 0,
      gx: 0,
      gz: 0,
      outT: 0,
      dest: 0,
      stopS: 1,
      leanS: 0,
      wph: 0, // (skiers)
      av: 0,
      hitCD: 0, // (skicol)
      legs: 0,
      wx: 0,
      wz: 0, // (skijam)
    };
  }

  /** centreline position at distance s along run */
  private at(run: Run, s: number, out: number[]): void {
    let f = s / STEP;
    f = clamp(f, 0, run.n - 1.001);
    const i = Math.floor(f),
      t = f - i;
    const p = run.pts;
    const ax = p[i * 2],
      az = p[i * 2 + 1],
      bx = p[i * 2 + 2],
      bz = p[i * 2 + 3];
    out[0] = ax + (bx - ax) * t;
    out[1] = az + (bz - az) * t;
    const l = Math.hypot(bx - ax, bz - az) || 1;
    out[2] = (bx - ax) / l;
    out[3] = (bz - az) / l;
  }

  private setup(sk: Skier, diff: string): void {
    const r = this.rng;
    const kidRun = diff === "novice" || diff === "easy";
    sk.board = r.chance(0.18);
    sk.plough = false;
    let role: Role = sk.board ? "boarder" : "skier";
    if (!sk.board && kidRun && r.chance(diff === "novice" ? 0.4 : 0.12)) {
      sk.plough = true;
      role = "kid";
      sk.look = makeLook(r, "kid");
      sk.look.hatType = 1;
    } else sk.look = makeLook(r, "ski");
    sk.role = role;
    const skill = r.next();
    const base = diff === "novice" ? 5 : diff === "easy" ? 8 : diff === "intermediate" ? 11 : 13;
    sk.vTarget = sk.plough ? r.range(2.5, 4.2) : base * (0.6 + skill * 0.75);
    sk.v = sk.vTarget * 0.7;
    sk.amp = sk.plough ? r.range(1, 2.5) : r.range(2.5, 7) * (sk.board ? 1.2 : 1);
    sk.wave = sk.plough ? r.range(10, 16) : r.range(14, 34) * (0.7 + skill * 0.5);
    sk.phase = r.next() * 6.28;
    sk.base = r.range(-6, 6);
    sk.seed = r.next() * 100;
    sk.fallT = 0;
    sk.restT = 0;
    sk.jx = sk.jz = 0;
    sk.leader = null;
    sk.talkT = 0;
    sk.patrol = false;
    sk.akja = false;
    sk.victim = null;
    sk.out = 0; // (skiers)
    sk.dest = 0; // (skijam) no stale "waiting at the queue" from its previous life
    sk.av = 0; // (skicol)
    sk.hitCD = 0;
    sk.leanS = 0;
    sk.wallT = 0;
    sk.fight = null;
    sk.friends = null;
    sk.kind = role === "kid" ? "kid" : "person";
    sk.h = 1.9 * sk.look.scale;
  }

  private spawn(sk: Skier, c: Ctx, initial: boolean): boolean {
    const r = this.rng;
    for (let tries = 0; tries < 10; tries++) {
      const ri = r.int(this.runs.length);
      const run = this.runs[ri];
      if (Math.hypot(run.cx - c.px, run.cz - c.pz) > SPAWN_R + run.rad) continue;
      const s = r.next() * (run.n - 2) * STEP * (initial ? 1 : 0.4);
      this.at(run, s, pt);
      const d = Math.hypot(pt[0] - c.px, pt[1] - c.pz);
      // (popin) out of sight now and over the next few seconds of camera travel (a car on the fell road, a fast skier)
      if (d > SPAWN_R || (!initial && (d < 120 || !spawnHidden(c, pt[0], this.world.heightAt(pt[0], pt[1]), pt[1], 760, 120)))) continue;
      let hot = 0;
      for (let h = 0; h < this.hot.length; h += 2) hot = Math.max(hot, Math.exp(-Math.hypot(pt[0] - this.hot[h], pt[1] - this.hot[h + 1]) / 380));
      if (r.next() > 0.3 + hot) continue;
      this.setup(sk, run.diff);
      sk.run = ri;
      sk.s = s;
      sk.x = pt[0];
      sk.z = pt[1];
      sk.y = this.world.heightAt(sk.x, sk.z);
      sk.yaw = Math.atan2(-pt[2], -pt[3]);
      sk.active = true;
      // ski school: instructor leading a train of kids in snowplough
      if (!sk.board && r.chance(0.06)) {
        // ski patrol: red jacket, white cross; sometimes towing a rescue sled with a groaning tourist
        sk.patrol = true;
        sk.role = "patrol";
        sk.kind = "patrol";
        sk.plough = false;
        sk.look = makeLook(r, "ski");
        sk.look.jacket = PATROL_RED;
        sk.look.pants = PATROL_BLACK;
        sk.look.hatType = 1;
        sk.look.hat = PATROL_RED;
        sk.look.scale = 1;
        if (r.chance(0.55)) {
          sk.akja = true;
          sk.look.gear = AKJA;
          sk.victim = makeLook(r, "ski");
          sk.vTarget = r.range(4.5, 6.5);
          sk.amp = 1.2;
          sk.wave = 30;
        } else sk.vTarget = r.range(9, 13);
        sk.h = 1.9;
        return true;
      }
      if ((run.diff === "novice" || run.diff === "easy") && r.chance(0.5)) {
        sk.board = false;
        sk.plough = false;
        sk.role = "instructor";
        sk.look = makeLook(r, "ski");
        sk.look.jacket = sk.look.pants.clone().setHex(0xd2232a); // ski-school red
        sk.look.hatType = 1;
        sk.vTarget = r.range(3, 4);
        sk.amp = 1.5;
        sk.wave = 14;
        let kids = 3 + r.int(5);
        // the whole train spawns unseen (the kids trail the instructor by up to ~25 m)
        if (!initial)
          for (let k = 1; k <= kids; k++) {
            this.at(run, Math.max(0, s - k * 3.2), pt);
            if (!spawnHidden(c, pt[0], this.world.heightAt(pt[0], pt[1]), pt[1], 760, 100)) {
              // (popin)
              kids = k - 1;
              break;
            }
          }
        const train: Skier[] = [sk];
        for (let k = 0; k < kids; k++) {
          const f = this.skiers.find((q) => !q.active);
          if (!f) break;
          this.setup(f, "novice");
          f.plough = true;
          f.board = false;
          f.role = "kid";
          f.look = makeLook(r, "kid");
          f.look.hatType = 1;
          f.leader = sk;
          f.kind = "kid";
          f.lag = (k + 1) * 3.2;
          f.run = ri;
          f.s = Math.max(0, s - f.lag);
          f.active = true;
          this.at(run, f.s, pt);
          f.x = pt[0];
          f.z = pt[1];
          f.y = this.world.heightAt(f.x, f.z);
          train.push(f);
        }
        for (const t of train) t.friends = train;
      }
      return true;
    }
    return false;
  }

  update(c: Ctx): void {
    if (!this.runs.length) return;
    const life = slopeLife(c.hour);
    this.budget = c.budget;
    // fewer skiers when the player is far from any run
    let near = 0;
    for (const run of this.runs) if (Math.hypot(run.cx - c.px, run.cz - c.pz) < SPAWN_R + run.rad) near++;
    const target = Math.min(MAX_SKIERS, Math.round(MAX_SKIERS * life * clamp(near / 25, 0, 1) * c.budget * wxCrowd("ski"))); // (wx) skiers leave the hill in a blizzard, pack it on a bluebird day
    let active = 0;
    for (const s of this.skiers) if (s.active) active++;
    const initial = !!c.fill && active < target; // (popin) fill anywhere only after a camera cut (was: whenever none were active, e.g. the lifts opening in view)
    for (let k = 0; k < (initial ? MAX_SKIERS : 3) && active < target; k++) {
      const s = this.skiers.find((q) => !q.active);
      if (!s) break;
      if (this.spawn(s, c, initial)) active = this.activeCount;
    }
    const dt = c.dt;
    this.colPrep(c, dt); // (skicol) skier grid + player velocity
    for (const sk of this.skiers) {
      if (!sk.active) continue;
      const dPl = Math.hypot(sk.x - c.px, sk.z - c.pz);
      const atEnd = !sk.leader && sk.s >= (this.runs[sk.run].n - 1) * STEP - 0.05 && !this.runs[sk.run].next.length;
      if (dPl > DESPAWN_R || ((atEnd || sk.out > 0 || (active > target + 5 && dPl > 200 && !sk.leader)) && unseen(c, sk.x, sk.y, sk.z, 760))) {
        this.kill(sk, c);
        active--;
        continue;
      }
      if (sk.fight) continue;
      sk.talkT -= dt;
      if (sk.akja && dPl < 45) {
        sk.groanT -= dt;
        if (sk.groanT <= 0) {
          sk.groanT = this.rng.range(4, 9);
          const fx = Math.sin(sk.yaw),
            fz = Math.cos(sk.yaw);
          c.say(
            this.rng.pick(["Owww… my knee…", "Is it broken? It feels broken.", "Tell my mother I did the black run!", "Not so fast!! OW!", "*groan*"]),
            sk.x + fx * 2.7,
            sk.y + 1,
            sk.z + fz * 2.7,
            true,
            "Skier",
          ); // (subtitles) who
        }
      }
      if (sk.out > 0) {
        // (skiers) past the end of the run: brake, glide to a free spot, then walk off (see runOut)
        this.runOut(sk, c, dt);
        continue;
      }
      const run = this.runs[sk.run];
      if (sk.leader) {
        if (!sk.leader.active || sk.leader.out > 0) {
          // (skijam) the instructor is in the run-out: the kids ski the last metres on their own and stop on their
          // own spots (was: the train froze in a line up the piste behind the end)
          sk.leader = null;
        } else if (sk.leader.run === sk.run) {
          // follow the instructor's line, a few metres behind
          const want = sk.leader.s - sk.lag;
          sk.v = clamp((want - sk.s) * 1.5 + sk.leader.v, 0, 6);
          if (sk.leader.fallT > 0 || sk.leader.restT > 0) sk.v = Math.max(0, sk.v * 0.5);
          sk.phase = sk.leader.phase - (sk.lag / sk.leader.wave) * Math.PI * 2;
          sk.amp = sk.leader.amp;
          sk.base = sk.leader.base;
        } else if (sk.s >= (run.n - 2) * STEP) {
          sk.run = sk.leader.run;
          sk.s = Math.max(0, sk.leader.s - sk.lag);
        }
      }
      if (sk.fallT > 0) {
        sk.fallT -= dt;
        // sliding on the snow after losing the skis: friction, more when fast
        sk.v = Math.max(0, sk.v - (3.5 + 0.12 * sk.v) * dt);
      } else if (sk.restT > 0 || sk.talkT > 0) {
        sk.restT -= dt;
        sk.v = Math.max(0, sk.v - 6 * dt);
      } else if (!sk.leader) {
        sk.v += (sk.vTarget - sk.v) * Math.min(1, dt * 0.8);
        // random events
        const pFall = sk.plough ? 0.012 : sk.board ? 0.006 : 0.0025;
        // (skijam) no random wipe-outs on the last 60 m of a dead-end run (everybody is braking for the lift there)
        if (!(!run.next.length && (run.n - 1) * STEP - sk.s < 60) && this.rng.chance(pFall * dt * 4)) {
          sk.fallT = this.rng.range(2.5, 6);
          sk.fallStyle = sk.board ? 2 : this.rng.int(3);
        } else if (this.rng.chance(0.004 * dt * 4)) sk.restT = this.rng.range(4, 12);
      } else if (sk.plough && this.rng.chance(0.006 * dt * 4)) {
        sk.fallT = this.rng.range(2, 4);
        sk.fallStyle = 2;
      }
      sk.s += sk.v * dt;
      if (sk.v > 0.3) sk.phase += ((sk.v * dt) / sk.wave) * Math.PI * 2;
      if (
        !run.next.length &&
        !sk.leader &&
        sk.fallT <= 0 &&
        (run.n - 1) * STEP - sk.s < clamp((sk.v * sk.v) / 6.4 - 6, 8, 30) &&
        !unseen(c, sk.x, sk.y, sk.z, 760)
      ) {
        // (skijam) a dead-end run: start the run-out at braking distance from the end, not on its last point (was:
        // full speed to the end, then an instant drop to the run-out's speed limit, in the middle of whoever stood there)
        this.startRunOut(sk, run);
        continue;
      }
      if (sk.s >= (run.n - 1) * STEP - 0.01) {
        // continue on a connecting run, or leave
        if (run.next.length && !sk.leader) {
          const k = this.rng.int(run.next.length / 2) * 2;
          sk.run = run.next[k];
          sk.s = run.next[k + 1] * STEP;
          for (const f of this.skiers)
            if (f.active && f.leader === sk) {
              f.run = sk.run;
              f.s = Math.max(0, sk.s - f.lag);
            }
        } else if (!sk.leader && unseen(c, sk.x, sk.y, sk.z, 760)) {
          this.kill(sk, c);
          active--;
          continue;
        } else {
          // end of the line but in view: (skiers) was "stop dead on the run's last point and stand there": every
          // skier of the run piled up on that one spot (the Front Slope's ends inside the North chair's station, by
          // the log hut). Now: hockey stop / snowplough into a spread-out spot of the run-out, then walk off.
          sk.s = (run.n - 1) * STEP - 0.02;
          this.startRunOut(sk, run);
          continue;
        }
      }
      const R = this.runs[sk.run];
      this.at(R, sk.s, pt);
      const nx = -pt[3],
        nz = pt[2];
      // (skicol) look ahead and steer around the player, other skiers, trees, pylons, props, buildings: av shifts
      // the whole line sideways (rate-limited, drifts back once clear); brakes when it can't get round in time
      if (dt > 0) this.avoid(sk, c, pt[0], pt[1], pt[2], pt[3], sk.base * 0.4 + sk.amp * Math.sin(sk.phase), dt);
      const lat = sk.base * 0.4 + sk.amp * Math.sin(sk.phase) + sk.av;
      const tx = pt[0] + nx * lat,
        tz = pt[1] + nz * lat;
      // a jump in the run position (hand-off to a connecting run) eases out instead of teleporting
      const ox = sk.x - (tx + sk.jx),
        oz = sk.z - (tz + sk.jz);
      if (Math.hypot(ox, oz) > Math.max(1.5, sk.v * dt * 2 + 0.5)) {
        sk.jx += ox;
        sk.jz += oz;
      }
      const ek = Math.exp(-2.5 * dt);
      sk.jx *= ek;
      sk.jz *= ek;
      if (Math.abs(sk.jx) + Math.abs(sk.jz) < 0.01) sk.jx = sk.jz = 0;
      const mx = tx + sk.jx - sk.x,
        mz = tz + sk.jz - sk.z;
      const m = Math.hypot(mx, mz);
      sk.x = tx + sk.jx;
      sk.z = tz + sk.jz;
      // (skiers) a piste line that grazes a building (run ends at a lift station): slide along the wall, not through it
      if (this.walls.pushOut(sk.x, sk.z, 0.4) && Number.isFinite(WALL.x + WALL.z)) {
        sk.x = WALL.x;
        sk.z = WALL.z;
      }
      sk.y = this.world.heightAt(sk.x, sk.z);
      if (m > 0.01 && sk.fallT <= 0) {
        const want = Math.atan2(-mx, -mz);
        const d = angDiff(sk.yaw, want);
        const turn = d * Math.min(1, dt * 7);
        sk.yaw += turn;
        sk.yawRate += (turn / Math.max(dt, 1e-3) - sk.yawRate) * Math.min(1, dt * 6);
      } else sk.yawRate *= 0.9;
      if (dt > 0) this.resolve(sk, c, nx, nz, dt); // (skicol) never inside a trunk / pylon / prop / other skier / you
      this.lean(sk, dt);
      const fx = -Math.sin(sk.yaw),
        fz = -Math.cos(sk.yaw);
      sk.slope = Math.atan2(this.world.heightAt(sk.x + fx, sk.z + fz) - this.world.heightAt(sk.x - fx, sk.z - fz), 2);
      sk.edge = Math.sin(sk.phase);
    }
    this.updateQueues(c, life);
  }

  budget = 1;

  // ------------------------------------------------------------ (skicol) NPC skier collisions
  /** spatial hash of active skiers (rebuilt every frame, no allocation): head per cell, next per skier */
  private gHead = new Int32Array(GRID).fill(-1);
  private gNext = new Int32Array(MAX_SKIERS);
  private plx = NaN;
  private plz = NaN;
  private pvx = 0;
  private pvz = 0;
  /** remote players (x, z pairs), set by src/drive/impacts.ts each frame */
  readonly remote = new Float64Array(64);
  remoteN = 0;
  /** hits on the local player since impacts last took them */
  readonly hits: SkierHit[] = [];
  private hitPool: SkierHit[] = [];
  /** lift pylons by cell (built once) */
  private towerCells: Map<number, number[]> | null = null;
  private probe = new THREE.Vector3();
  /** stats for tests (window.__levi.npcs skiers.colStats) */
  readonly colStats = { dodges: 0, playerHits: 0, playerCrashes: 0, npcHits: 0, npcFalls: 0, pushOuts: 0 };
  // avoid() accumulators (no closures per call)
  private aLat = 0;
  private aPen = 0;
  private aDyn = 0;
  private aNx = 0;
  private aNz = 0;
  private aSide = 1;
  private aX = 0;
  private aZ = 0;
  private aR = 0;
  private treeFn = (tx: number, tz: number, tr: number): void => this.obst(tx, tz, tr, false);

  private colPrep(c: Ctx, dt: number): void {
    this.gHead.fill(-1);
    for (let i = 0; i < this.skiers.length; i++) {
      const s = this.skiers[i];
      if (!s.active) continue;
      const k = cellOf(s.x, s.z);
      this.gNext[i] = this.gHead[k];
      this.gHead[k] = i;
    }
    if (dt > 0 && Number.isFinite(this.plx)) {
      const k = Math.min(1, dt * 8);
      const vx = (c.px - this.plx) / dt,
        vz = (c.pz - this.plz) / dt;
      if (Math.hypot(vx, vz) < 40) {
        this.pvx += (vx - this.pvx) * k;
        this.pvz += (vz - this.pvz) * k;
      } else this.pvx = this.pvz = 0; // teleport
    }
    this.plx = c.px;
    this.plz = c.pz;
    if (!this.towerCells) {
      this.towerCells = new Map();
      for (let i = 0; i < liftTowers.length; i += 3) {
        const k = cellOf(liftTowers[i], liftTowers[i + 1]);
        const l = this.towerCells.get(k);
        if (l) l.push(i);
        else this.towerCells.set(k, [i]);
      }
    }
  }

  /** the player can be hit / avoided (on the snow, not inside / on a lift / driving) */
  private playerOut(c: Ctx): boolean {
    return c.pmode === "walk" || c.pmode === "ski" || c.pmode === "crashed";
  }

  /** one circular obstacle near the probe (aX, aZ, radius aR): lateral push along (aNx, aNz) */
  private obst(ox: number, oz: number, or: number, dyn: boolean): void {
    const dx = this.aX - ox,
      dz = this.aZ - oz;
    const m = this.aR + or;
    const d2 = dx * dx + dz * dz;
    if (d2 >= m * m) return;
    const d = Math.sqrt(d2);
    const ov = m - d;
    const s = dx * this.aNx + dz * this.aNz;
    // pass on the side it already is on; dead ahead: its own preferred side
    const sign = Math.abs(s) > 0.2 ? Math.sign(s) : this.aSide;
    this.aLat += sign * ov;
    this.aPen = Math.max(this.aPen, ov / m);
    if (dyn) this.aDyn = Math.max(this.aDyn, ov / m);
  }

  /** all obstacles around (x, z) within r (+ their own radius) */
  private obstacles(sk: Skier, c: Ctx, x: number, z: number, r: number, dx: number, dz: number): void {
    this.aX = x;
    this.aZ = z;
    this.aR = r;
    forestRegistry.current?.eachTrunk(x, z, r, this.treeFn);
    const tl = this.towerCells!.get(cellOf(x, z));
    if (tl) for (const i of tl) this.obst(liftTowers[i], liftTowers[i + 1], liftTowers[i + 2] + 0.3, false);
    // other skiers ahead of it (one ahead going the same way faster is no problem: only slower / crossing ones)
    const cx = Math.floor(x / CELL),
      cz = Math.floor(z / CELL);
    for (let ix = cx - 1; ix <= cx + 1; ix++)
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        for (let j = this.gHead[((ix * 73856093) ^ (iz * 19349663)) & (GRID - 1)]; j >= 0; j = this.gNext[j]) {
          const o = this.skiers[j];
          if (o === sk || !o.active || o.leader === sk || sk.leader === o) continue;
          if (Math.abs(o.x - x) > r + 1 || Math.abs(o.z - z) > r + 1) continue;
          if ((o.x - sk.x) * dx + (o.z - sk.z) * dz < 0.5) continue; // behind it
          if (o.out === 0 && o.fallT <= 0 && o.v > sk.v * 0.95) continue;
          this.obst(o.x, o.z, 0.45, true);
        }
      }
    if (this.playerOut(c)) this.obst(c.px, c.pz, c.pmode === "crashed" ? 0.9 : 0.55, true);
    for (let i = 0; i < this.remoteN; i++) this.obst(this.remote[i * 2], this.remote[i * 2 + 1], 0.55, true);
    // props / snow guns / huts / buildings (World.collide): its push-out says which side is free
    const P = this.probe;
    P.set(x, 0, z);
    if (this.world.collide(P, r * 0.8)) {
      const px = P.x - x,
        pz = P.z - z;
      const pl = Math.hypot(px, pz);
      if (pl > 1e-3) {
        const s = (px * this.aNx + pz * this.aNz) / pl;
        this.aLat += (Math.abs(s) > 0.2 ? Math.sign(s) : this.aSide) * Math.max(pl, 0.5);
        this.aPen = Math.max(this.aPen, Math.min(1, pl / r));
      }
    }
  }

  private avoid(sk: Skier, c: Ctx, cx0: number, cz0: number, dx: number, dz: number, lat0: number, dt: number): void {
    sk.hitCD -= dt;
    const nx = -dz,
      nz = dx;
    if (sk.fallT > 0 || sk.v < 0.6 || Math.hypot(sk.x - c.cam.x, sk.z - c.cam.z) > 400) {
      sk.av *= Math.exp(-0.5 * dt);
      return;
    }
    this.aNx = nx;
    this.aNz = nz;
    this.aSide = sk.av !== 0 ? Math.sign(sk.av) : sk.seed % 2 < 1 ? 1 : -1;
    this.aLat = 0;
    this.aPen = 0;
    this.aDyn = 0;
    let near = 0,
      dyn = 0;
    const lat = lat0 + sk.av;
    // probes along its line at 0.3 / 0.8 / 1.5 s
    for (let k = 0; k < 3; k++) {
      const L = 0.8 + sk.v * (k === 0 ? 0.3 : k === 1 ? 0.8 : 1.5);
      const w = k === 0 ? 1 : k === 1 ? 0.7 : 0.45;
      const la = this.aLat;
      this.aPen = 0;
      this.aDyn = 0;
      this.obstacles(sk, c, cx0 + nx * lat + dx * L, cz0 + nz * lat + dz * L, 1.25, dx, dz);
      this.aLat = la + (this.aLat - la) * w;
      if (k === 0) {
        near = this.aPen;
        dyn = this.aDyn;
      } else if (k === 1) dyn = Math.max(dyn, this.aDyn * 0.6);
    }
    let want: number;
    if (this.aLat !== 0) {
      want = sk.av + this.aLat * 1.6;
      if (Math.abs(this.aLat) > 0.3) this.colStats.dodges++;
    } else want = sk.av * 0.6; // clear: drift back onto its line
    want = clamp(want, -AV_MAX - lat0, AV_MAX - lat0);
    const rate = (this.aLat !== 0 ? 2.5 + 0.35 * sk.v : 1.2) * dt;
    sk.av += clamp(want - sk.av, -rate, rate);
    // brake for what it can't get round in time (a person / skier right in front)
    if (near > 0.35 || dyn > 0.3) sk.v = Math.max(0, sk.v - (3 + 6 * Math.max(near, dyn)) * dt);
  }

  /** after placing: push out of solids, separate from other skiers, collide with the player */
  private resolve(sk: Skier, c: Ctx, nx: number, nz: number, dt: number): void {
    if (sk.out > 0) return;
    const R = 0.4;
    // other skiers (grid): never pass through each other; a hard knock at speed can take one down
    const cx = Math.floor(sk.x / CELL),
      cz = Math.floor(sk.z / CELL);
    const svx = -Math.sin(sk.yaw) * sk.v,
      svz = -Math.cos(sk.yaw) * sk.v;
    for (let ix = cx - 1; ix <= cx + 1; ix++)
      for (let iz = cz - 1; iz <= cz + 1; iz++)
        for (let j = this.gHead[((ix * 73856093) ^ (iz * 19349663)) & (GRID - 1)]; j >= 0; j = this.gNext[j]) {
          const o = this.skiers[j];
          if (o === sk || !o.active || o.fight) continue;
          const ox = sk.x - o.x,
            oz = sk.z - o.z;
          const d2 = ox * ox + oz * oz;
          const m = o.out > 0 ? 1.0 : 0.85;
          if (d2 >= m * m) continue;
          const d = Math.sqrt(d2) || 1e-3;
          let ux = ox / d,
            uz = oz / d;
          if (d2 < 1e-6) {
            ux = nx;
            uz = nz;
          }
          const ov = m - d;
          sk.x += ux * ov * 0.6;
          sk.z += uz * ov * 0.6;
          sk.av += (ux * nx + uz * nz) * ov * 0.6;
          if (sk.hitCD <= 0 && o.out === 0 && sk.fallT <= 0) {
            // closing speed along the contact (side-by-side carving past each other is no "hit")
            const rel = -((svx + Math.sin(o.yaw) * o.v) * ux + (svz + Math.cos(o.yaw) * o.v) * uz);
            if (rel > 3) {
              sk.hitCD = o.hitCD = 2;
              this.colStats.npcHits++;
              if (rel > 6.5 && this.rng.chance(0.15)) {
                // the one that ran in goes down
                sk.fallT = this.rng.range(2.5, 5);
                sk.fallStyle = sk.board ? 2 : this.rng.int(3);
                this.colStats.npcFalls++;
              }
              if (Math.hypot(sk.x - c.px, sk.z - c.pz) < 40) c.say(this.rng.pick(NPC_NPC), sk.x, sk.y + sk.h + 0.3, sk.z, true, "Skier");
            }
          }
        }
    // the local player
    if (this.playerOut(c) && sk.fallT <= 0) {
      const ox = sk.x - c.px,
        oz = sk.z - c.pz;
      const m = c.pmode === "crashed" ? 1.05 : 0.85;
      const d2 = ox * ox + oz * oz;
      if (d2 < m * m) {
        const d = Math.sqrt(d2) || 1e-3;
        const ux = d2 > 1e-6 ? ox / d : nx,
          uz = d2 > 1e-6 ? oz / d : nz;
        const ov = m - d;
        sk.x += ux * ov;
        sk.z += uz * ov;
        sk.av += (ux * nx + uz * nz) * ov;
        if (sk.hitCD <= 0) {
          sk.hitCD = 2;
          const rvx = svx - this.pvx,
            rvz = svz - this.pvz;
          const rel = Math.hypot(rvx, rvz);
          this.colStats.playerHits++;
          let h = this.hitPool.pop();
          if (!h) h = { b: sk, rel: 0, ux: 0, uz: 0, vx: 0, vz: 0 };
          h.b = sk;
          h.rel = rel;
          h.ux = -ux;
          h.uz = -uz;
          h.vx = svx;
          h.vz = svz;
          if (this.hits.length < 8) this.hits.push(h);
          if (rel >= SKICOL_CRASH) {
            sk.fallT = this.rng.range(2.5, 5);
            sk.fallStyle = sk.board ? 2 : this.rng.int(3);
            sk.v *= 0.5;
            this.colStats.playerCrashes++;
            c.say(this.rng.pick(sk.kind === "kid" ? HIT_KID : HIT_ANGRY), sk.x, sk.y + sk.h + 0.3, sk.z, true, sk.kind === "kid" ? "Kid" : "Skier");
          } else {
            sk.v *= 0.4;
            c.say(this.rng.pick(HIT_SOFT), sk.x, sk.y + sk.h + 0.3, sk.z, true, sk.kind === "kid" ? "Kid" : "Skier");
          }
        }
      }
    }
    // static solids last, so the shoves above never leave it inside one: trunks / pylons
    const x0 = sk.x,
      z0 = sk.z;
    this.aX = sk.x;
    this.aZ = sk.z;
    forestRegistry.current?.eachTrunk(sk.x, sk.z, R, this.pushTrunk);
    const tl = this.towerCells!.get(cellOf(sk.x, sk.z));
    if (tl) for (const i of tl) this.pushTrunk(liftTowers[i], liftTowers[i + 1], liftTowers[i + 2] + 0.3);
    sk.x = this.aX;
    sk.z = this.aZ;
    const P = this.probe;
    P.set(sk.x, 0, sk.z);
    if (this.world.collide(P, R) && Number.isFinite(P.x + P.z)) {
      sk.x = P.x;
      sk.z = P.z;
    }
    if (sk.x !== x0 || sk.z !== z0) {
      // keep it: shift its line by the lateral part so it slides past instead of grinding every frame
      sk.av += (sk.x - x0) * nx + (sk.z - z0) * nz;
      this.colStats.pushOuts++;
    }
    sk.y = this.world.heightAt(sk.x, sk.z);
  }

  private pushTrunk = (tx: number, tz: number, tr: number): void => {
    const dx = this.aX - tx,
      dz = this.aZ - tz;
    const m = 0.4 + tr;
    const d2 = dx * dx + dz * dz;
    if (d2 >= m * m) return;
    const d = Math.sqrt(d2) || 1e-3;
    this.aX = tx + (dx / d) * m;
    this.aZ = tz + (dz / d) * m;
  };

  /** (skicol) src/drive/impacts.ts: take the hits on the local player since last frame (reuse the objects). */
  takeHits(fn: (h: SkierHit) => void): void {
    for (const h of this.hits) {
      fn(h);
      this.hitPool.push(h);
    }
    this.hits.length = 0;
  }

  // ------------------------------------------------------------ (skiers) lean + run-out
  private wallsC: Walls | null = null;
  private get walls(): Walls {
    return (this.wallsC ??= wallsOf(this.world));
  }

  /**
   * (skiers) Rendered carving lean = centripetal angle atan(v * yawRate / g), but: the turn rate is clamped (a
   * jittering / shoved / blocked skier can show a huge measured rate), the lean fades to 0 below ~2 m/s (nobody
   * carves at walking pace), it is clamped to ±0.6 rad, and low-passed so it never flips from one side to the other
   * within a frame. Was: clamp(yawRate * v / 9.8, ±0.75) unfiltered.
   */
  private lean(sk: Skier, dt: number, extra = 0): void {
    const rate = clamp(sk.yawRate, -1.6, 1.6);
    const fade = clamp((sk.v - 1.5) / 3.5, 0, 1);
    const want = sk.fallT > 0 || sk.board ? 0 : clamp(Math.atan((rate * sk.v) / 9.8) * fade + extra, -0.6, 0.6);
    sk.leanS += (want - sk.leanS) * Math.min(1, dt * 5);
    if (!Number.isFinite(sk.leanS)) sk.leanS = 0;
  }

  /** (skiers) Reached the end of a run that leads nowhere: pick a free run-out spot and start braking towards it. */
  private startRunOut(sk: Skier, run: Run): void {
    const n = run.n;
    const ex = run.pts[(n - 1) * 2],
      ez = run.pts[(n - 1) * 2 + 1];
    const k0 = Math.max(0, n - 4);
    let dx = ex - run.pts[k0 * 2],
      dz = ez - run.pts[k0 * 2 + 1];
    const dl = Math.hypot(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const r = this.rng;
    // keep the side of the piste it came down on, fan out in front of the run's end
    const side = Math.sign((sk.x - ex) * -dz + (sk.z - ez) * dx) || (r.chance(0.5) ? 1 : -1);
    let bx = ex + dx * 4,
      bz = ez + dz * 4,
      best = -1;
    for (let t = 0; t < 14; t++) {
      const ang = side * r.range(0.15, 1.5) * (t < 8 ? 1 : r.chance(0.5) ? 1 : -1);
      const dist = r.range(5, 11) + t * 0.8;
      const ca = Math.cos(ang),
        sa = Math.sin(ang);
      const gx = ex + (dx * ca - dz * sa) * dist,
        gz = ez + (dz * ca + dx * sa) * dist;
      if (this.walls.blocked(gx, gz, 0.9) >= 0) continue;
      // distance to the nearest other run-out skier's spot / position and to queue members
      let near = Infinity;
      for (const o of this.skiers)
        if (o.active && o !== sk && o.out > 0) near = Math.min(near, Math.hypot(o.gx - gx, o.gz - gz), Math.hypot(o.x - gx, o.z - gz));
      for (const q of this.queues.values()) for (const m of q) near = Math.min(near, Math.hypot(m.x - gx, m.z - gz) + 0.4);
      if (near > best) {
        best = near;
        bx = gx;
        bz = gz;
        if (near > 2.6) break;
      }
    }
    if (best < 0 && this.walls.pushOut(bx, bz, 0.9)) {
      bx = WALL.x;
      bz = WALL.z;
    }
    sk.out = 1;
    sk.gx = bx;
    sk.gz = bz;
    sk.leader = null; // a ski-school kid stops on its own spot (still in the group for talking)
    sk.restT = 0;
    sk.jx = sk.jz = 0;
    sk.stopS = r.chance(0.5) ? 1 : -1;
    sk.outT = 0;
  }

  /** (skiers) The run-out: braking glide to the spot, standing a while, then skis off and walking away. */
  private runOut(sk: Skier, c: Ctx, dt: number): void {
    const r = this.rng;
    if (sk.fallT > 0) {
      // a fall always resolves: the timer runs out whatever happens, the body stays on the snow
      sk.fallT -= dt;
      sk.v = Math.max(0, sk.v - (3.5 + 0.12 * sk.v) * dt);
    }
    let mx = 0,
      mz = 0,
      extraLean = 0;
    const yaw0 = sk.yaw;
    if (sk.out === 1) {
      const dx = sk.gx - sk.x,
        dz = sk.gz - sk.z;
      const d = Math.hypot(dx, dz);
      // braking: never faster than what stops on the spot (~3 m/s²), plus snow friction
      const a = sk.plough ? 2 : 3.2;
      sk.v = Math.max(0, Math.min(sk.v - 0.6 * dt, Math.sqrt(2 * a * Math.max(0, d - 0.2)) + 0.2));
      if (sk.fallT <= 0 && d > 0.05 && sk.v > 0.3) {
        // (skijam) somebody standing / walking / lying in its way: brake to stop short of them and slide the goal
        // sideways to pass (was: glided straight through the crowd, shoving everyone)
        const hx = dx / d,
          hz = dz / d;
        const gap = this.gapAhead(sk, c, hx, hz, Math.min(6, 1.5 + sk.v * 0.9));
        if (gap < 1e9) {
          sk.v = Math.min(sk.v, Math.max(Math.sqrt(2 * a * Math.max(0, gap - 1.15)), sk.v - 10 * dt));
          const sgn = Math.abs(this.bLat) > 0.1 ? -Math.sign(this.bLat) : sk.stopS;
          const sh = Math.min(3, 1 + sk.v) * dt * sgn;
          sk.gx += -hz * sh;
          sk.gz += hx * sh;
        }
      }
      if (sk.fallT <= 0 && d > 0.05) {
        const step = Math.min(d, sk.v * dt);
        mx = (dx / d) * step;
        mz = (dz / d) * step;
        // hockey stop: skis swing across the direction of travel while fast, then square up; plough: straight
        const head = Math.atan2(-dx, -dz);
        const across = sk.plough || sk.board ? 0 : clamp((sk.v - 1) / 3, 0, 1) * 1.2 * sk.stopS;
        sk.yaw += angDiff(sk.yaw, head + across) * Math.min(1, dt * 4);
        extraLean = across ? -0.12 * sk.stopS * clamp(sk.v / 6, 0, 1) : 0; // edges dug in, leaning into the hill
      }
      if (d < 0.3 || (sk.v < 0.15 && sk.fallT <= 0)) {
        sk.out = 2;
        sk.v = 0;
        sk.outT = r.range(4, 14);
      }
    } else if (sk.out === 2 || sk.out === 4) {
      sk.v = 0;
      if (sk.talkT <= 0 && sk.fallT <= 0) sk.outT -= dt;
      if (sk.out === 2 && sk.outT <= 0) {
        this.pickWalk(sk);
        // (skijam) time enough to get there (was a flat 60 s = 75 m: walkers to a hut further off stopped half way for good)
        if ((sk.out as number) === 3) sk.outT = 25 + Math.hypot(sk.gx - sk.x, sk.gz - sk.z) * 1.3;
      } else if (sk.out === 4 && sk.dest === 2) sk.yaw += angDiff(sk.yaw, Math.atan2(-(sk.gx - sk.x), -(sk.gz - sk.z))) * Math.min(1, dt * 3);
    } else if (sk.out === 3) {
      const dx = sk.gx - sk.x,
        dz = sk.gz - sk.z;
      const d = Math.hypot(dx, dz);
      sk.outT -= dt;
      sk.v = sk.talkT > 0 || sk.fallT > 0 ? 0 : Math.min(1.25 * (sk.look.scale || 1), d * 2);
      if (d > 0.05) {
        const step = Math.min(d, sk.v * dt);
        mx = (dx / d) * step;
        mz = (dz / d) * step;
      }
      if (d < (sk.dest === 1 ? 1.2 : 0.6) || sk.outT <= 0) {
        if (sk.dest === 1 && d < 1.2) {
          // went inside the hut (despawn at the door: the walk-in reads as entering)
          this.kill(sk, c);
          return;
        }
        if (sk.dest === 0 && sk.outT > 0 && sk.legs < 4) {
          // (skijam) walking away keeps walking (was: stopped for good 45 m on, so a watched base filled up)
          sk.legs++;
          const m = Math.hypot(sk.gx - sk.wx, sk.gz - sk.wz) || 1;
          const ux = (sk.gx - sk.wx) / m,
            uz = (sk.gz - sk.wz) / m;
          const a = r.range(-0.5, 0.5),
            ca = Math.cos(a),
            sa = Math.sin(a);
          sk.wx = sk.x;
          sk.wz = sk.z;
          sk.gx = sk.x + (ux * ca - uz * sa) * 45;
          sk.gz = sk.z + (uz * ca + ux * sa) * 45;
          sk.outT = 60;
          return;
        }
        sk.out = 4;
        sk.v = 0;
        sk.outT = 1e9;
        const l = sk.dest === 2 ? this.world.liftNear(sk.x, sk.z, 150) : null;
        if (l) {
          // keep facing the station while waiting (turned to it below)
          sk.gx = l.points[0][0];
          sk.gz = l.points[0][1];
        } else sk.dest = 0;
      }
    }
    // separation: nobody stands inside anyone else (~1.2 m apart), incl. the lift queue
    let px = 0,
      pz = 0;
    // (skijam) neighbours from the frame's skier grid (was: every run-out skier against all 160)
    const gcx = Math.floor(sk.x / CELL),
      gcz = Math.floor(sk.z / CELL);
    for (let ix = gcx - 1; ix <= gcx + 1; ix++)
      for (let iz = gcz - 1; iz <= gcz + 1; iz++)
        for (let j = this.gHead[((ix * 73856093) ^ (iz * 19349663)) & (GRID - 1)]; j >= 0; j = this.gNext[j]) {
          const o = this.skiers[j];
          if (o === sk || !o.active || o.out === 0) continue;
          const ox = sk.x + mx - o.x,
            oz = sk.z + mz - o.z;
          const d2 = ox * ox + oz * oz;
          if (d2 > 1.44 || d2 < 1e-8) continue;
          const d = Math.sqrt(d2);
          px += (ox / d) * (1.2 - d);
          pz += (oz / d) * (1.2 - d);
        }
    if (this.playerOut(c)) {
      // (skicol) and the player: step aside, never through you
      const ox = sk.x + mx - c.px,
        oz = sk.z + mz - c.pz;
      const d2 = ox * ox + oz * oz;
      if (d2 < 1.0 && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        px += (ox / d) * (1 - d) * 3;
        pz += (oz / d) * (1 - d) * 3;
      }
    }
    for (const q of this.queues.values()) {
      if (!q.length || Math.abs(q[0].x - sk.x) + Math.abs(q[0].z - sk.z) > 80) continue; // (skijam) not this lift's queue
      for (const m of q) {
        const ox = sk.x + mx - m.x,
          oz = sk.z + mz - m.z;
        const d2 = ox * ox + oz * oz;
        if (d2 > 1.0 || d2 < 1e-8) continue;
        const d = Math.sqrt(d2);
        px += (ox / d) * (1 - d);
        pz += (oz / d) * (1 - d);
      }
    }
    const pl = Math.hypot(px, pz),
      pmax = 2.5 * dt; // (skicol) was 1.5: quick enough to step out of your way
    if (pl > pmax) {
      px *= pmax / pl;
      pz *= pmax / pl;
    }
    // walls: slide along them (shared navcol helper); a standing skier squeezed into one gets pushed out
    const wall = slideMove(this.walls, sk, mx + px, mz + pz, 0.4, sk.out === 3 ? sk : null, dt);
    if (wall && sk.out === 1) sk.v = Math.max(0, sk.v - 8 * dt); // (skijam) its (shifted) spot is behind a wall: stop here
    if (sk.out === 1 && pl > 0.3) {
      // its spot got taken: drift the goal along with the shove
      sk.gx += px;
      sk.gz += pz;
    }
    sk.y = this.world.heightAt(sk.x, sk.z);
    if (sk.out === 3 && sk.v > 0.1) {
      const mv = Math.hypot(mx, mz);
      if (mv > 1e-4) sk.yaw += angDiff(sk.yaw, Math.atan2(-mx, -mz)) * Math.min(1, dt * 6);
      sk.wph = (sk.wph + stridePhase(sk.v * dt, Math.max(0.3, sk.v))) % (Math.PI * 200);
    }
    const turn = angDiff(yaw0, sk.yaw);
    sk.yawRate += (turn / Math.max(dt, 1e-3) - sk.yawRate) * Math.min(1, dt * 6);
    this.lean(sk, dt, extraLean);
    const fx = -Math.sin(sk.yaw),
      fz = -Math.cos(sk.yaw);
    sk.slope = sk.out === 1 ? Math.atan2(this.world.heightAt(sk.x + fx, sk.z + fz) - this.world.heightAt(sk.x - fx, sk.z - fz), 2) : 0;
  }

  private bLat = 0;
  /**
   * (skijam) Distance (m) to the nearest person in the way of a run-out glider heading (hx, hz), within `reach`:
   * standing / walking / fallen / much slower skiers, the lift queue, the player. 1e9 = clear. bLat = which side
   * of its line that one is on.
   */
  private gapAhead(sk: Skier, c: Ctx, hx: number, hz: number, reach: number): number {
    let best = 1e9;
    this.bLat = 0;
    const cx = Math.floor(sk.x / CELL),
      cz = Math.floor(sk.z / CELL);
    for (let ix = cx - 1; ix <= cx + 1; ix++)
      for (let iz = cz - 1; iz <= cz + 1; iz++)
        for (let j = this.gHead[((ix * 73856093) ^ (iz * 19349663)) & (GRID - 1)]; j >= 0; j = this.gNext[j]) {
          const o = this.skiers[j];
          if (o === sk || !o.active || !(o.out > 1 || o.fallT > 0 || o.v < sk.v * 0.5)) continue;
          const ox = o.x - sk.x,
            oz = o.z - sk.z;
          const al = ox * hx + oz * hz;
          if (al < 0.2 || al > reach || al >= best) continue;
          const la = oz * hx - ox * hz;
          if (Math.abs(la) > 0.95) continue;
          best = al;
          this.bLat = la;
        }
    for (const q of this.queues.values()) {
      if (!q.length || Math.abs(q[0].x - sk.x) + Math.abs(q[0].z - sk.z) > 80) continue;
      for (const m of q) {
        const ox = m.x - sk.x,
          oz = m.z - sk.z;
        const al = ox * hx + oz * hz;
        if (al < 0.2 || al > reach || al >= best) continue;
        const la = oz * hx - ox * hz;
        if (Math.abs(la) > 0.95) continue;
        best = al;
        this.bLat = la;
      }
    }
    if (this.playerOut(c)) {
      const ox = c.px - sk.x,
        oz = c.pz - sk.z;
      const al = ox * hx + oz * hz,
        la = oz * hx - ox * hz;
      if (al >= 0.2 && al <= reach && al < best && Math.abs(la) <= 0.95) {
        best = al;
        this.bLat = la;
      }
    }
    return best;
  }

  /** (skiers) Done standing around: skis on the shoulder, off to the lift queue's tail, a hut, or away. */
  private pickWalk(sk: Skier): void {
    const r = this.rng;
    const w = this.world;
    if (sk.akja || sk.fight) {
      // the rescue sled waits for the snowmobile (till unseen)
      sk.out = 4;
      sk.outT = 1e9;
      return;
    }
    sk.out = 3;
    sk.outT = 60;
    sk.wallT = 0;
    sk.legs = 0; // (skijam)
    sk.wx = sk.x;
    sk.wz = sk.z;
    const roll = r.next();
    const lift = roll < 0.45 ? w.liftNear(sk.x, sk.z, 90) : null;
    if (lift && lift.points.length > 1) {
      // single file behind the queue (or the station if there's none), one spot per newcomer
      const [bx, bz] = lift.points[0];
      const [nx, nz] = lift.points[1];
      let ux = nx - bx,
        uz = nz - bz;
      const ul = Math.hypot(ux, uz) || 1;
      ux /= ul;
      uz /= ul;
      let back = lift.type === "gondola" ? 14 : lift.type === "chair_lift" ? 10.5 : 5;
      for (const [k, q] of this.queues) if (k.startsWith(lift.id + "|")) for (const m of q) back = Math.max(back, (bx - m.x) * ux + (bz - m.z) * uz + 1.4);
      let waiting = 0;
      for (const o of this.skiers) if (o.active && o !== sk && o.out >= 3 && o.dest === 2 && Math.hypot(o.gx - bx, o.gz - bz) < back + 40) waiting++;
      back += waiting * 1.3;
      const gx = bx - ux * back,
        gz = bz - uz * back;
      // (skijam) at most 6 waiting behind a queue (they wait until unseen): the rest go for a coffee / walk off
      if (waiting < 6 && this.walls.blocked(gx, gz, 0.5) < 0) {
        sk.gx = gx;
        sk.gz = gz;
        sk.dest = 2;
        return;
      }
    }
    const v = roll < 0.8 ? w.venueNear(sk.x, sk.z, 120) : null;
    if (v) {
      sk.gx = v.door[0];
      sk.gz = v.door[1];
      sk.dest = 1;
      return;
    }
    // just wander off, away from the slope
    const a = sk.yaw + r.range(-0.8, 0.8);
    sk.gx = sk.x - Math.sin(a) * 45;
    sk.gz = sk.z - Math.cos(a) * 45;
    sk.dest = 0;
  }

  /** Despawn (the caller made sure sk is unseen). Followers still in view carry on as lone skiers. */
  private kill(sk: Skier, c: Ctx): void {
    sk.active = false;
    for (const f of this.skiers)
      if (f.active && f.leader === sk) {
        if (unseen(c, f.x, f.y, f.z, 760)) f.active = false;
        else f.leader = null;
      }
  }

  // ------------------------------------------------------------ lift queues
  private updateQueues(c: Ctx, life: number): void {
    const want = new Set<string>();
    const h = Math.floor(c.hour);
    if (life > 0) {
      for (const l of this.world.features.lifts) {
        if (l.type !== "gondola" && l.type !== "chair_lift" && l.type !== "t-bar") continue;
        const [bx, bz] = l.points[0];
        if (Math.hypot(bx - c.px, bz - c.pz) > 300) continue;
        want.add(`${l.id}|${h}`);
      }
    }
    // queues are regenerated every game hour (= one real minute) and when you walk away: swap them only
    // while nobody can see them, or whole crowds pop in / out at the bottom of the slope
    this.syncGroups(c, this.queues, want, (k) => this.makeQueue(k, life));
    // selfie takers at viewpoints (lift tops, summit) in the blue-hour daylight
    const vw = new Set<string>();
    const hh = ((c.hour % 24) + 24) % 24;
    if (hh >= 10 && hh < 16)
      for (let i = 0; i < this.spots.length; i += 2) {
        if (Math.hypot(this.spots[i] - c.px, this.spots[i + 1] - c.pz) > 350) continue;
        vw.add(`${i}|${h}|0`);
        if (hash01(i, h) < 0.6) vw.add(`${i}|${h}|1`);
      }
    this.syncGroups(c, this.views, vw, (k) => this.makeView(k));
    this.primed = true;
  }

  private primed = false;
  private pending = new Map<string, QueueMember[]>();

  /**
   * Bring a set of keyed groups in line with `want`, but only add or remove a group while all of its members
   * are unseen (the first frame after start may place them freely). A group never shares its spot with its
   * replacement: same prefix (lift / viewpoint) = same spot, so the new one waits for the old one to go.
   */
  private syncGroups(c: Ctx, groups: Map<string, QueueMember[]>, want: Set<string>, make: (k: string) => QueueMember[]): void {
    const hidden = (g: QueueMember[]) => g.every((m) => unseen(c, m.x, m.y, m.z));
    const spot = (k: string) => k.slice(0, k.indexOf("|"));
    for (const [k, g] of groups) {
      if (want.has(k) || g.some((m) => m.fight)) continue;
      // an outdated group whose spot is still wanted stays until it can be swapped unseen
      if (!this.primed || hidden(g)) groups.delete(k);
    }
    for (const k of want) {
      if (groups.has(k)) continue;
      const sp = spot(k);
      let taken = false;
      for (const o of groups.keys()) if (spot(o) === sp && o.split("|").slice(2).join("|") === k.split("|").slice(2).join("|")) taken = true;
      if (taken) continue;
      let g = this.pending.get(k);
      if (!g) this.pending.set(k, (g = make(k)));
      if (!this.primed || hidden(g)) {
        groups.set(k, g);
        this.pending.delete(k);
      }
    }
    for (const k of this.pending.keys()) if (!want.has(k) && !groups.has(k)) this.pending.delete(k);
  }

  private makeView(key: string): QueueMember[] {
    const [is, hs, gs] = key.split("|").map(Number);
    const r = new Rng(Math.floor(hash01(is, hs, gs + 5) * 1e9));
    const cx = this.spots[is] + r.range(-10, 10) + gs * 9,
      cz = this.spots[is + 1] + r.range(-10, 10);
    const n = 1 + r.int(4);
    const yaw = r.next() * 6.28;
    const out: QueueMember[] = [];
    for (let i = 0; i < n; i++) {
      const lat = (i - (n - 1) / 2) * 0.55;
      const x = cx + Math.cos(yaw) * lat,
        z = cz - Math.sin(yaw) * lat;
      const look = makeLook(r, r.chance(0.7) ? "ski" : "street");
      out.push({
        x,
        y: this.world.heightAt(x, z),
        z,
        r: 0.4,
        h: 1.95 * look.scale,
        role: "tourist",
        look,
        yaw: yaw + r.range(-0.2, 0.2),
        seed: r.next() * 100,
        board: false,
        act: i === 0 ? 1 : 2,
        kind: "person",
        fight: null,
        friends: null,
      });
    }
    // (navcol) a viewpoint next to a lift-top hut: whoever would stand inside it stays home
    for (let i = out.length - 1; i >= 0; i--) if (!spotFree(this.world, out[i].x, out[i].z, 0.3)) out.splice(i, 1);
    for (const m of out) m.friends = out;
    return out;
  }

  private makeQueue(key: string, life: number): QueueMember[] {
    const [id, hs] = key.split("|");
    const lift = this.world.features.lifts.find((l) => l.id === id)!;
    const r = new Rng(Math.floor(hash01(id.length * 977 + Number(id.replace(/\D/g, "").slice(-6)), Number(hs)) * 1e9));
    const [bx, bz] = lift.points[0];
    const [nx, nz] = lift.points[1];
    let ux = nx - bx,
      uz = nz - bz;
    const ul = Math.hypot(ux, uz) || 1;
    ux /= ul;
    uz /= ul;
    const px = -uz,
      pz = ux;
    const big = lift.type === "gondola" || lift.name.includes("Express");
    const half = lift.type === "gondola" ? 12 : lift.type === "chair_lift" ? 8.5 : 3;
    const n = Math.round((big ? r.range(22, 40) : r.range(6, 14)) * Math.max(0.3, life) * (0.5 + 0.5 * this.budget));
    const perRow = lift.type === "t-bar" ? 2 : lift.type === "gondola" ? 3 : 4;
    const out: QueueMember[] = [];
    const yaw = Math.atan2(-ux, -uz);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / perRow),
        col = (i % perRow) - (perRow - 1) / 2;
      const back = half + 2 + row * 2.2 + r.range(-0.3, 0.3);
      const x = bx - ux * back + px * (col * 1.0 + r.range(-0.15, 0.15));
      const z = bz - uz * back + pz * (col * 1.0 + r.range(-0.15, 0.15));
      const look = makeLook(r, r.chance(0.12) ? "kid" : "ski");
      if (look.scale < 0.8) look.hatType = 1;
      out.push({
        x,
        y: this.world.heightAt(x, z),
        z,
        r: 0.45,
        h: 1.95 * look.scale,
        role: r.chance(0.2) ? "boarder" : "skier",
        look,
        yaw: yaw + r.range(-0.4, 0.4),
        seed: r.next() * 100,
        board: false,
        act: 0,
        kind: look.scale < 0.8 ? "kid" : "person",
        fight: null,
        friends: null,
      });
      out[i].board = out[i].role === "boarder";
    }
    // (navcol) the queue runs back from the bottom station: rows that fall inside a building (the station, a
    // rental hut) are left out
    for (let i = out.length - 1; i >= 0; i--) if (!spotFree(this.world, out[i].x, out[i].z, 0.3)) out.splice(i, 1);
    return out;
  }

  /** Moving skiers (not in ctx.bodies, which only holds slow / fallen ones): things the player can crash into. */
  moving(out: Body[]): void {
    for (const sk of this.skiers) if (sk.active && !sk.fight && !sk.akja && sk.v >= 1.5 && sk.fallT <= 0 && !sk.patrol) out.push(sk);
  }

  render(c: Ctx): void {
    const pose = this.pose;
    const B = this.brawl;
    for (const sk of this.skiers) {
      if (!sk.active) continue;
      if (!sk.onTalk) {
        const s = sk;
        s.onTalk = () => {
          s.talkT = 5;
        };
        s.holdTalk = (t) => {
          s.talkT = Math.max(s.talkT, t);
        };
      }
      if (sk.v < 1.5 || sk.fallT > 0 || sk.patrol || sk.fight) c.bodies.push(sk);
      const lod = lodFor(c, sk.x, sk.y, sk.z, 760);
      if (lod < 0) continue;
      let yaw = sk.yaw;
      if (sk.akja && sk.victim) {
        // the groaning tourist in the rescue sled
        const bx = sk.x + Math.sin(sk.yaw) * 2.7,
          bz = sk.z + Math.cos(sk.yaw) * 2.7;
        crashPose(pose, 0, c.time, 0.05);
        pose.rootY = 0.32;
        pose.armOutL = pose.armOutR = 0.15;
        pose.legOutL = pose.legOutR = 0.02;
        pose.headYaw = Math.sin(c.time * 0.7) * 0.5;
        // (skiers) in the sled, which the rig draws 2.7 m behind at the patrol's own height: was heightAt(bx, bz), so
        // on a slope (or by the hut at the bottom) the victim lay ~1 m above / below the sled, horizontal in mid-air
        c.batch.add(bx, sk.y, bz, sk.yaw + Math.PI, pose, sk.victim, lod);
      }
      if (B && B.pose(sk, pose, c.time)) {
        pose.skis = sk.board ? 0 : 1;
        pose.badge = sk.patrol;
        c.batch.add(sk.x, sk.y, sk.z, yaw, pose, sk.look, lod);
        continue;
      }
      if (sk.fallT > 0) {
        // wipe-out: topple / tumble / slide, lie a moment, get up (shared ragdoll)
        if (!sk.fa) sk.fa = new FallAnim(sk.yaw, hash01(sk.seed * 7.7), null);
        FIN.vx = -Math.sin(sk.yaw) * sk.v;
        FIN.vz = -Math.cos(sk.yaw) * sk.v;
        FIN.lieYaw = sk.yaw;
        FIN.back = sk.fallStyle !== 0;
        FIN.roll = !sk.board;
        FIN.getUp = sk.fallT < FALL_UP ? 1 - sk.fallT / FALL_UP : -1;
        groundNormal((x, z) => this.world.heightAt(x, z), sk.x, sk.z, FIN as { nx: number; ny: number; nz: number });
        sk.fa.update(c.dt, FIN);
        sk.fa.apply(pose, yaw, sk.look.scale ?? 1, c.time);
        if (sk.board) pose.board = true;
        else pose.skis = 3;
      } else if (sk.out >= 3 && !sk.akja) {
        // (skiers) skis / board off: on the shoulder, walking to the queue / hut, or waiting at the queue tail
        sk.fa = null;
        if (sk.out === 3 && sk.v > 0.1) walkPose(pose, sk.wph, sk.v / (sk.look.scale || 1));
        else idlePose(pose, c.time, 3, sk.seed);
        if (sk.board) boardOnShoulder(pose);
        else pose.skis = 2;
      } else if (sk.board) {
        sk.fa = null;
        boardPose(pose, sk.v > 1 ? Math.cos(sk.phase) : 0, sk.slope, c.time, sk.seed);
        yaw += Math.PI / 2;
      } else {
        sk.fa = null;
        // (skiers) smoothed, speed-faded lean (see lean()); was clamp(yawRate * v / 9.8, ±0.75) raw
        skiPose(pose, sk.leanS, sk.v > 12 ? 0.6 : 0, sk.plough ? 1 : 0, sk.slope, c.time, sk.seed);
        if (sk.v < 0.5) {
          pose.torsoPitch = 0.1;
          pose.hipL = pose.hipR = 0.15;
          pose.kneeL = pose.kneeR = 0.3;
          pose.crouch = 0.03;
          pose.headYaw = Math.sin(c.time * 0.3 + sk.seed) * 0.6;
        }
      }
      if (sk.patrol) {
        pose.badge = true;
        pose.akja = sk.akja;
      }
      c.batch.add(sk.x, sk.y, sk.z, yaw, pose, sk.look, lod);
    }
    for (const q of [...this.queues.values(), ...this.views.values()])
      for (const m of q) {
        c.bodies.push(m);
        let lod = lodFor(c, m.x, m.y, m.z);
        // (frozen) selfie / photo groups (a handful of people at lift tops and the summit) keep full detail out to
        // 120 m from the camera: LOD 1 has no arms, so their phone / peace-sign gestures read as statues frozen in pose
        if (m.act > 0 && lod > 0 && (m.x - c.cam.x) ** 2 + (m.z - c.cam.z) ** 2 < 120 * 120) lod = 0;
        if (lod < 0) continue;
        if (B && B.pose(m, pose, c.time)) {
          c.batch.add(m.x, m.y, m.z, m.yaw, pose, m.look, lod);
          continue;
        }
        if (m.act === 1) {
          idlePose(pose, c.time, 0, m.seed);
          pose.phone = true;
          pose.shR = 1.9;
          pose.elbowR = 0.35;
          pose.armOutR = 0.35;
          pose.headPitch = -0.1;
          pose.headYaw = -0.25;
          pose.torsoRoll = 0.08;
          pose.shL = 0.1;
          c.batch.add(m.x, m.y, m.z, m.yaw, pose, m.look, lod);
          continue;
        }
        if (m.act === 2) {
          idlePose(pose, c.time, 3, m.seed);
          // peace sign / arm around the shoulder
          pose.shR = 1.5 + Math.sin(c.time * 0.7 + m.seed) * 0.2;
          pose.elbowR = 1.6;
          pose.armOutR = 0.5;
          pose.headYaw = 0.3;
          pose.torsoRoll = -0.1;
          c.batch.add(m.x, m.y, m.z, m.yaw, pose, m.look, lod);
          continue;
        }
        if (m.board) {
          idlePose(pose, c.time, 2, m.seed);
          boardOnShoulder(pose);
          pose.rootY = 0.05;
          c.batch.add(m.x, m.y, m.z, m.yaw + 0.9, pose, m.look, lod);
          continue;
        }
        idlePose(pose, c.time, 3, m.seed);
        pose.skis = 1;
        pose.poles = true;
        pose.rootY = 0.03;
        pose.shL = pose.shR = 0.25;
        pose.armOutL = pose.armOutR = 0.25;
        pose.elbowL = pose.elbowR = 0.5;
        pose.poleL = pose.poleR = -0.75;
        pose.legOutL = pose.legOutR = 0.06;
        c.batch.add(m.x, m.y, m.z, m.yaw, pose, m.look, lod);
      }
  }
}

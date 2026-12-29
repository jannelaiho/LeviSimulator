import * as THREE from "three";
import type { Pt, World } from "../types";
import type { Brawl } from "./fight";
import { BOARD_STANCE_YAW, boardUnderArm, boardPose, crashPose, idlePose, skiPose, skisOnShoulder, stridePhase, walkPose } from "./anim";
import { riseAcross } from "./skiFeet";
import type { QueueLeaver } from "./boarding";
import { type AllFields, withDecimals, lodFor, slopeLife, spawnHidden, tierDt, unseen, type Body, type Ctx } from "./common";
import { makeLook } from "./look";
import { newPose, type Look, type Pose } from "./rig";
import { FallAnim, groundNormal, type FallInput } from "./ragdoll";
import { angDiff, clamp, hash01, Rng } from "./rng";
import { alongShare, laneAt, raceAmp, raceSpeed, type SkiRacer } from "./skiRace";
import type { Role } from "./talk";
import { spotFree } from "./walls";
import { noWall, OUT as WALL, slideMove, wallsOf, type WallMem, type Walls } from "./walls"; // run-out glide / walk-off never enters a building
import { forestRegistry } from "../world/trees";
import { bendyPoles } from "../world/bendyPoles";
import { liftTowers } from "../world/lifts";
import { wx, wxCrowd } from "../weather/runtime";
import { dist2 } from "../sim/dist";
import type { SkiCourse } from "./skiCourse";
import { planLiftWays, type LiftTop, type LiftWay } from "./liftWays";
import { runIdle } from "../idle";
import { behindGround } from "./sight";
import { COMPANY_DOWN_M, COMPANY_PASS, COMPANY_PASS_V, COMPANY_R, COMPANY_TAKEN_FROM_M, COMPANY_UP_M, companyWanted } from "./pisteCompany";

export interface SkierHit {
  b: Body;
  rel: number;
  ux: number;
  uz: number;
  vx: number;
  vz: number;
}
export interface SharedSkier extends Body {
  look: Look;
  v: number;
  board: boolean;
  plough: boolean | number;
  fallT: number;
  patrol: boolean;
  akja: boolean;
  leader: SharedSkier | null;
  /** a child of the ski class its owner teaches */
  pupil?: boolean;
  onFoot?: boolean;
  /** came up on a lift, whose riders are the same in every player's game */
  offLift?: boolean;
}
/** another player's skier as last seen, for adopt() */
export interface SkierCopy {
  x: number;
  z: number;
  yaw: number;
  v: number;
  look: Look;
  board: boolean;
  plough: boolean;
  patrol: boolean;
  akja: boolean;
  down: boolean;
  offLift: boolean;
}
/** metres from a run at which a skier can still be put on it, and how many metres nearer a run must be to win against one that points the skier's way */
const ADOPT_R = 25;
const ADOPT_TURN = 10;
/** the same on the way from a lift to its runs */
const ADOPT_LIFT_R = 50;
const INSTRUCTOR_RED = 0xd2232a;
export const isInstructorLook = (l: Look): boolean => l.hatType === 1 && l.jacket.getHex() === INSTRUCTOR_RED;
const SKICOL_CRASH = 7;
const AV_MAX = 9;
const GRID = 1024;
const CELL = 6;
const POLES_SEEN_M = 80;
const POLES_BODY_M = 0.4;
const cellOf = (x: number, z: number) => ((Math.floor(x / CELL) * 73856093) ^ (Math.floor(z / CELL) * 19349663)) & (GRID - 1);

const STEP = 4;
export const FALL_UP = 1.4;
const FIN: FallInput = { vx: 0, vz: 0, air: 0, lieYaw: 0, back: true, getUp: -1, roll: true, nx: 0, ny: 1, nz: 0 };
const MAX_SKIERS = 160;
const SPAWN_R = 700;
const DESPAWN_R = 850;

const RACE_LANES = [2.5, -2.5, 5, -5, 7.5, -7.5, 10, -10];
// in order of preference: the later ones are for spots where walls and the player leave no other room
const RACE_LINES_S = [1, 8, 16, 4, 12, 20];
const RACE_HEAD_START_V = 5;
const RACE_NEAR_M = 10;
const RACE_FAR_M = 24;
const RACE_WALK = 2.4;
const RACE_HURRY = 4.5;
const RACE_HURRY_S = 7;
const RACE_ROOM_M = 2;
const RACE_CHOOSY_S = 6;
const RACE_ROUND_M = 16;
const RACE_WAY_M = 58;
const RACE_ROUND_TRIES = 6;
const RACE_OFF_LINE_M = 2.5;
const RACE_CORNER_M = 1.2;
const RACE_BODY_M = 0.35;
const RACE_HEAR_M = 60;
const PISTE_MU = 0.035;

const COURSE_SEEN_M = 32;
const COURSE_ROOM_M = 2;
const PAST_AMP_M = 2.5;
const PAST_BASE = 4;
const GLIDE = 0.5;
const PUPIL_ALONE_V = 4;
const OFF_COURSE_M = 3;
const EDGE_M = 0.05;
const LIFT_TOP_R = 30;
const LIFT_TURN = 20;
const LIFT_BODY_M = 1;
const LIFT_TOW_NEAR_M = 250;
const LIFT_V = 3.4;
const LIFT_V_PER_M = 0.05;
const LIFT_AMP_M = 0.6;
const LIFT_BASE = 6;
const SWING_RATE = 0.3;
/** over how many pieces of a line, before and after, a bend is spread */
const BEND_PIECES = 5;
const LEAP_M = 0.25;
const STANDING_M = 0.85;
const STANDING_V = 5;
const WALK_TRIES = 8;
const WALK_LEGS = 4;
/** The most of the skiers on the fell that are ski classes, a teacher with children behind. */
const CLASS_SHARE = 0.25;
const ON_PISTE_M = 45;
const MINE_EVERY_S = 0.5;
const COMPANY_EVERY_S = [1.5, 4] as const;
const COMPANY_TRIES = 6;
const COMPANY_CAM_M = 60;
const COMPANY_ROOM_M = 15;
const JOINS_AT_TOP_M = 80;
const COMPANY_PAST_M = 40;
const COMPANY_GONE_M = 760;
const COMPANY_LEFT_M = 60;
/** The share of a moving player's company that comes down from above to pass them. */
const COMPANY_PASSING = 0.4;
const COMPANY_BESIDE_M = 100;
const COMPANY_WIDENS = 0.2;
const COMPANY_DOWN_MOVING_M = 700;
/** Somebody put far below a moving player stands at the side of the piste until the player is this near, for so long at most. */
const COMPANY_SETS_OFF_M = 150;
const COMPANY_RESTS_S = 45;
/** `base` of one who stands and waits: beside the middle of the piste, where people ski. */
const COMPANY_RESTS_ASIDE = [12, 20] as const;
const COMPANY_FILL_ROOM_M = 40;
const COMPANY_CLOSE_M = 30;
const COMPANY_CATCH_UP_V = 4;
const COMPANY_UP_MOVING_M = 140;
const MOVING_V = 3;
/** Faster than anybody skis: the player was set down somewhere else. */
const FASTEST_V = 45;
/** The most of `base`; one who waited farther out comes back in at BACK_IN a second. */
const BASE_MOST = 6;
const BACK_IN = 1;

interface Run {
  id: string;
  pts: Float32Array;
  /** which way it goes at each point, as a unit x and z */
  dirs: Float32Array;
  n: number;
  diff: string;
  next: number[];
  /** the runs that end on this one near its top */
  above: number[];
  cx: number;
  cz: number;
  rad: number;
  /** a way from the top of a lift: taken slowly */
  fromLift?: boolean;
}

interface LiftTopWays extends LiftTop {
  /** the lines that lead from it, once planned */
  ways: number[] | null;
  asked: boolean;
}

function resample(points: readonly Pt[]): number[] {
  const raw: number[] = [];
  let carry = 0;
  for (let i = 1; i < points.length; i++) {
    const [ax, az] = points[i - 1];
    const [bx, bz] = points[i];
    const L = dist2(bx - ax, bz - az);
    if (L < 1e-3) continue;
    for (let s = carry; s < L; s += STEP) raw.push(ax + ((bx - ax) * s) / L, az + ((bz - az) * s) / L);
    carry = STEP - ((L - carry) % STEP);
    if (carry >= STEP) carry -= STEP;
  }
  const last = points[points.length - 1];
  raw.push(last[0], last[1]);
  return raw;
}

/** Which way a line goes at each of its points. It turns little by little over a bend, or somebody skiing beside the line would hop round every corner. */
function directions(pts: Float32Array, n: number): Float32Array {
  const out = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    let dx = 0,
      dz = 0;
    for (let j = Math.max(0, i - BEND_PIECES); j < Math.min(n - 1, i + BEND_PIECES); j++) {
      const w = BEND_PIECES + 0.5 - Math.abs(j + 0.5 - i);
      const px = pts[j * 2 + 2] - pts[j * 2],
        pz = pts[j * 2 + 3] - pts[j * 2 + 1];
      const l = dist2(px, pz) || 1;
      dx += (px / l) * w;
      dz += (pz / l) * w;
    }
    const l = dist2(dx, dz) || 1;
    out[i * 2] = dx / l;
    out[i * 2 + 1] = dz / l;
  }
  return out;
}

interface Skier extends Body, WallMem {
  active: boolean;
  stepAcc: number;
  jx: number;
  jz: number;
  look: Look;
  seed: number;
  run: number;
  /** the line they followed in the last step; on another one they glide over from where they are */
  on: number;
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
  fallT: number;
  fallStyle: number;
  fa?: FallAnim | null;
  restT: number;
  leader: Skier | null;
  racer: SkiRacer | null;
  lag: number;
  slope: number;
  edge: number;
  talkT: number;
  patrol: boolean;
  akja: boolean;
  victim: Look | null;
  groanT: number;
  out: number;
  gx: number;
  gz: number;
  outT: number;
  dest: number;
  stopS: number;
  leanS: number;
  wph: number;
  av: number;
  hitCD: number;
  legs: number;
  wx: number;
  wz: number;
  /** came up on a lift */
  offLift: boolean;
  /** how widely they turn once they are away from the lift */
  swing: number;
  /** how much faster than a moving player below them they come down, to pass; -1 for one who keeps the player company without passing, 0 for everybody else */
  keen: number;
  /** their own speed, to which they return once past the player */
  ownV: number;
}

interface QueueMember extends Body {
  look: Look;
  yaw: number;
  seed: number;
  board: boolean;
  act: number;
  tx?: number;
  tz?: number;
}

const LANE_W = 1.5;
const queueLanes = (type: string): number => (type === "gondola" || type === "chair_lift" ? 4 : 2);
/** metres across the line from its centre to the middle of lane k of n, so the queue stands between the ropes */
const laneCentre = (k: number, n: number): number => (k - (n - 1) / 2) * LANE_W;

interface QueueFill {
  cap: number;
  next: number;
}

const pt = [0, 0, 0, 0];
const _along = { run: 0, s: 0 };
const HIT_ANGRY = ["Hey! Watch it!", "Varo!! (Look out!)", "Are you blind?!", "Get off the piste!", "Perkele!", "You can't just STAND there!"];
const HIT_KID = ["Waaah!", "MUMMY!", "You knocked me over!", "Again! …no wait, ow."];
const HIT_SOFT = ["Oops, sorry!", "Anteeksi! (Sorry!)", "Excuse me!", "Whoa, close one!", "Hey, careful!"];
const NPC_NPC = ["Hey! Watch it!", "Varo!", "Track left!!", "Learn to ski!", "Sorry, sorry!"];
const PATROL_RED = new THREE.Color("#d0141a");
const PATROL_BLACK = new THREE.Color("#18191c");
const AKJA = new THREE.Color("#ff5a14");
export const AKJA_BACK = 2.7;

export const victimLook = (patroller: Look): Look => makeLook(new Rng(Math.round((patroller.seed ?? 0) * 65535) * 7 + 3), "ski");

export function victimPose(pose: Pose, time: number): void {
  crashPose(pose, 0, time, 0.05);
  pose.rootY = 0.32;
  pose.armOutL = pose.armOutR = 0.15;
  pose.legOutL = pose.legOutR = 0.02;
  pose.headYaw = Math.sin(time * 0.7) * 0.5;
}

export class Skiers {
  suppress: ((x: number, z: number) => boolean) | null = null;
  /** src/npcshare: true for a skier that a friend is being shown, who must not vanish before their eyes */
  shown: ((sk: Body) => boolean) | null = null;
  /** src/npcshare: whether somebody put at a place now would appear before a friend's eyes */
  friendSees: ((x: number, z: number) => boolean) | null = null;
  /** src/npcshare: how many skiers of friends' games are drawn within `far` metres of a place */
  friendsSkiers: ((x: number, z: number, far: number) => number) | null = null;
  private runs: Run[] = [];
  /** the runs, then the ways past the courses */
  private lines: Run[] = [];
  private readonly courses: { course: SkiCourse; left: number; right: number }[] = [];
  private readonly tops: LiftTopWays[] = [];
  private skiers: Skier[] = [];
  private rng: Rng;
  private pose = newPose();
  private queues = new Map<string, QueueMember[]>();
  private fills = new WeakMap<QueueMember[], QueueFill>();
  private views = new Map<string, QueueMember[]>();
  private spots: number[] = [];
  private hot: number[] = [];
  brawl: Brawl | null = null;

  constructor(
    private world: World,
    /** differs per game: src/npcshare tells two players' skiers apart by their looks */
    seed = Math.random() * 2 ** 32,
  ) {
    this.rng = new Rng(seed);
    const f = world.features;
    for (const p of f.pistes) {
      if (p.type !== "downhill" || p.area || p.points.length < 2) continue;
      const raw = resample(p.points);
      const n = raw.length / 2;
      if (n < 6) continue;
      const h0 = world.heightAt(raw[0], raw[1]);
      const h1 = world.heightAt(raw[raw.length - 2], raw[raw.length - 1]);
      if (Math.abs(h0 - h1) < 8) continue;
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
      for (let i = 0; i < n; i++) rad = Math.max(rad, dist2(pts[i * 2] - cx, pts[i * 2 + 1] - cz));
      this.runs.push({ id: p.id, pts, dirs: directions(pts, n), n, diff: p.difficulty, next: [], above: [], cx, cz, rad });
    }
    for (let a = 0; a < this.runs.length; a++) {
      const A = this.runs[a];
      const ex = A.pts[(A.n - 1) * 2],
        ez = A.pts[(A.n - 1) * 2 + 1];
      const eh = world.heightAt(ex, ez);
      for (let b = 0; b < this.runs.length; b++) {
        if (a === b) continue;
        const B = this.runs[b];
        if (dist2(B.cx - ex, B.cz - ez) > B.rad + 30) continue;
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
        const bex = B.pts[(B.n - 1) * 2],
          bez = B.pts[(B.n - 1) * 2 + 1];
        if ((B.n - 1 - bj) * STEP < 24 || dist2(bex - ex, bez - ez) < 20 || world.heightAt(bex, bez) > eh - 0.3) continue;
        A.next.push(b, bj);
        if (bj * STEP < JOINS_AT_TOP_M) B.above.push(a);
      }
    }
    this.lines = [...this.runs];
    for (let i = 0; i < MAX_SKIERS; i++) {
      const sk = this.blank();
      sk.stepAcc = ((i * 0.381966) % 1) * 0.1;
      this.skiers.push(sk);
    }
    this.hot.push(-1360, -1605);
    for (const l of f.lifts) {
      const n = l.points.length;
      const [tx, tz] = l.points[n - 1];
      if (l.type === "gondola") this.hot.push(tx, tz);
      else {
        const [px, pz] = l.points[n - 2];
        const d = dist2(tx - px, tz - pz) || 1;
        this.tops.push({ x: tx, z: tz, ux: (tx - px) / d, uz: (tz - pz) / d, ways: null, asked: false });
      }
      if (l.type === "gondola" || l.type === "chair_lift") {
        const [px, pz] = l.points[n - 2];
        const d = dist2(tx - px, tz - pz) || 1;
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

  addCourse(course: SkiCourse): void {
    const past = ({ pts: points, rejoins }: SkiCourse["left"]): number => {
      const raw = resample(points);
      const n = raw.length / 2;
      const next = rejoins ? this.runFrom(raw[raw.length - 2], raw[raw.length - 1]) : [];
      const pts = new Float32Array(raw);
      return this.lines.push({ id: "", pts, dirs: directions(pts, n), n, diff: "easy", next, above: [], cx: 0, cz: 0, rad: 0 }) - 1;
    };
    const left = past(course.left);
    this.courses.push({ course, left, right: course.right ? past(course.right) : left });
  }

  private runFrom(x: number, z: number): number[] {
    let best = ADOPT_R,
      next: number[] = [];
    this.runs.forEach((run, i) => {
      for (let j = 0; j < run.n - 6; j++) {
        const d = dist2(run.pts[j * 2] - x, run.pts[j * 2 + 1] - z);
        if (d >= best) continue;
        best = d;
        next = [i, j];
      }
    });
    return next;
  }

  private topNear(x: number, z: number, fx: number, fz: number): LiftTopWays | null {
    let best: LiftTopWays | null = null;
    let cost = LIFT_TOP_R;
    for (const t of this.tops) {
      const c = dist2(t.x - x, t.z - z) + (1 - t.ux * fx - t.uz * fz) * LIFT_TURN;
      if (c >= cost) continue;
      cost = c;
      best = t;
    }
    return best;
  }

  /** somebody is about to ski off the top of the lift at x, z, which goes the way fx, fz */
  expectOffLift(x: number, z: number, fx: number, fz: number): void {
    const top = this.topNear(x, z, fx, fz);
    if (!top || top.asked) return;
    top.asked = true;
    const plan = this.planWays(top);
    runIdle(() => {
      const step = plan.next();
      if (step.done) top.ways = step.value.map((w) => this.addWay(w));
      return !!step.done;
    });
  }

  private planWays(top: LiftTop): Generator<void, LiftWay[]> {
    const tows = this.world.features.lifts.filter((l) => {
      if (l.type === "gondola" || l.type === "chair_lift") return false;
      const [x, z] = l.points[l.points.length - 1];
      return x !== top.x || z !== top.z;
    });
    const near = tows.flatMap((l) => resample(l.points)).filter((_, i, all) => dist2(all[i & ~1] - top.x, all[i | 1] - top.z) < LIFT_TOW_NEAR_M);
    let trunk = false;
    const hit = () => {
      trunk = true;
    };
    return planLiftWays(top, this.runs, {
      heightAt: this.world.heightAt,
      free: (x, z) => {
        if (this.walls.blocked(x, z, LIFT_BODY_M) >= 0) return false;
        for (let i = 0; i < liftTowers.length; i += 3) if (dist2(liftTowers[i] - x, liftTowers[i + 1] - z) < liftTowers[i + 2] + LIFT_BODY_M) return false;
        trunk = false;
        forestRegistry.current?.eachTrunk(x, z, LIFT_BODY_M, hit);
        return !trunk && !this.world.collide(this.probe.set(x, 0, z), LIFT_BODY_M);
      },
      towAt: (x, z) => {
        let d = Infinity;
        for (let i = 0; i < near.length; i += 2) d = Math.min(d, dist2(near[i] - x, near[i + 1] - z));
        return d;
      },
    });
  }

  private addWay(w: LiftWay): number {
    const pts = new Float32Array(resample(w.pts));
    const n = pts.length / 2;
    return (
      this.lines.push({
        id: "",
        pts,
        dirs: directions(pts, n),
        n,
        diff: this.runs[w.run].diff,
        next: [w.run, w.at],
        above: [],
        cx: 0,
        cz: 0,
        rad: 0,
        fromLift: true,
      }) - 1
    );
  }

  private wayClosed(line: number): boolean {
    const { pts, n } = this.lines[line];
    for (let i = 0; i < n; i++) if (this.closedAt(pts[i * 2], pts[i * 2 + 1], COURSE_ROOM_M)) return true;
    return false;
  }

  /** Somebody who got off a lift skis on from where they glide; false while nobody can take them over. Those of one `party` go the same way. */
  offLift(c: Ctx, x: number, z: number, fx: number, fz: number, v: number, look: Look, party: number): boolean {
    const ways = this.topNear(x, z, fx, fz)?.ways;
    if (!ways?.length) return false;
    const sk = this.freeOrUnwatched(c);
    if (!sk) return false;
    let line = ways[party % ways.length];
    if (this.wayClosed(line)) line = ways.find((w) => !this.wayClosed(w)) ?? line;
    if (sk.active) this.kill(sk, c);
    const kid = look.scale < 0.8;
    this.setup(sk, this.lines[line].diff, look);
    sk.offLift = true;
    sk.board = false;
    sk.plough = kid;
    sk.role = kid ? "kid" : "skier";
    sk.kind = kid ? "kid" : "person";
    if (kid) this.setPace(sk, this.rng.range(2.8, 4.2), 1, 14);
    sk.x = x;
    sk.z = z;
    sk.y = this.world.heightAt(x, z);
    sk.yaw = Math.atan2(-fx, -fz);
    sk.yawRate = 0;
    sk.v = v;
    sk.fa = null;
    sk.phase = 0;
    sk.base = 0;
    this.takeWay(sk, line);
    this.at(this.lines[line], sk.s, pt);
    sk.swing = sk.amp;
    sk.amp = Math.min(sk.amp, LIFT_AMP_M);
    sk.base = clamp(((z - pt[1]) * pt[2] - (x - pt[0]) * pt[3]) / 0.4, -LIFT_BASE, LIFT_BASE);
    const lat = sk.base * 0.4;
    sk.jx = x - (pt[0] - pt[3] * lat);
    sk.jz = z - (pt[1] + pt[2] * lat);
    sk.active = true;
    return true;
  }

  private closedAt(x: number, z: number, room = 0): SkiCourse | null {
    for (const { course } of this.courses) if (course.closed && course.inside(x, z, room)) return course;
    return null;
  }

  private barred(ax: number, az: number, bx: number, bz: number): boolean {
    for (const { course } of this.courses) if (course.closed && course.crosses(ax, az, bx, bz)) return true;
    return false;
  }

  /** a skier on a closed course, or about to come onto it, takes the way past it */
  private turnPast(sk: Skier): void {
    if (sk.run >= this.runs.length) return;
    for (const c of this.courses) {
      if (!c.course.closed || !this.comesOnto(sk, c.course)) continue;
      const lead = sk.leader?.run;
      c.course.near(sk.x, sk.z);
      this.takeWay(sk, lead === c.left || lead === c.right ? lead : c.course.side < 0 ? c.left : c.right);
      return;
    }
  }

  private comesOnto(sk: Skier, course: SkiCourse): boolean {
    if (course.inside(sk.x, sk.z, COURSE_ROOM_M)) return true;
    const run = this.runs[sk.run];
    const end = Math.min(sk.s + COURSE_SEEN_M, (run.n - 1) * STEP);
    for (let s = sk.s; s <= end; s += STEP) {
      this.at(run, s, pt);
      if (course.inside(pt[0], pt[1], COURSE_ROOM_M)) return true;
    }
    return false;
  }

  private takeWay(sk: Skier, line: number): void {
    const way = this.lines[line];
    let best = Infinity;
    for (let s = 0; s < (way.n - 1) * STEP; s++) {
      this.at(way, s, pt);
      const d = dist2(pt[0] - sk.x, pt[1] - sk.z);
      if (d >= best) continue;
      best = d;
      sk.s = s;
    }
    sk.run = line;
    sk.amp = Math.min(sk.amp, PAST_AMP_M);
    sk.base = clamp(sk.base, -PAST_BASE, PAST_BASE);
    sk.av = 0;
    sk.restT = 0;
    this.at(way, sk.s, pt);
    const lat = sk.base * 0.4 + sk.amp * Math.sin(sk.phase);
    sk.jx = sk.x - (pt[0] - pt[3] * lat);
    sk.jz = sk.z - (pt[1] + pt[2] * lat);
  }

  /** puts a skier who was beside a closed course back at its edge; true when that was needed */
  private stayBeside(sk: Skier): boolean {
    const course = this.closedAt(sk.x, sk.z);
    if (!course) return false;
    const over = course.half - course.d + EDGE_M;
    sk.x += course.ox * over;
    sk.z += course.oz * over;
    sk.y = this.world.heightAt(sk.x, sk.z);
    return true;
  }

  private walkOffCourse(sk: Skier, course: SkiCourse): void {
    const far = course.half - course.d + OFF_COURSE_M;
    sk.out = 3;
    sk.dest = 0;
    sk.legs = WALK_LEGS;
    sk.outT = Math.max(sk.outT, 10);
    sk.gx = sk.x + course.ox * far;
    sk.gz = sk.z + course.oz * far;
  }

  get queueCount(): number {
    let n = 0;
    for (const q of this.queues.values()) n += q.length;
    return n;
  }

  private blank(): Skier {
    return withDecimals(
      {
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
        on: -1,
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
        stepAcc: 0,
        leader: null,
        racer: null,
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
        wph: 0,
        av: 0,
        hitCD: 0,
        legs: 0,
        wx: 0,
        wz: 0,
        offLift: false,
        swing: 0,
        keen: 0,
        ownV: 0,
        fa: null,
        onTalk: undefined,
        holdTalk: undefined,
        ...noWall(),
        drunk: undefined,
        gait: undefined,
        gaitUnit: undefined,
        noTalk: undefined,
        react: undefined,
        adopt: undefined,
      } satisfies AllFields<Skier>,
      ["run", "on", "fallStyle", "out", "stopS", "legs", "wallS"],
    );
  }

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
    const q = run.dirs;
    const ux = q[i * 2] + (q[i * 2 + 2] - q[i * 2]) * t,
      uz = q[i * 2 + 1] + (q[i * 2 + 3] - q[i * 2 + 1]) * t;
    const l = dist2(ux, uz) || 1;
    out[2] = ux / l;
    out[3] = uz / l;
  }

  private setup(sk: Skier, diff: string, look?: Look): void {
    const r = this.rng;
    const kidRun = diff === "novice" || diff === "easy";
    sk.board = r.chance(0.18);
    sk.plough = false;
    let role: Role = sk.board ? "boarder" : "skier";
    if (!sk.board && kidRun && r.chance(diff === "novice" ? 0.4 : 0.12)) {
      sk.plough = true;
      role = "kid";
      sk.look = look ?? makeLook(r, "kid");
      if (!look) sk.look.hatType = 1;
    } else sk.look = look ?? makeLook(r, "ski");
    sk.role = role;
    sk.offLift = false;
    sk.keen = 0;
    const skill = r.next();
    const base = diff === "novice" ? 5 : diff === "easy" ? 8 : diff === "intermediate" ? 11 : 13;
    sk.vTarget = sk.plough ? r.range(2.5, 4.2) : base * (0.6 + skill * 0.75);
    sk.v = sk.vTarget * 0.7;
    sk.amp = sk.plough ? r.range(1, 2.5) : r.range(2.5, 7) * (sk.board ? 1.2 : 1);
    sk.wave = sk.plough ? r.range(10, 16) : r.range(14, 34) * (0.7 + skill * 0.5);
    sk.phase = r.next() * 6.28;
    sk.base = r.range(-BASE_MOST, BASE_MOST);
    sk.seed = r.next() * 100;
    sk.fallT = 0;
    sk.restT = 0;
    sk.jx = sk.jz = 0;
    sk.on = -1;
    sk.leader = null;
    sk.racer = null;
    sk.talkT = 0;
    sk.patrol = false;
    sk.akja = false;
    sk.victim = null;
    sk.out = 0;
    sk.dest = 0;
    sk.av = 0;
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
      if (dist2(run.cx - c.px, run.cz - c.pz) > SPAWN_R + run.rad) continue;
      const s = r.next() * (run.n - 2) * STEP * (initial ? 1 : 0.4);
      this.at(run, s, pt);
      const d = dist2(pt[0] - c.px, pt[1] - c.pz);
      if (this.suppress?.(pt[0], pt[1]) || this.closedAt(pt[0], pt[1], COURSE_ROOM_M)) continue;
      if (d > SPAWN_R || (!initial && (d < 120 || !spawnHidden(c, pt[0], this.world.heightAt(pt[0], pt[1]), pt[1], 760, 120)))) continue;
      let hot = 0;
      for (let h = 0; h < this.hot.length; h += 2) hot = Math.max(hot, Math.exp(-dist2(pt[0] - this.hot[h], pt[1] - this.hot[h + 1]) / 380));
      if (r.next() > 0.3 + hot) continue;
      if (!initial && this.friendSees?.(pt[0], pt[1])) continue;
      this.setup(sk, run.diff);
      sk.run = ri;
      sk.s = s;
      sk.x = pt[0];
      sk.z = pt[1];
      sk.y = this.world.heightAt(sk.x, sk.z);
      sk.yaw = Math.atan2(-pt[2], -pt[3]);
      sk.active = true;
      if (!sk.board && r.chance(0.06)) {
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
          sk.victim = victimLook(sk.look);
          this.setPace(sk, r.range(4.5, 6.5), 1.2, 30);
        } else sk.vTarget = r.range(9, 13);
        sk.h = 1.9;
        return true;
      }
      if ((run.diff === "novice" || run.diff === "easy") && r.chance(0.5) && this.inClasses < this.target * CLASS_SHARE) {
        sk.board = false;
        sk.plough = false;
        sk.role = "instructor";
        sk.look = makeLook(r, "ski");
        sk.look.jacket = sk.look.pants.clone().setHex(INSTRUCTOR_RED);
        sk.look.hatType = 1;
        this.setPace(sk, r.range(3, 4), 1.5, 14);
        let kids = 3 + r.int(5);
        if (!initial)
          for (let k = 1; k <= kids; k++) {
            this.at(run, Math.max(0, s - k * 3.2), pt);
            if (!spawnHidden(c, pt[0], this.world.heightAt(pt[0], pt[1]), pt[1], 760, 100)) {
              kids = k - 1;
              break;
            }
          }
        this.inClasses += kids + 1;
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
    const target = this.targetCount(c, life);
    let active = this.topUp(c, target);
    const dt = c.dt;
    this.keepCompany(c, life, active, target);
    if (this.waiting.length && dt > 0) this.bringRacers(c, dt);
    this.colPrep(c, dt);
    for (const sk of this.skiers) if (sk.active && this.stepSkier(sk, c, dt, active, target)) active--;
    if (dt > 0)
      for (const sk of this.skiers) if (sk.active && Math.abs(sk.x - c.px) < POLES_SEEN_M && Math.abs(sk.z - c.pz) < POLES_SEEN_M) this.bendPoles(sk, dt);
    this.updateQueues(c, life);
  }

  private targetCount(c: Ctx, life: number): number {
    let near = 0;
    for (const run of this.runs) if (dist2(run.cx - c.px, run.cz - c.pz) < SPAWN_R + run.rad) near++;
    return Math.min(MAX_SKIERS, Math.round(MAX_SKIERS * life * clamp(near / 25, 0, 1) * c.budget * wxCrowd("ski")));
  }

  private target = 0;
  private inClasses = 0;

  private topUp(c: Ctx, target: number): number {
    let active = 0;
    this.target = target;
    this.inClasses = 0;
    for (const s of this.skiers) {
      if (!s.active) continue;
      active++;
      if (s.leader || s.role === "instructor") this.inClasses++;
    }
    const initial = !!c.fill && active < target;
    for (let k = 0; k < (initial ? MAX_SKIERS : 3) && active < target; k++) {
      const s = this.skiers.find((q) => !q.active);
      if (!s) break;
      if (this.spawn(s, c, initial)) active = this.activeCount;
    }
    return active;
  }

  private mine = -1;
  private mineS = 0;
  private mineT = 0;
  private companyT = 0;
  private pv = 0;
  private lastPx = 0;
  private lastPz = 0;

  /** which run the player is on, and how far down it */
  private findMine(c: Ctx): void {
    let best = ON_PISTE_M;
    this.mine = -1;
    for (let i = 0; i < this.runs.length; i++) {
      const run = this.runs[i];
      if (dist2(run.cx - c.px, run.cz - c.pz) > run.rad + best) continue;
      for (let j = 0; j < run.n; j++) {
        const d = dist2(run.pts[j * 2] - c.px, run.pts[j * 2 + 1] - c.pz);
        if (d >= best) continue;
        best = d;
        this.mine = i;
        this.mineS = j * STEP;
      }
    }
  }

  /** A place `off` metres down the player's piste (up it when negative), on the runs it leads to or comes from; false where the pistes end. */
  private alongMine(off: number): boolean {
    let ri = this.mine;
    let s = this.mineS + off;
    for (let hops = 0; hops < 6; hops++) {
      const run = this.runs[ri];
      const end = (run.n - 1) * STEP;
      if (s < 0) {
        if (!run.above.length) {
          s = 0;
          break;
        }
        ri = run.above[this.rng.int(run.above.length)];
        s += (this.runs[ri].n - 1) * STEP;
      } else if (s > end) {
        if (!run.next.length) return false;
        const k = this.rng.int(run.next.length / 2) * 2;
        if (run.next[k] >= this.runs.length) return false;
        s = s - end + run.next[k + 1] * STEP;
        ri = run.next[k];
      } else break;
    }
    const run = this.runs[ri];
    if (s < 0 || s > (run.n - 1) * STEP) return false;
    _along.run = ri;
    _along.s = s;
    return true;
  }

  /** The player's own piste is never empty: while fewer ski near them than belong there, one more starts on it out of sight, above or below. */
  private keepCompany(c: Ctx, life: number, active: number, target: number): void {
    const dt = c.dt;
    const moved = dist2(c.px - this.lastPx, c.pz - this.lastPz);
    if (moved > 60) this.pv = 0;
    else if (dt > 0 && moved < dt * FASTEST_V) this.pv += (moved / dt - this.pv) * Math.min(1, dt * 2);
    this.lastPx = c.px;
    this.lastPz = c.pz;
    this.mineT -= dt;
    if (this.mineT <= 0 || c.fill) {
      this.mineT = MINE_EVERY_S;
      this.findMine(c);
    }
    this.companyT -= dt;
    const alone = this.mine < 0 || c.outOfView || !!this.suppress?.(c.px, c.pz);
    this.paceCompany(c, alone);
    if (alone || (this.companyT > 0 && !c.fill)) return;
    this.companyT = 1;
    const run = this.runs[this.mine];
    const moving = c.pmode === "ski" && this.pv > MOVING_V;
    const wanted = Math.min(target, companyWanted(run.diff, hash01(this.mine, 71), life, wxCrowd("ski"), c.budget));
    this.at(run, this.mineS, pt);
    const downX = pt[2],
      downZ = pt[3];
    const friends = this.friendsSkiers?.(c.px, c.pz, COMPANY_R) ?? 0;
    let near = friends;
    let below = 0;
    let passing = 0;
    for (const sk of this.skiers) {
      if (!sk.active || sk.out > 0) continue;
      const far = dist2(sk.x - c.px, sk.z - c.pz);
      if (far > COMPANY_GONE_M) continue;
      const down = (sk.x - c.px) * downX + (sk.z - c.pz) * downZ;
      if (far < COMPANY_R && (!moving || sk.keen > 0 || down > -COMPANY_LEFT_M)) near++;
      if (down > 0 && Math.abs((sk.x - c.px) * downZ - (sk.z - c.pz) * downX) < COMPANY_BESIDE_M + down * COMPANY_WIDENS) below++;
      if (sk.keen > 0 && down < 0 && far < COMPANY_R) passing++;
    }
    if (friends >= wanted) return;
    if (moving && !c.fill) {
      const above = this.pv * COMPANY_PASS[0] < COMPANY_PASS_V && passing < Math.max(1, Math.round(wanted * COMPANY_PASSING)) && near < wanted;
      const side = above && (below >= wanted || this.rng.chance(0.5)) ? -1 : below < wanted ? 1 : 0;
      if (side && this.joinMine(c, active < target, true, side)) this.companyT = this.rng.range(COMPANY_EVERY_S[0], COMPANY_EVERY_S[1]);
      return;
    }
    for (let k = 0; k < (c.fill ? wanted : 1) && near < wanted; k++) {
      if (!this.joinMine(c, active < target, false, 0)) return;
      near++;
      active++;
      this.companyT = this.rng.range(COMPANY_EVERY_S[0], COMPANY_EVERY_S[1]);
    }
  }

  /** Those who come down to pass go faster than the player until they are by; when the player leaves the piste all go on as anybody. */
  private paceCompany(c: Ctx, alone: boolean): void {
    if (!alone) this.at(this.runs[this.mine], this.mineS, pt);
    for (const sk of this.skiers) {
      if (sk.keen === 0) continue;
      const dx = sk.x - c.px,
        dz = sk.z - c.pz;
      const down = dx * pt[2] + dz * pt[3];
      const passes = sk.keen > 0;
      if (!sk.active || alone || dist2(dx, dz) > COMPANY_GONE_M || (passes ? down > COMPANY_PAST_M : down < -COMPANY_LEFT_M)) {
        if (passes) sk.vTarget = sk.ownV;
        sk.keen = 0;
      } else if (passes) {
        const catchUp = down < -COMPANY_CLOSE_M ? COMPANY_CATCH_UP_V : 0;
        sk.vTarget = down < 0 ? Math.max(sk.ownV, Math.min(COMPANY_PASS_V, this.pv * sk.keen + catchUp)) : sk.vTarget;
      }
    }
  }

  /** `side`: 1 puts them below the player, -1 above, 0 either */
  private joinMine(c: Ctx, room: boolean, moving: boolean, side: number): boolean {
    const r = this.rng;
    for (let tries = 0; tries < COMPANY_TRIES; tries++) {
      const up = side ? side < 0 : c.fill ? r.chance(0.5) : tries % 2 === 0;
      const reach = c.fill ? COMPANY_R : 0;
      const off = up
        ? -r.range(reach ? COMPANY_FILL_ROOM_M : COMPANY_UP_M[0], reach || (moving ? COMPANY_UP_MOVING_M : COMPANY_UP_M[1]))
        : r.range(reach ? COMPANY_FILL_ROOM_M : COMPANY_DOWN_M[0], reach || (moving ? COMPANY_DOWN_MOVING_M : COMPANY_DOWN_M[1]));
      if (!this.alongMine(off)) continue;
      const run = this.runs[_along.run];
      this.at(run, _along.s, pt);
      const rests = !up && moving ? clamp((dist2(pt[0] - c.px, pt[1] - c.pz) - COMPANY_SETS_OFF_M) / this.pv, 0, COMPANY_RESTS_S) : 0;
      const base = rests > 0 ? (r.chance(0.5) ? 1 : -1) * r.range(COMPANY_RESTS_ASIDE[0], COMPANY_RESTS_ASIDE[1]) : r.range(-BASE_MOST, BASE_MOST);
      const x = pt[0] - pt[3] * base * 0.4,
        z = pt[1] + pt[2] * base * 0.4;
      if (dist2(x - c.px, z - c.pz) < COMPANY_ROOM_M || this.suppress?.(x, z) || this.closedAt(x, z, COMPANY_ROOM_M)) continue;
      if (this.friendSees?.(x, z)) continue;
      const y = this.world.heightAt(x, z);
      if (!c.fill && !spawnHidden(c, x, y, z, 760, COMPANY_CAM_M) && !this.overLip(c, x, y, z)) continue;
      const sk = (room ? this.skiers.find((q) => !q.active) : undefined) ?? this.farthest(c);
      if (!sk) return false;
      if (sk.active) this.kill(sk, c);
      this.setup(sk, up && moving && run.diff === "novice" ? "easy" : run.diff);
      if (up && moving && sk.plough) {
        sk.plough = false;
        sk.role = "skier";
        sk.kind = "person";
        sk.look = makeLook(r, "ski");
        sk.h = 1.9 * sk.look.scale;
        sk.vTarget = r.range(5, 9);
        sk.amp = r.range(2.5, 7);
        sk.wave = r.range(14, 34);
      }
      sk.run = _along.run;
      sk.s = _along.s;
      sk.x = x;
      sk.z = z;
      sk.y = y;
      sk.yaw = Math.atan2(-pt[2], -pt[3]);
      sk.active = true;
      sk.base = base;
      sk.phase = 0;
      sk.keen = -1;
      if (up && !sk.plough) {
        sk.keen = r.range(COMPANY_PASS[0], COMPANY_PASS[1]);
        sk.ownV = sk.vTarget;
      } else if (rests > 0) {
        sk.restT = rests;
        sk.v = 0;
      }
      return true;
    }
    return false;
  }

  private overLip(c: Ctx, x: number, y: number, z: number): boolean {
    return dist2(x - c.cam.x, z - c.cam.z) >= COMPANY_DOWN_M[0] && behindGround(this.world, c.cam.x, c.cam.y, c.cam.z, x, y, z);
  }

  /** the skier farthest from the player that nobody can see, to be somebody else nearer by */
  private farthest(c: Ctx): Skier | null {
    let best: Skier | null = null;
    let far = COMPANY_TAKEN_FROM_M;
    for (const q of this.skiers) {
      if (!q.active || q.racer || q.leader || q.fight || q.friends || q.keen !== 0) continue;
      const d = dist2(q.x - c.px, q.z - c.pz);
      if (d <= far || !this.unwatched(q, c)) continue;
      far = d;
      best = q;
    }
    return best;
  }

  private stepSkier(sk: Skier, c: Ctx, dt: number, active: number, target: number): boolean {
    const dPl = dist2(sk.x - c.px, sk.z - c.pz);
    if (sk.racer) {
      this.stepRacer(sk, sk.racer, c, tierDt(sk, dPl, dt, 0.1), dPl);
      return false;
    }
    const atEnd = !sk.leader && sk.s >= (this.lines[sk.run].n - 1) * STEP - 0.05 && !this.lines[sk.run].next.length;
    const ceded = !sk.leader && !sk.fight && !!this.suppress?.(sk.x, sk.z);
    const spare = ceded || (active > target + 5 && dPl > 200 && !sk.leader);
    if (dPl > DESPAWN_R || ((atEnd || sk.out > 0) && this.goneUnnoticed(sk, c)) || (spare && this.unwatched(sk, c))) {
      this.kill(sk, c);
      return true;
    }
    if (sk.fight) return false;
    dt = tierDt(sk, dPl, dt, 0.1);
    if (dt <= 0) return false;
    sk.talkT -= dt;
    this.groan(sk, c, dPl, dt);
    if (sk.out > 0) {
      this.runOut(sk, c, dt);
      return false;
    }
    const wasOn = !!this.closedAt(sk.x, sk.z);
    this.turnPast(sk);
    const run = this.lines[sk.run];
    this.followLeader(sk, run, dt);
    this.pace(sk, run, dt);
    if (Math.abs(sk.base) > BASE_MOST && sk.v > 1) sk.base -= Math.sign(sk.base) * BACK_IN * dt;
    sk.s += sk.v * dt;
    if (sk.v > 0.3) sk.phase += ((sk.v * dt) / sk.wave) * Math.PI * 2;
    if (!run.next.length && !sk.leader && sk.fallT <= 0 && (run.n - 1) * STEP - sk.s < clamp((sk.v * sk.v) / 6.4 - 6, 8, 30) && !this.goneUnnoticed(sk, c)) {
      this.startRunOut(sk, run);
      return false;
    }
    if (sk.s >= (run.n - 1) * STEP - 0.01) {
      if (run.next.length && !sk.leader) {
        const k = this.rng.int(run.next.length / 2) * 2;
        const drags = sk.run < this.runs.length;
        sk.run = run.next[k];
        sk.s = run.next[k + 1] * STEP;
        for (const f of this.skiers)
          if (drags && f.active && f.leader === sk) {
            f.run = sk.run;
            f.s = Math.max(0, sk.s - f.lag);
          }
      } else if (!sk.leader && this.goneUnnoticed(sk, c)) {
        this.kill(sk, c);
        return true;
      } else {
        sk.s = (run.n - 1) * STEP - 0.02;
        this.startRunOut(sk, run);
        return false;
      }
    }
    if (sk.offLift && !this.lines[sk.run].fromLift) sk.amp += (sk.swing - sk.amp) * Math.min(1, dt * SWING_RATE);
    this.followTrack(sk, c, dt);
    if (!wasOn) this.stayBeside(sk);
    return false;
  }

  private raceRun = -1;
  private raceLine = 0;
  private readonly waiting: SkiRacer[] = [];

  /** calls racers to the top of a piste: they walk in from out of sight and stand ready beside the player */
  callRacers(pisteId: string, racers: readonly SkiRacer[], px: number, pz: number): boolean {
    for (const sk of this.skiers) if (sk.racer) this.freeRacer(sk.racer);
    this.waiting.length = 0;
    this.raceRun = this.runs.findIndex((r) => r.id === pisteId);
    if (this.raceRun < 0) return false;
    const run = this.runs[this.raceRun];
    // a building can stand beside the very top; the line-up is then a little further down
    const fits = (room: number) => RACE_LINES_S.find((s) => this.lineUp(run, s, racers, px, pz, room));
    const line = fits(RACE_ROOM_M) ?? fits(0);
    if (line === undefined) return false;
    this.raceLine = line;
    this.waiting.push(...racers);
    return true;
  }

  private lineUp(run: Run, s: number, racers: readonly SkiRacer[], px: number, pz: number, room: number): boolean {
    this.at(run, s, pt);
    let k = 0;
    for (const lane of RACE_LANES) {
      if (k >= racers.length) break;
      const x = pt[0] - pt[3] * lane,
        z = pt[1] + pt[2] * lane;
      if (dist2(x - px, z - pz) < room || this.walls.blocked(x, z, 0.6) >= 0 || this.world.collide(this.probe.set(x, 0, z), 0.6)) continue;
      racers[k++].lane = lane;
    }
    return k >= racers.length;
  }

  startRacers(): void {
    for (const sk of this.skiers)
      if (sk.active && sk.racer?.phase === "ready") {
        sk.racer.phase = "run";
        sk.racer.wait = (RACE_LINES_S[0] - this.raceLine) / RACE_HEAD_START_V;
      }
  }

  /** the racer goes on as an ordinary skier */
  freeRacer(r: SkiRacer): void {
    const w = this.waiting.indexOf(r);
    if (w >= 0) this.waiting.splice(w, 1);
    for (const sk of this.skiers) {
      if (sk.racer !== r) continue;
      sk.racer = null;
      sk.vTarget = r.plough ? 4 : 8;
      if (sk.out > 0) {
        sk.out = 4;
        sk.v = 0;
        sk.outT = 1e9;
      }
    }
  }

  private bringRacers(c: Ctx, dt: number): void {
    const run = this.runs[this.raceRun];
    for (let i = this.waiting.length - 1; i >= 0; i--) {
      const r = this.waiting[i];
      r.wait -= dt;
      if (r.wait > 0) continue;
      const a = this.rng.range(0, Math.PI * 2),
        d = this.rng.range(RACE_NEAR_M, RACE_FAR_M);
      this.at(run, this.raceLine, pt);
      const gx = pt[0] - pt[3] * r.lane,
        gz = pt[1] + pt[2] * r.lane;
      // the walk is shortest from around their place, but the player may be looking at all of that
      const around = this.rng.chance(0.5);
      const x = (around ? gx : c.px) + Math.sin(a) * d,
        z = (around ? gz : c.pz) + Math.cos(a) * d;
      if (dist2(x - c.px, z - c.pz) < RACE_NEAR_M) continue;
      const y = this.world.heightAt(x, z);
      if (!unseen(c, x, y, z, 760) || this.walls.blocked(x, z, 0.9) >= 0) continue;
      const P = this.probe.set(x, 0, z);
      if (this.world.collide(P, 0.9)) continue;
      this.viaX = gx;
      this.viaZ = gz;
      if (!this.clearWalk(x, z, gx, gz) && !this.wayRound(x, z, gx, gz) && r.wait > -RACE_CHOOSY_S) continue;
      const sk = this.freeOrUnwatched(c);
      if (!sk) return;
      if (sk.active) this.kill(sk, c);
      this.setup(sk, run.diff);
      Object.assign(sk, {
        active: true,
        racer: r,
        look: r.look,
        board: r.board,
        plough: r.plough,
        role: r.kid ? "kid" : r.board ? "boarder" : "skier",
        kind: r.kid ? "kid" : "person",
        h: 1.9 * r.look.scale,
        run: this.raceRun,
        s: this.raceLine,
        v: 0,
        amp: 0,
        phase: 0,
        wave: r.skill.wave,
        base: r.lane / 0.4,
        out: 3,
        dest: 0,
        outT: 1e9,
        gx: this.viaX,
        gz: this.viaZ,
        wx: gx,
        wz: gz,
        x,
        y,
        z,
        yaw: Math.atan2(x - this.viaX, z - this.viaZ),
      });
      r.phase = "come";
      this.waiting.splice(i, 1);
    }
  }

  private viaX = 0;
  private viaZ = 0;

  /** a corner to walk by when something stands in the straight way; it keeps off the line where the others wait */
  private wayRound(x: number, z: number, gx: number, gz: number): boolean {
    const ux = pt[2],
      uz = pt[3];
    for (let i = 0; i < RACE_ROUND_TRIES; i++) {
      const a = this.rng.range(0, Math.PI * 2),
        d = this.rng.range(RACE_OFF_LINE_M, RACE_ROUND_M);
      const dx = Math.sin(a) * d,
        dz = Math.cos(a) * d;
      if (Math.abs(dx * ux + dz * uz) < RACE_OFF_LINE_M || d + dist2(gx + dx - x, gz + dz - z) > RACE_WAY_M) continue;
      if (!this.clearWalk(gx + dx, gz + dz, gx, gz) || !this.clearWalk(x, z, gx + dx, gz + dz)) continue;
      this.viaX = gx + dx;
      this.viaZ = gz + dz;
      return true;
    }
    return false;
  }

  private clearWalk(x: number, z: number, gx: number, gz: number): boolean {
    const n = Math.ceil(dist2(gx - x, gz - z));
    for (let i = 0; i < n; i++) {
      const wx = x + ((gx - x) * i) / n,
        wz = z + ((gz - z) * i) / n;
      if (this.walls.blocked(wx, wz, 0.5) >= 0 || this.world.collide(this.probe.set(wx, 0, wz), RACE_BODY_M)) return false;
    }
    return true;
  }

  private stepRacer(sk: Skier, r: SkiRacer, c: Ctx, dt: number, dPl: number): void {
    if (sk.fight || dt <= 0) return;
    sk.talkT -= dt;
    if (r.line && dPl < RACE_HEAR_M) c.say(r.line, sk.x, sk.y + sk.h + 0.3, sk.z, false, r.name, sk);
    r.line = "";
    if (r.phase === "done") return this.freeRacer(r);
    if (r.phase === "come") return this.runOut(sk, c, dt);
    const run = this.runs[sk.run];
    if (r.phase === "ready") {
      sk.v = 0;
      sk.av *= Math.exp(-3 * dt);
      this.at(run, sk.s, pt);
      sk.yaw += angDiff(sk.yaw, Math.atan2(-pt[2], -pt[3])) * Math.min(1, dt * 4);
      return this.followTrack(sk, c, dt);
    }
    r.wait += dt;
    if (r.wait > r.skill.react) this.racePace(sk, r, run, dt);
    this.followTrack(sk, c, dt);
  }

  private racePace(sk: Skier, r: SkiRacer, run: Run, dt: number): void {
    if (r.falls.length && sk.s >= r.falls[0]) {
      r.falls.shift();
      if (sk.fallT <= 0) {
        sk.fallT = this.rng.range(3, 4.5);
        sk.fallStyle = sk.board ? 2 : this.rng.int(3);
      }
    }
    if (sk.fallT > 0) {
      sk.fallT -= dt;
      sk.v = Math.max(0, sk.v - (3.5 + 0.12 * sk.v) * dt);
    } else {
      this.at(run, sk.s, pt);
      const h0 = this.world.heightAt(pt[0], pt[1]);
      this.at(run, sk.s + STEP * 2, pt);
      const drop = h0 - this.world.heightAt(pt[0], pt[1]);
      sk.v = raceSpeed(sk.v, drop / dist2(drop, STEP * 2), r.skill, PISTE_MU * wx.skiMu, dt);
    }
    sk.amp = raceAmp(r.skill, sk.s);
    sk.base = laneAt(r.lane, sk.s) / 0.4;
    const ds = sk.v * alongShare(sk.amp, sk.wave) * dt;
    sk.phase += (ds / sk.wave) * Math.PI * 2;
    sk.s = Math.min(sk.s + ds, (run.n - 1) * STEP - 0.02);
    r.s = sk.s;
  }

  private groan(sk: Skier, c: Ctx, dPl: number, dt: number): void {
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
        );
      }
    }
  }

  private followLeader(sk: Skier, run: Run, dt: number): void {
    if (sk.leader) {
      if (!sk.leader.active || sk.leader.out > 0) {
        sk.leader = null;
      } else if (sk.leader.run === sk.run) {
        const want = sk.leader.s - sk.lag;
        sk.v = clamp((want - sk.s) * 1.5 + sk.leader.v, 0, 6);
        if (sk.leader.fallT > 0 || sk.leader.restT > 0) sk.v = Math.max(0, sk.v * 0.5);
        sk.phase = sk.leader.phase - (sk.lag / sk.leader.wave) * Math.PI * 2;
        sk.amp = sk.leader.amp;
        sk.base = sk.leader.base;
      } else if (sk.s >= (run.n - 2) * STEP) {
        const past = sk.run >= this.runs.length && run.next.length > 0;
        sk.run = past ? run.next[0] : sk.leader.run;
        sk.s = past ? run.next[1] * STEP : Math.max(0, sk.leader.s - sk.lag);
      } else if (sk.fallT <= 0 && sk.talkT <= 0) sk.v += (PUPIL_ALONE_V - sk.v) * Math.min(1, dt * 0.8);
    }
  }

  private pace(sk: Skier, run: Run, dt: number): void {
    if (sk.fallT > 0) {
      sk.fallT -= dt;
      sk.v = Math.max(0, sk.v - (3.5 + 0.12 * sk.v) * dt);
    } else if (sk.restT > 0 || sk.talkT > 0) {
      sk.restT -= dt;
      sk.v = Math.max(0, sk.v - 6 * dt);
    } else if (run.fromLift) sk.v += (Math.min(sk.vTarget, LIFT_V + sk.s * LIFT_V_PER_M) - sk.v) * Math.min(1, dt * 0.8);
    else if (!sk.leader) {
      sk.v += (sk.vTarget - sk.v) * Math.min(1, dt * 0.8);
      const pFall = sk.plough ? 0.012 : sk.board ? 0.006 : 0.0025;
      if (!(!run.next.length && (run.n - 1) * STEP - sk.s < 60) && this.rng.chance(pFall * dt * 4)) {
        sk.fallT = this.rng.range(2.5, 6);
        sk.fallStyle = sk.board ? 2 : this.rng.int(3);
      } else if (this.rng.chance(0.004 * dt * 4)) sk.restT = this.rng.range(4, 12);
    } else if (sk.plough && this.rng.chance(0.006 * dt * 4)) {
      sk.fallT = this.rng.range(2, 4);
      sk.fallStyle = 2;
    }
  }

  private followTrack(sk: Skier, c: Ctx, dt: number): void {
    const R = this.lines[sk.run];
    this.at(R, sk.s, pt);
    const nx = -pt[3],
      nz = pt[2];
    if (dt > 0) this.avoid(sk, c, pt[0], pt[1], pt[2], pt[3], sk.base * 0.4 + sk.amp * Math.sin(sk.phase), dt);
    const lat = sk.base * 0.4 + sk.amp * Math.sin(sk.phase) + sk.av;
    const tx = pt[0] + nx * lat,
      tz = pt[1] + nz * lat;
    const ox = sk.x - (tx + sk.jx),
      oz = sk.z - (tz + sk.jz);
    if (sk.on !== sk.run || dist2(ox, oz) > (sk.v * dt * 1.5) / alongShare(sk.amp, sk.wave) + LEAP_M) {
      sk.on = sk.run;
      sk.jx += ox - Math.sin(sk.yaw) * sk.v * dt;
      sk.jz += oz - Math.cos(sk.yaw) * sk.v * dt;
    }
    const ek = Math.max(Math.exp(-2.5 * dt), 1 - (GLIDE * sk.v * dt) / (dist2(sk.jx, sk.jz) || 1));
    sk.jx *= ek;
    sk.jz *= ek;
    if (Math.abs(sk.jx) + Math.abs(sk.jz) < 0.01) sk.jx = sk.jz = 0;
    const mx = tx + sk.jx - sk.x,
      mz = tz + sk.jz - sk.z;
    const m = dist2(mx, mz);
    sk.x = tx + sk.jx;
    sk.z = tz + sk.jz;
    if (this.walls.pushOut(sk.x, sk.z, 0.4) && Number.isFinite(WALL.x + WALL.z)) {
      sk.jx += WALL.x - sk.x;
      sk.jz += WALL.z - sk.z;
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
    if (dt > 0) this.resolve(sk, c, nx, nz, dt); // never inside a trunk / pylon / prop / other skier / you
    this.lean(sk, dt);
    const fx = -Math.sin(sk.yaw),
      fz = -Math.cos(sk.yaw);
    sk.slope = Math.atan2(this.world.heightAt(sk.x + fx, sk.z + fz) - this.world.heightAt(sk.x - fx, sk.z - fz), 2);
    sk.edge = Math.sin(sk.phase);
  }

  budget = 1;

  private gHead = new Int32Array(GRID).fill(-1);
  private gNext = new Int32Array(MAX_SKIERS);
  private plx = NaN;
  private plz = NaN;
  private pvx = 0;
  private pvz = 0;
  readonly remote = new Float64Array(64);
  remoteN = 0;
  readonly hits: SkierHit[] = [];
  private hitPool: SkierHit[] = [];
  private towerCells: Map<number, number[]> | null = null;
  private probe = new THREE.Vector3();
  readonly colStats = { dodges: 0, playerHits: 0, playerCrashes: 0, npcHits: 0, npcFalls: 0, pushOuts: 0 };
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

  private bendPoles(sk: Skier, dt: number): void {
    const step = sk.v * dt;
    bendyPoles.pass(sk.x + Math.sin(sk.yaw) * step, sk.z + Math.cos(sk.yaw) * step, sk.x, sk.z, sk.y, POLES_BODY_M, dt);
  }

  private readonly standing: QueueMember[] = [];
  private readonly addStanding = (g: QueueMember[]): void => {
    for (let i = 0; i < g.length; i++) this.standing.push(g[i]);
  };

  private roundStanding(sk: Skier, nx: number, nz: number, dt: number): void {
    for (let i = 0; i < this.standing.length; i++) {
      const o = this.standing[i];
      const ox = sk.x - o.x,
        oz = sk.z - o.z;
      const d = dist2(ox, oz);
      if (d >= STANDING_M) continue;
      const ov = STANDING_M - d;
      const across = (ox * nx + oz * nz) / (d || 1);
      const side = Math.abs(across) > 0.2 ? Math.sign(across) : sk.av < 0 ? -1 : 1;
      const step = Math.min(ov, STANDING_V * dt);
      sk.x += nx * side * step;
      sk.z += nz * side * step;
      sk.av += side * step;
    }
  }

  private colPrep(c: Ctx, dt: number): void {
    this.standing.length = 0;
    this.views.forEach(this.addStanding);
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
      if (dist2(vx, vz) < 40) {
        this.pvx += (vx - this.pvx) * k;
        this.pvz += (vz - this.pvz) * k;
      } else this.pvx = this.pvz = 0;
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

  private playerOut(c: Ctx): boolean {
    return c.pmode === "walk" || c.pmode === "ski" || c.pmode === "crashed";
  }

  private obst(ox: number, oz: number, or: number, dyn: boolean): void {
    const dx = this.aX - ox,
      dz = this.aZ - oz;
    const m = this.aR + or;
    const d2 = dx * dx + dz * dz;
    if (d2 >= m * m) return;
    const d = Math.sqrt(d2);
    const ov = m - d;
    const s = dx * this.aNx + dz * this.aNz;
    const sign = Math.abs(s) > 0.2 ? Math.sign(s) : this.aSide;
    this.aLat += sign * ov;
    this.aPen = Math.max(this.aPen, ov / m);
    if (dyn) this.aDyn = Math.max(this.aDyn, ov / m);
  }

  private obstacles(sk: Skier, c: Ctx, x: number, z: number, r: number, dx: number, dz: number): void {
    this.aX = x;
    this.aZ = z;
    this.aR = r;
    forestRegistry.current?.eachTrunk(x, z, r, this.treeFn);
    const tl = this.towerCells!.get(cellOf(x, z));
    if (tl) for (const i of tl) this.obst(liftTowers[i], liftTowers[i + 1], liftTowers[i + 2] + 0.3, false);
    const cx = Math.floor(x / CELL),
      cz = Math.floor(z / CELL);
    for (let ix = cx - 1; ix <= cx + 1; ix++)
      for (let iz = cz - 1; iz <= cz + 1; iz++) {
        for (let j = this.gHead[((ix * 73856093) ^ (iz * 19349663)) & (GRID - 1)]; j >= 0; j = this.gNext[j]) {
          const o = this.skiers[j];
          if (o === sk || !o.active || o.leader === sk || sk.leader === o) continue;
          if (Math.abs(o.x - x) > r + 1 || Math.abs(o.z - z) > r + 1) continue;
          if ((o.x - sk.x) * dx + (o.z - sk.z) * dz < 0.5) continue;
          if (o.out === 0 && o.fallT <= 0 && o.v > sk.v * 0.95) continue;
          this.obst(o.x, o.z, 0.45, true);
        }
      }
    if (sk.offLift) for (let i = 0; i < this.standing.length; i++) this.obst(this.standing[i].x, this.standing[i].z, 0.45, true);
    if (this.playerOut(c)) this.obst(c.px, c.pz, c.pmode === "crashed" ? 0.9 : 0.55, true);
    for (let i = 0; i < this.remoteN; i++) this.obst(this.remote[i * 2], this.remote[i * 2 + 1], 0.55, true);
    const P = this.probe;
    P.set(x, 0, z);
    if (this.world.collide(P, r * 0.8)) {
      const px = P.x - x,
        pz = P.z - z;
      const pl = dist2(px, pz);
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
    if (sk.fallT > 0 || sk.v < 0.6 || dist2(sk.x - c.cam.x, sk.z - c.cam.z) > 400) {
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
    } else want = sk.av * 0.6;
    want = clamp(want, -AV_MAX - lat0, AV_MAX - lat0);
    const rate = (this.aLat !== 0 ? 2.5 + 0.35 * sk.v : 1.2) * dt;
    sk.av += clamp(want - sk.av, -rate, rate);
    if (near > 0.35 || dyn > 0.3) sk.v = Math.max(0, sk.v - (3 + 6 * Math.max(near, dyn)) * dt);
  }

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
          if (o === sk || !o.active || o.fight || (sk.racer?.phase === "ready" && o.racer)) continue;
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
            const rel = -((svx + Math.sin(o.yaw) * o.v) * ux + (svz + Math.cos(o.yaw) * o.v) * uz);
            if (rel > 3) {
              sk.hitCD = o.hitCD = 2;
              this.colStats.npcHits++;
              if (rel > 6.5 && this.rng.chance(0.15)) {
                sk.fallT = this.rng.range(2.5, 5);
                sk.fallStyle = sk.board ? 2 : this.rng.int(3);
                this.colStats.npcFalls++;
              }
              if (dist2(sk.x - c.px, sk.z - c.pz) < 40) c.say(this.rng.pick(NPC_NPC), sk.x, sk.y + sk.h + 0.3, sk.z, true, "Skier");
            }
          }
        }
    if (sk.offLift) this.roundStanding(sk, nx, nz, dt);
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
          const rel = dist2(rvx, rvz);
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

  takeHits(fn: (h: SkierHit) => void): void {
    for (const h of this.hits) {
      fn(h);
      this.hitPool.push(h);
    }
    this.hits.length = 0;
  }

  private wallsC: Walls | null = null;
  private get walls(): Walls {
    return (this.wallsC ??= wallsOf(this.world));
  }

  private lean(sk: Skier, dt: number, extra = 0): void {
    const rate = clamp(sk.yawRate, -1.6, 1.6);
    const fade = clamp((sk.v - 1.5) / 3.5, 0, 1);
    const want = sk.fallT > 0 ? 0 : clamp(Math.atan((rate * sk.v) / 9.8) * fade + extra, -0.6, 0.6);
    sk.leanS += (want - sk.leanS) * Math.min(1, dt * 5);
    if (!Number.isFinite(sk.leanS)) sk.leanS = 0;
  }

  private startRunOut(sk: Skier, run: Run): void {
    const n = run.n;
    const ex = run.pts[(n - 1) * 2],
      ez = run.pts[(n - 1) * 2 + 1];
    const k0 = Math.max(0, n - 4);
    let dx = ex - run.pts[k0 * 2],
      dz = ez - run.pts[k0 * 2 + 1];
    const dl = dist2(dx, dz) || 1;
    dx /= dl;
    dz /= dl;
    const r = this.rng;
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
      if (this.walls.blocked(gx, gz, 0.9) >= 0 || this.barred(sk.x, sk.z, gx, gz)) continue;
      let near = Infinity;
      for (const o of this.skiers) if (o.active && o !== sk && o.out > 0) near = Math.min(near, dist2(o.gx - gx, o.gz - gz), dist2(o.x - gx, o.z - gz));
      for (const q of this.queues.values()) for (const m of q) near = Math.min(near, dist2(m.x - gx, m.z - gz) + 0.4);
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
    sk.leader = null;
    sk.restT = 0;
    sk.jx = sk.jz = 0;
    sk.stopS = r.chance(0.5) ? 1 : -1;
    sk.outT = 0;
  }

  private runOut(sk: Skier, c: Ctx, dt: number): void {
    if (sk.fallT > 0) {
      sk.fallT -= dt;
      sk.v = Math.max(0, sk.v - (3.5 + 0.12 * sk.v) * dt);
    }
    this.roX = 0;
    this.roZ = 0;
    this.roLean = 0;
    const on = sk.racer ? null : this.closedAt(sk.x, sk.z);
    if (on && sk.out > 1) this.walkOffCourse(sk, on);
    const yaw0 = sk.yaw;
    if (sk.out === 1) this.brakeToStop(sk, c, dt);
    else if (sk.out === 2 || sk.out === 4) this.waitAtStop(sk, dt);
    else if (sk.out === 3 && this.walkOff(sk, c, dt)) return;
    this.separate(sk, c);
    const mx = this.roX,
      mz = this.roZ,
      extraLean = this.roLean;
    let px = this.sepX,
      pz = this.sepZ;
    const pl = dist2(px, pz),
      pmax = 2.5 * dt;
    if (pl > pmax) {
      px *= pmax / pl;
      pz *= pmax / pl;
    }
    const wall = slideMove(this.walls, sk, mx + px, mz + pz, 0.4, sk.out === 3 ? sk : null, dt);
    if (wall && sk.out === 1) sk.v = Math.max(0, sk.v - 8 * dt);
    if (!on && !sk.racer && this.stayBeside(sk)) {
      sk.gx = sk.x;
      sk.gz = sk.z;
      if (sk.out === 3) this.pickWalk(sk);
    }
    if (sk.out === 1 && pl > 0.3) {
      sk.gx += px;
      sk.gz += pz;
    }
    sk.y = this.world.heightAt(sk.x, sk.z);
    if (sk.out === 3 && sk.v > 0.1) {
      const mv = dist2(mx, mz);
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

  private brakeToStop(sk: Skier, c: Ctx, dt: number): void {
    const r = this.rng;
    const dx = sk.gx - sk.x,
      dz = sk.gz - sk.z;
    const d = dist2(dx, dz);
    // braking: never faster than what stops on the spot (~3 m/s²), plus snow friction
    const a = sk.plough ? 2 : 3.2;
    sk.v = Math.max(0, Math.min(sk.v - 0.6 * dt, Math.sqrt(2 * a * Math.max(0, d - 0.2)) + 0.2));
    if (sk.fallT <= 0 && d > 0.05 && sk.v > 0.3) {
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
      this.roX = (dx / d) * step;
      this.roZ = (dz / d) * step;
      const head = Math.atan2(-dx, -dz);
      const across = sk.plough || sk.board ? 0 : clamp((sk.v - 1) / 3, 0, 1) * 1.2 * sk.stopS;
      sk.yaw += angDiff(sk.yaw, head + across) * Math.min(1, dt * 4);
      this.roLean = across ? -0.12 * sk.stopS * clamp(sk.v / 6, 0, 1) : 0;
    }
    if (d < 0.3 || (sk.v < 0.15 && sk.fallT <= 0)) {
      sk.out = 2;
      sk.v = 0;
      sk.outT = r.range(4, 14);
    }
  }

  private waitAtStop(sk: Skier, dt: number): void {
    sk.v = 0;
    if (sk.talkT <= 0 && sk.fallT <= 0) sk.outT -= dt;
    if (sk.out === 2 && sk.outT <= 0) {
      this.pickWalk(sk);
      if ((sk.out as number) === 3) sk.outT = 25 + dist2(sk.gx - sk.x, sk.gz - sk.z) * 1.3;
    } else if (sk.out === 4 && sk.dest === 2) sk.yaw += angDiff(sk.yaw, Math.atan2(-(sk.gx - sk.x), -(sk.gz - sk.z))) * Math.min(1, dt * 3);
  }

  private walkOff(sk: Skier, c: Ctx, dt: number): boolean {
    const r = this.rng;
    const dx = sk.gx - sk.x,
      dz = sk.gz - sk.z;
    const d = dist2(dx, dz);
    const left = sk.racer ? d + dist2(sk.wx - sk.gx, sk.wz - sk.gz) : d;
    sk.outT -= dt;
    sk.v = sk.talkT > 0 || sk.fallT > 0 ? 0 : Math.min(sk.racer ? clamp(left / RACE_HURRY_S, RACE_WALK, RACE_HURRY) : 1.25 * (sk.look.scale || 1), left * 2);
    if (d > 0.05) {
      const step = Math.min(d, sk.v * dt);
      this.roX = (dx / d) * step;
      this.roZ = (dz / d) * step;
    }
    if (sk.racer) {
      if (d >= (left > d ? RACE_CORNER_M : 0.6)) return false;
      if (left > d) {
        sk.gx = sk.wx;
        sk.gz = sk.wz;
        return false;
      }
      sk.racer.phase = "ready";
      sk.jx = sk.x - sk.gx;
      sk.jz = sk.z - sk.gz;
      sk.out = 0;
      sk.v = 0;
      return true;
    }
    if (d < (sk.dest === 1 ? 1.2 : 0.6) || sk.outT <= 0) {
      if (sk.dest === 1 && d < 1.2) {
        this.kill(sk, c);
        return true;
      }
      if (sk.dest === 0 && sk.outT > 0 && sk.legs < WALK_LEGS) {
        sk.legs++;
        const m = dist2(sk.gx - sk.wx, sk.gz - sk.wz) || 1;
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
        if (!sk.racer && this.barred(sk.x, sk.z, sk.gx, sk.gz)) this.pickWalk(sk);
        return true;
      }
      sk.out = 4;
      sk.v = 0;
      sk.outT = 1e9;
      const l = sk.dest === 2 ? this.world.liftNear(sk.x, sk.z, 150) : null;
      if (l) {
        sk.gx = l.points[0][0];
        sk.gz = l.points[0][1];
      } else sk.dest = 0;
    }
    return false;
  }

  private separate(sk: Skier, c: Ctx): void {
    const mx = this.roX,
      mz = this.roZ;
    let px = 0,
      pz = 0;
    const gcx = Math.floor(sk.x / CELL),
      gcz = Math.floor(sk.z / CELL);
    for (let ix = gcx - 1; ix <= gcx + 1; ix++)
      for (let iz = gcz - 1; iz <= gcz + 1; iz++)
        for (let j = this.gHead[((ix * 73856093) ^ (iz * 19349663)) & (GRID - 1)]; j >= 0; j = this.gNext[j]) {
          const o = this.skiers[j];
          if (o === sk || !o.active || (o.out === 0 && !(sk.racer && o.racer))) continue;
          const ox = sk.x + mx - o.x,
            oz = sk.z + mz - o.z;
          const d2 = ox * ox + oz * oz;
          if (d2 > 1.44 || d2 < 1e-8) continue;
          const d = Math.sqrt(d2);
          px += (ox / d) * (1.2 - d);
          pz += (oz / d) * (1.2 - d);
        }
    if (this.playerOut(c)) {
      // and the player: step aside, never through you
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
      if (!q.length || Math.abs(q[0].x - sk.x) + Math.abs(q[0].z - sk.z) > 80) continue;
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
    this.sepX = px;
    this.sepZ = pz;
  }

  private bLat = 0;
  private roX = 0;
  private roZ = 0;
  private roLean = 0;
  private sepX = 0;
  private sepZ = 0;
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

  private pickWalk(sk: Skier): void {
    const r = this.rng;
    const w = this.world;
    if (sk.akja || sk.fight) {
      sk.out = 4;
      sk.outT = 1e9;
      return;
    }
    sk.out = 3;
    sk.outT = 60;
    sk.wallT = 0;
    sk.legs = 0;
    sk.wx = sk.x;
    sk.wz = sk.z;
    const roll = r.next();
    const lift = roll < 0.45 ? w.liftNear(sk.x, sk.z, 90) : null;
    if (lift && lift.points.length > 1) {
      const [bx, bz] = lift.points[0];
      const [nx, nz] = lift.points[1];
      let ux = nx - bx,
        uz = nz - bz;
      const ul = dist2(ux, uz) || 1;
      ux /= ul;
      uz /= ul;
      let back = lift.type === "gondola" ? 14 : lift.type === "chair_lift" ? 10.5 : 5;
      for (const [k, q] of this.queues) if (k.startsWith(lift.id + "|")) for (const m of q) back = Math.max(back, (bx - m.x) * ux + (bz - m.z) * uz + 1.4);
      let waiting = 0;
      for (const o of this.skiers) if (o.active && o !== sk && o.out >= 3 && o.dest === 2 && dist2(o.gx - bx, o.gz - bz) < back + 40) waiting++;
      back += waiting * 1.3;
      const gx = bx - ux * back,
        gz = bz - uz * back;
      if (waiting < 6 && this.walls.blocked(gx, gz, 0.5) < 0 && !this.barred(sk.x, sk.z, gx, gz)) {
        sk.gx = gx;
        sk.gz = gz;
        sk.dest = 2;
        return;
      }
    }
    const v = roll < 0.8 ? w.venueNear(sk.x, sk.z, 120) : null;
    if (v && !this.barred(sk.x, sk.z, v.door[0], v.door[1])) {
      sk.gx = v.door[0];
      sk.gz = v.door[1];
      sk.dest = 1;
      return;
    }
    sk.dest = 0;
    for (let i = 0; i < WALK_TRIES; i++) {
      const a = sk.yaw + r.range(-0.8, 0.8) * (1 + i / 2);
      sk.gx = sk.x - Math.sin(a) * 45;
      sk.gz = sk.z - Math.cos(a) * 45;
      if (!this.barred(sk.x, sk.z, sk.gx, sk.gz)) return;
    }
    sk.gx = sk.x;
    sk.gz = sk.z;
    sk.legs = WALK_LEGS;
  }

  /** neither I nor a friend would see them go */
  private unwatched(sk: Skier, c: Ctx): boolean {
    return sk.out > 0 ? this.goneUnnoticed(sk, c) : unseen(c, sk.x, sk.y, sk.z, 760) && !this.shown?.(sk);
  }

  /** the same at the end of a piste, where a friend who stands near but looks elsewhere would keep everybody who ever came down */
  private goneUnnoticed(sk: Skier, c: Ctx): boolean {
    return unseen(c, sk.x, sk.y, sk.z, 760) && !(this.shown?.(sk) && this.friendSees?.(sk.x, sk.z) !== false);
  }

  private freeOrUnwatched(c: Ctx): Skier | undefined {
    return this.skiers.find((q) => !q.active) ?? this.skiers.find((q) => !q.racer && !q.leader && !q.fight && !q.friends && this.unwatched(q, c));
  }

  private kill(sk: Skier, c: Ctx): void {
    sk.active = false;
    for (const f of this.skiers)
      if (f.active && f.leader === sk) {
        if (this.unwatched(f, c)) f.active = false;
        else f.leader = null;
      }
  }

  private updateQueues(c: Ctx, life: number): void {
    const want = new Set<string>();
    const h = Math.floor(c.hour);
    if (life > 0) {
      for (const l of this.world.features.lifts) {
        if (l.type !== "gondola" && l.type !== "chair_lift" && l.type !== "t-bar") continue;
        const [bx, bz] = l.points[0];
        if (dist2(bx - c.px, bz - c.pz) > 300) continue;
        want.add(`${l.id}|${h}`);
      }
    }
    this.syncGroups(c, this.queues, this.queuesPending, want, (k) => this.makeQueue(k, life));
    this.tickQueues(c);
    const vw = new Set<string>();
    const hh = ((c.hour % 24) + 24) % 24;
    if (hh >= 10 && hh < 16)
      for (let i = 0; i < this.spots.length; i += 2) {
        if (dist2(this.spots[i] - c.px, this.spots[i + 1] - c.pz) > 350) continue;
        vw.add(`${i}|${h}|0`);
        if (hash01(i, h) < 0.6) vw.add(`${i}|${h}|1`);
      }
    this.syncGroups(c, this.views, this.viewsPending, vw, (k) => this.makeView(k));
    this.primed = true;
  }

  private primed = false;
  private queuesPending = new Map<string, QueueMember[]>();
  private viewsPending = new Map<string, QueueMember[]>();

  private syncGroups(
    c: Ctx,
    groups: Map<string, QueueMember[]>,
    pending: Map<string, QueueMember[]>,
    want: Set<string>,
    make: (k: string) => QueueMember[],
  ): void {
    const hidden = (g: QueueMember[]) => g.every((m) => unseen(c, m.x, m.y, m.z));
    const spot = (k: string) => k.slice(0, k.indexOf("|"));
    for (const [k, g] of groups) {
      if (want.has(k) || g.some((m) => m.fight)) continue;
      if (!this.primed || hidden(g)) groups.delete(k);
    }
    for (const k of want) {
      if (groups.has(k)) continue;
      const sp = spot(k);
      let taken = false;
      for (const o of groups.keys()) if (spot(o) === sp && o.split("|").slice(2).join("|") === k.split("|").slice(2).join("|")) taken = true;
      if (taken) continue;
      let g = pending.get(k);
      if (!g) pending.set(k, (g = make(k)));
      if (!this.primed || hidden(g)) {
        groups.set(k, g);
        pending.delete(k);
      }
    }
    for (const k of pending.keys()) if (!want.has(k) && !groups.has(k)) pending.delete(k);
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
    const ul = dist2(ux, uz) || 1;
    ux /= ul;
    uz /= ul;
    const px = -uz,
      pz = ux;
    const big = lift.type === "gondola" || lift.name.includes("Express");
    const half = lift.type === "gondola" ? 12 : lift.type === "chair_lift" ? 8.5 : 3;
    const n = Math.round((big ? r.range(22, 40) : r.range(6, 14)) * Math.max(0.3, life) * (0.5 + 0.5 * this.budget));
    const perRow = queueLanes(lift.type);
    const out: QueueMember[] = [];
    const yaw = Math.atan2(-ux, -uz);
    for (let i = 0; i < n; i++) {
      const row = Math.floor(i / perRow);
      const back = half + 2 + row * 2.2 + r.range(-0.3, 0.3);
      const across = laneCentre(i % perRow, perRow) + r.range(-0.2, 0.2);
      const x = bx - ux * back + px * across;
      const z = bz - uz * back + pz * across;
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
    for (let i = out.length - 1; i >= 0; i--) if (!spotFree(this.world, out[i].x, out[i].z, 0.3)) out.splice(i, 1);
    if (lift.type === "chair_lift") this.fills.set(out, { cap: out.length, next: 0 });
    return out;
  }

  takeQueueFront(liftId: string, n: number): QueueLeaver[] {
    const out: QueueLeaver[] = [];
    const lift = this.world.features.lifts.find((l) => l.id === liftId);
    if (!lift) return out;
    const [bx, bz] = lift.points[0];
    const [nx, nz] = lift.points[1];
    const ul = dist2(nx - bx, nz - bz) || 1;
    const ux = (nx - bx) / ul,
      uz = (nz - bz) / ul;
    const back = (m: QueueMember) => (bx - m.x) * ux + (bz - m.z) * uz;
    for (const [k, q] of this.queues) {
      if (!k.startsWith(liftId + "|")) continue;
      while (out.length < n && q.length) {
        let at = -1;
        for (let i = 0; i < q.length; i++) if (!q[i].fight && (at < 0 || back(q[i]) < back(q[at]))) at = i;
        if (at < 0) break;
        const [m] = q.splice(at, 1);
        out.push({ x: m.x, z: m.z, look: m.look, seed: m.seed, board: m.board });
      }
      if (!out.length) continue;
      const step = (2.2 * out.length) / 4;
      for (const m of q) {
        const d = Math.min(step, Math.max(0, back(m) - 10.5));
        if (d < 0.1) continue;
        m.tx = (m.tx ?? m.x) + ux * d;
        m.tz = (m.tz ?? m.z) + uz * d;
      }
      break;
    }
    return out;
  }

  private tickQueues(c: Ctx): void {
    const dt = Math.min(0.1, Math.max(0, c.dt));
    for (const [k, q] of this.queues) {
      for (const m of q) {
        if (m.tx === undefined || m.tz === undefined || m.fight) continue;
        const dx = m.tx - m.x,
          dz = m.tz - m.z;
        const d = dist2(dx, dz);
        if (d < 0.05) {
          m.tx = m.tz = undefined;
          continue;
        }
        const s = Math.min(d, 1.1 * dt);
        m.x += (dx / d) * s;
        m.z += (dz / d) * s;
        m.y = this.world.heightAt(m.x, m.z);
        m.yaw += angDiff(m.yaw, Math.atan2(-dx, -dz)) * Math.min(1, dt * 6);
      }
      const fill = this.fills.get(q);
      if (!fill || q.length >= fill.cap || c.time < fill.next) continue;
      const lift = this.world.features.lifts.find((l) => k.startsWith(l.id + "|"));
      if (!lift) continue;
      fill.next = c.time + 3.5;
      const [bx, bz] = lift.points[0];
      const [nx, nz] = lift.points[1];
      const ul = dist2(nx - bx, nz - bz) || 1;
      const ux = (nx - bx) / ul,
        uz = (nz - bz) / ul;
      let tail = 0;
      for (const m of q) tail = Math.max(tail, (bx - m.x) * ux + (bz - m.z) * uz);
      const back = Math.max(11, tail + 1.4) + 1;
      const lanes = queueLanes(lift.type);
      const col = laneCentre(q.length % lanes, lanes) + this.rng.range(-0.2, 0.2);
      const x = bx - ux * back - uz * col,
        z = bz - uz * back + ux * col;
      const y = this.world.heightAt(x, z);
      if (!unseen(c, x, y, z, 250) || !spotFree(this.world, x, z, 0.3)) continue;
      const look = makeLook(this.rng, this.rng.chance(0.12) ? "kid" : "ski");
      if (look.scale < 0.8) look.hatType = 1;
      const boarder = this.rng.chance(0.2);
      q.push({
        x,
        y,
        z,
        r: 0.45,
        h: 1.95 * look.scale,
        role: boarder ? "boarder" : "skier",
        look,
        yaw: Math.atan2(-ux, -uz),
        seed: this.rng.next() * 100,
        board: boarder,
        act: 0,
        kind: look.scale < 0.8 ? "kid" : "person",
        fight: null,
        friends: null,
      });
    }
  }

  /** src/npcshare: another player's skier becomes mine and skis on from where it is; null when no run is near or every skier is in use */
  adopt(k: SkierCopy, leader: Body | null = null): Body | null {
    const sk = this.skiers.find((q) => !q.active);
    if (!sk) return null;
    const hx = -Math.sin(k.yaw),
      hz = -Math.cos(k.yaw);
    const lead = this.skiers.find((q) => q === leader && q.active) ?? null;
    const reach = k.offLift ? ADOPT_LIFT_R : ADOPT_R;
    let run = -1,
      at = 0,
      best = Infinity;
    for (let i = 0; i < this.runs.length; i++) {
      const R = this.runs[i];
      if ((lead && lead.run !== i) || dist2(R.cx - k.x, R.cz - k.z) > R.rad + reach) continue;
      for (let j = 0; j < R.n - 1; j++) {
        const d = dist2(R.pts[j * 2] - k.x, R.pts[j * 2 + 1] - k.z);
        if (d > reach) continue;
        this.at(R, j * STEP, pt);
        const along = pt[2] * hx + pt[3] * hz;
        const cost = d + (1 - along) * ADOPT_TURN;
        if (along < 0 || cost >= best) continue;
        best = cost;
        run = i;
        at = j * STEP + clamp((k.x - pt[0]) * pt[2] + (k.z - pt[1]) * pt[3], 0, STEP);
      }
    }
    if (run < 0) return null;
    this.setup(sk, this.runs[run].diff);
    sk.look = k.look;
    sk.offLift = k.offLift;
    sk.h = 1.9 * k.look.scale;
    sk.board = k.board;
    sk.plough = k.plough;
    const kid = k.look.scale < 0.8;
    sk.role = k.patrol ? "patrol" : isInstructorLook(k.look) ? "instructor" : kid ? "kid" : k.board ? "boarder" : "skier";
    sk.kind = k.patrol ? "patrol" : kid ? "kid" : "person";
    sk.patrol = k.patrol;
    sk.akja = k.akja;
    sk.victim = k.akja ? victimLook(k.look) : null;
    const rng = this.rng;
    if (sk.role === "instructor") this.setPace(sk, rng.range(3, 4), 1.5, 14);
    else if (k.akja) this.setPace(sk, rng.range(4.5, 6.5), 1.2, 30);
    else if (k.plough) this.setPace(sk, rng.range(2.5, 4.2), rng.range(1, 2.5), rng.range(10, 16));
    sk.swing = sk.amp;
    if (k.v >= 1.5 && sk.role !== "instructor") sk.vTarget = k.v;
    sk.v = k.down ? 0 : k.v;
    if (k.v < 0.5 && !k.down) sk.restT = this.rng.range(2, 6);
    sk.run = run;
    sk.s = at;
    this.at(this.runs[run], at, pt);
    const nx = -pt[3],
      nz = pt[2];
    const side = (k.x - pt[0]) * nx + (k.z - pt[1]) * nz;
    const swing = Math.asin(clamp((side - sk.base * 0.4) / sk.amp, -0.95, 0.95));
    sk.phase = hx * nx + hz * nz < 0 ? Math.PI - swing : swing;
    const lat = sk.base * 0.4 + sk.amp * Math.sin(sk.phase);
    sk.x = k.x;
    sk.z = k.z;
    sk.y = this.world.heightAt(k.x, k.z);
    sk.jx = k.x - (pt[0] + nx * lat);
    sk.jz = k.z - (pt[1] + nz * lat);
    sk.yaw = k.yaw;
    sk.yawRate = 0;
    sk.fa = null;
    if (k.down) {
      sk.fallT = FALL_UP + 1;
      sk.fallStyle = k.board ? 2 : this.rng.int(3);
      sk.fa = new FallAnim(sk.yaw, hash01(sk.seed * 7.7), null);
      this.fallInput(sk);
      for (let i = 0; i < 20; i++) sk.fa.update(0.1, FIN);
    }
    if (lead) {
      sk.leader = lead;
      sk.lag = Math.max(1.5, lead.s - sk.s);
    }
    sk.active = true;
    return sk;
  }

  private setPace(sk: Skier, vTarget: number, amp: number, wave: number): void {
    sk.vTarget = vTarget;
    sk.amp = amp;
    sk.wave = wave;
  }

  release(b: Body): void {
    for (const sk of this.skiers) {
      if (sk === b) sk.active = false;
      if (sk.leader === b) sk.leader = null;
    }
  }

  byLook(look: Look, same: (a: Look, b: Look) => boolean): SharedSkier | null {
    for (const sk of this.skiers) if (sk.active && same(sk.look, look)) return sk;
    return null;
  }

  liftSkier(is: (look: Look, x: number, z: number) => boolean): SharedSkier | null {
    for (const sk of this.skiers) if (sk.active && sk.offLift && is(sk.look, sk.x, sk.z)) return sk;
    return null;
  }

  classUnseen(b: Body, sight: Pick<Ctx, "cam" | "frustum">): boolean {
    const own = this.skiers.find((q) => q === b);
    const lead = own?.leader ?? b;
    return !this.skiers.some((q) => q.active && (q === lead || q.leader === lead) && !unseen(sight, q.x, q.y, q.z));
  }

  /** walks or stands with the skis or board carried */
  carries(b: Body): boolean {
    const sk = b as Skier;
    return sk.out >= 3 && !sk.akja;
  }

  /** has left the piste at its end */
  ended(b: Body): boolean {
    return (b as Skier).out > 0;
  }

  endsNear(x: number, z: number, r: number): boolean {
    return this.lines.some(({ pts, n, next }) => !next.length && dist2(pts[(n - 1) * 2] - x, pts[(n - 1) * 2 + 1] - z) < r);
  }

  /** stands at the end of a piste, on the skis or with them carried */
  waits(b: Body): boolean {
    const sk = b as Skier;
    return (sk.out === 2 || sk.out === 4) && sk.fallT <= 0;
  }

  shareable(fn: (sk: SharedSkier) => void): void {
    for (const sk of this.skiers) if (sk.active && !sk.fight) fn(sk);
  }

  moving(out: Body[]): void {
    for (const sk of this.skiers) if (sk.active && !sk.fight && !sk.akja && sk.v >= 1.5 && sk.fallT <= 0 && !sk.patrol) out.push(sk);
  }

  private fallInput(sk: Skier): void {
    FIN.vx = -Math.sin(sk.yaw) * sk.v;
    FIN.vz = -Math.cos(sk.yaw) * sk.v;
    FIN.lieYaw = sk.yaw;
    FIN.back = sk.fallStyle !== 0;
    FIN.roll = !sk.board;
    FIN.getUp = sk.fallT < FALL_UP ? 1 - sk.fallT / FALL_UP : -1;
    groundNormal((x, z) => this.world.heightAt(x, z), sk.x, sk.z, FIN as { nx: number; ny: number; nz: number });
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
      const across = lod < 2 ? riseAcross(this.world.heightAt, sk.x, sk.z, yaw) : 0;
      if (sk.akja && sk.victim) {
        const bx = sk.x + Math.sin(sk.yaw) * AKJA_BACK,
          bz = sk.z + Math.cos(sk.yaw) * AKJA_BACK;
        victimPose(pose, c.time);
        c.batch.add(bx, sk.y, bz, sk.yaw + Math.PI, pose, sk.victim, lod);
      }
      if (B && B.pose(sk, pose, c.time)) {
        pose.skis = sk.board ? 0 : 1;
        pose.badge = sk.patrol;
        c.batch.add(sk.x, sk.y, sk.z, yaw, pose, sk.look, lod);
        continue;
      }
      if (sk.fallT > 0) {
        if (!sk.fa) sk.fa = new FallAnim(sk.yaw, hash01(sk.seed * 7.7), null);
        this.fallInput(sk);
        sk.fa.update(c.dt, FIN);
        sk.fa.apply(pose, yaw, sk.look.scale ?? 1, c.time);
        if (sk.board) pose.board = true;
        else pose.skis = 3;
      } else if (this.carries(sk)) {
        sk.fa = null;
        if (sk.out === 3 && sk.v > 0.1) walkPose(pose, sk.wph, sk.v / (sk.look.scale || 1));
        else idlePose(pose, c.time, 3, sk.seed);
        if (sk.board) boardUnderArm(pose);
        else skisOnShoulder(pose);
      } else if (sk.board) {
        sk.fa = null;
        boardPose(pose, -sk.leanS, sk.slope, c.time, sk.seed, 0, sk.v, across);
        yaw += BOARD_STANCE_YAW;
      } else {
        sk.fa = null;
        skiPose(pose, sk.leanS, sk.v > 12 ? 0.6 : 0, sk.plough ? 1 : 0, sk.slope, c.time, sk.seed, sk.v, across);
        if (sk.v < 0.5) pose.headYaw = Math.sin(c.time * 0.3 + sk.seed) * 0.6;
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
        if (m.act > 0 && lod > 0 && (m.x - c.cam.x) ** 2 + (m.z - c.cam.z) ** 2 < 120 * 120) lod = 0;
        if (lod < 0) continue;
        if (B && B.pose(m, pose, c.time)) {
          c.batch.add(m.x, m.y, m.z, m.yaw, pose, m.look, lod);
          continue;
        }
        if (m.tx !== undefined) {
          walkPose(pose, c.time * 4 + m.seed, 1.1 / (m.look.scale || 1));
          if (m.board) boardUnderArm(pose);
          else skisOnShoulder(pose);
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
          pose.shR = 1.5 + Math.sin(c.time * 0.7 + m.seed) * 0.2;
          pose.elbowR = 1.6;
          pose.armOutR = 0.5;
          pose.fistR = 0;
          pose.headYaw = 0.3;
          pose.torsoRoll = -0.1;
          c.batch.add(m.x, m.y, m.z, m.yaw, pose, m.look, lod);
          continue;
        }
        if (m.board) {
          idlePose(pose, c.time, 2, m.seed);
          boardUnderArm(pose);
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

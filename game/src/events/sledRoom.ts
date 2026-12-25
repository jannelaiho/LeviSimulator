import { clamp } from "../sim/state";
import { bannerHalf } from "./banner";
import { DERBY_HEAT, DERBY_HERDER, DERBY_LAPS, DERBY_LINEUP, type DerbyCourse, derbyHeat, rivalPlace, rivalWay } from "./derbyRun";

/** From a player to the sleigh drawn around them, in metres ahead. */
export const SLED_AHEAD_M = 0.5;

/** A sleigh with its reindeer, or a thing that stands there: a line along the ground with room around it. */
export interface Rig {
  id: number;
  /** the middle of the sleigh */
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
  /** a friend's own game keeps their sleigh out of mine, a rival or a thing does not move for anybody */
  yields: boolean;
  /** the radius of a thing that stands there, 0 for a sleigh */
  round: number;
}
export const newRig = (id = 0): Rig => ({ id, x: 0, z: 0, yaw: 0, vx: 0, vz: 0, yields: false, round: 0 });

interface Driven {
  x: number;
  z: number;
  yaw: number;
  vx: number;
  vz: number;
}

/** The line from the back of the sleigh to the reindeer's nose, in metres ahead of the sleigh's middle. */
const REAR_M = -1.3,
  NOSE_M = 4.2;
const MIDDLE_M = (REAR_M + NOSE_M) / 2;
/** How hard it is to turn a sleigh that is pushed at one end. */
const TURN_M2 = 5;
/** Two who drive much the same way slide along each other: the one who is pushed turns alongside, this fast. */
const ALONG_RAD = 1;
const ALONG_RPS = 2.5;
const HALF_WIDE_M = 0.64,
  POST_R_M = 0.1,
  HERDER_R_M = 0.4,
  TENT_R_M = 1.4;
/** An overlap opens at most this fast, so that nobody is thrown by a sleigh that is suddenly there. */
const OPEN_MPS = 5;
/** Whoever is pushed off one may be pushed into the next. */
const ROUNDS = 3;
/** Others may push a sleigh this far over the edge of the course, and it is not slowed there for that. */
const SPARE_M = 3;
const FORGET_MPS = 0.75;
/** Whoever goes slower than this can be squeezed past, so that nobody waits behind sleighs that have stopped. */
const PASS_MPS = 2;
/** Things do not move, so a shallow touch with one is undone at once. */
const SHALLOW_M = 0.2;
const LEAN_M = 0.1;
/** Whoever wants to get on and is kept below this speed by others for this long is let through them. */
const SLOW_MPS = 3;
const HELD_S = 2;
const LET_GO_S = 2;
const GLANCING = 0.7;
const RIVALS = 3;

/** Counts how long others hold a player up, and remembers who then lets them through until they are apart. */
class HeldUp {
  private readonly open = new Set<number>();
  private readonly met = new Set<number>();
  private seconds = 0;
  private apart = 0;

  lets(id: number): boolean {
    return this.open.has(id);
  }
  clear(id: number): void {
    this.open.delete(id);
  }
  reset(): void {
    this.open.clear();
    this.met.clear();
    this.seconds = this.apart = 0;
  }
  touch(id: number): void {
    this.met.add(id);
    this.apart = 0;
  }
  step(slowed: boolean, dt: number): void {
    this.apart += dt;
    if (this.apart > LET_GO_S) {
      if (this.met.size) this.met.clear();
      this.seconds = 0;
    } else if (slowed) this.seconds += dt;
    if (this.seconds < HELD_S) return;
    for (const id of this.met) this.open.add(id);
    this.met.clear();
    this.seconds = 0;
  }
}

/** Keeps my sleigh out of the rivals', the friends', the posts of the finish banner, the herder and the tent. Only mine is moved. */
export class SledRoom {
  /** my id among the players */
  me = 0;
  readonly friends: Rig[] = [];
  friendCount = 0;
  /** How far others have pushed me over the edge of the course, in metres; forgotten bit by bit. */
  pushedOut = 0;
  private readonly things: Rig[];
  private readonly rivals: Rig[] = [];
  private field: ReturnType<typeof derbyHeat> = [];
  private fieldOf = NaN;
  private readonly held = new HeldUp();
  private readonly near: Rig[] = [];
  private outX = 0;
  private outZ = 0;
  /** where on my own line we touch */
  private spot = 0;
  /** which way the last one I touched pushed me, more than 0 to my right */
  private side = 0;
  private gap = 0;

  constructor(
    private readonly course: DerbyCourse,
    private readonly offCourse: (x: number, z: number) => number,
    private readonly limit: number,
  ) {
    const half = bannerHalf("derby");
    const [ux, uz] = course.dir;
    const [sx, sz] = course.start;
    const [tx, tz] = course.tent;
    const thing = (i: number, x: number, z: number, round: number): Rig => ({ ...newRig(-10 - i), x, z, round });
    this.things = [
      thing(0, sx + uz * half, sz - ux * half, POST_R_M),
      thing(1, sx - uz * half, sz + ux * half, POST_R_M),
      thing(2, tx + (sx - tx) * DERBY_HERDER, tz + (sz - tz) * DERBY_HERDER, HERDER_R_M),
      thing(3, tx, tz, TENT_R_M),
    ];
    for (let i = 0; i < RIVALS; i++) this.rivals.push(newRig(-1 - i));
  }

  reset(): void {
    this.pushedOut = 0;
    this.held.reset();
  }

  /** `clock`: the race clock; `pressing`: whether the driver wants to get on. */
  keep(r: Driven, clock: number, raceOn: boolean, pressing: boolean, dt: number): void {
    this.pushedOut = Math.max(0, this.pushedOut - FORGET_MPS * dt);
    this.gather(clock, raceOn);
    for (const o of this.near) if (this.held.lets(o.id) && !this.inside(r, o)) this.held.clear(o.id);
    this.side = 0;
    for (let round = 0; round < ROUNDS; round++)
      for (const o of this.near) {
        if (this.held.lets(o.id) || !this.inside(r, o)) continue;
        this.pushOff(r, o, dt / ROUNDS);
        if (!o.round) this.held.touch(o.id);
      }
    this.held.step(pressing && Math.hypot(r.vx, r.vz) < SLOW_MPS, dt);
  }

  private gather(clock: number, raceOn: boolean): void {
    const { near } = this;
    near.length = 0;
    for (const p of this.things) near.push(p);
    for (let i = 0; i < this.friendCount; i++) near.push(this.friends[i]);
    if (!raceOn) return;
    const { loop } = this.course;
    const heat = Math.floor(clock / DERBY_HEAT);
    if (heat !== this.fieldOf) {
      this.fieldOf = heat;
      this.field = derbyHeat(heat, loop.total);
    }
    const t = clock - heat * DERBY_HEAT - DERBY_LINEUP;
    const total = loop.total * DERBY_LAPS;
    for (let i = 0; i < RIVALS; i++) {
      const rig = this.rivals[i];
      const way = rivalWay(this.field[i], t, total);
      const speed = (rivalWay(this.field[i], t + 0.1, total) - way) / 0.1;
      rivalPlace(this.course, way, i, rig);
      rig.vx = -Math.sin(rig.yaw) * speed;
      rig.vz = -Math.cos(rig.yaw) * speed;
      near.push(rig);
    }
  }

  /** Two who are in the very same place part: each game sends its own player to another side. */
  private sideOf(o: Rig, sameWay: boolean): 1 | -1 {
    return sameWay && o.yields && o.id < this.me ? -1 : 1;
  }

  /** Whether my sleigh is in theirs. Leaves the shortest way out in `outX`, `outZ` and `gap`. */
  private inside(r: Driven, o: Rig): boolean {
    const reach = HALF_WIDE_M + (o.round || HALF_WIDE_M);
    const fx = -Math.sin(r.yaw),
      fz = -Math.cos(r.yaw);
    const dx = o.x - r.x - fx * SLED_AHEAD_M,
      dz = o.z - r.z - fz * SLED_AHEAD_M;
    if (Math.hypot(dx, dz) > (NOSE_M + reach) * 2) return false;
    const gx = o.round ? 0 : -Math.sin(o.yaw),
      gz = o.round ? 0 : -Math.cos(o.yaw);
    let mine = 0,
      theirs = 0;
    let best = Infinity;
    const cross = fx * gz - fz * gx;
    if (Math.abs(cross) > 1e-3) {
      mine = (dx * gz - dz * gx) / cross;
      theirs = (dx * fz - dz * fx) / cross;
      if (mine >= REAR_M && mine <= NOSE_M && theirs >= REAR_M && theirs <= NOSE_M) best = 0;
      this.spot = mine;
    }
    let nx = 0,
      nz = 0;
    if (best > 0)
      for (let k = 0; k < 4; k++) {
        const end = k & 1 ? NOSE_M : REAR_M;
        const m = k < 2 ? end : clamp((dx + gx * end) * fx + (dz + gz * end) * fz, REAR_M, NOSE_M);
        const q = k < 2 ? clamp((fx * end - dx) * gx + (fz * end - dz) * gz, REAR_M, NOSE_M) : end;
        const x = fx * m - dx - gx * q,
          z = fz * m - dz - gz * q;
        const d = Math.hypot(x, z);
        if (d >= best) continue;
        best = d;
        this.spot = m;
        nx = x;
        nz = z;
      }
    this.gap = reach - best;
    if (this.gap <= 0) return false;
    if (best > 1e-3) {
      nx /= best;
      nz /= best;
    } else {
      // one across the other: out sideways, on the side where most of me is
      const across = (fx * MIDDLE_M - dx - gx * MIDDLE_M) * -fz + (fz * MIDDLE_M - dz - gz * MIDDLE_M) * fx;
      const side = Math.abs(across) < LEAN_M ? this.sideOf(o, fx * gx + fz * gz > 0) : Math.sign(across);
      nx = -fz * side;
      nz = fx * side;
    }
    this.outX = nx;
    this.outZ = nz;
    return true;
  }

  private pushOff(r: Driven, o: Rig, dt: number): void {
    const { outX: nx, outZ: nz } = this;
    const step = o.round && this.gap < SHALLOW_M ? this.gap : Math.min(this.gap, OPEN_MPS * dt);
    if (!this.shift(r, nx * step, nz * step)) return;
    const right = nx * Math.cos(r.yaw) - nz * Math.sin(r.yaw);
    const squeezed = right * this.side < 0;
    this.side = right;
    const turned = Math.atan2(Math.sin(o.yaw - r.yaw), Math.cos(o.yaw - r.yaw));
    if (o.round || Math.abs(turned) > ALONG_RAD) r.yaw -= (right * step * Math.max(0, this.spot - MIDDLE_M)) / TURN_M2;
    else if (squeezed || turned * right < 0) r.yaw += clamp(turned, -ALONG_RPS * dt, ALONG_RPS * dt);
    if (squeezed && !o.round) this.fallBehind(r, o);
    const into = (r.vx - o.vx) * nx + (r.vz - o.vz) * nz;
    if (into >= 0) return;
    const was = Math.hypot(r.vx, r.vz);
    const vx = r.vx - nx * into,
      vz = r.vz - nz * into;
    const now = Math.hypot(vx, vz);
    if (now < 1e-3) return;
    // a glancing touch turns a sleigh aside and costs no speed, and nobody is pushed on faster than they went
    const k = now > was * GLANCING ? was / now : 1;
    r.vx = vx * k;
    r.vz = vz * k;
    const ahead = -Math.sin(r.yaw) * r.vx - Math.cos(r.yaw) * r.vz;
    if (ahead >= 0) return;
    // a reindeer never walks backwards
    r.vx += Math.sin(r.yaw) * ahead;
    r.vz += Math.cos(r.yaw) * ahead;
  }

  /** With no room between two others, whoever is behind stays behind. */
  private fallBehind(r: Driven, o: Rig): void {
    const fx = -Math.sin(r.yaw),
      fz = -Math.cos(r.yaw);
    if ((o.x - r.x) * fx + (o.z - r.z) * fz < 0) return;
    const mine = r.vx * fx + r.vz * fz,
      theirs = o.vx * fx + o.vz * fz;
    if (theirs >= mine || theirs < PASS_MPS) return;
    r.vx *= theirs / mine;
    r.vz *= theirs / mine;
  }

  /** Nobody is pushed far off the course: whoever would be passes through instead. */
  private shift(r: Driven, dx: number, dz: number): boolean {
    const was = this.offCourse(r.x, r.z);
    const off = this.offCourse(r.x + dx, r.z + dz);
    if (off > was) {
      if (off > this.limit + SPARE_M) return false;
      this.pushedOut = Math.min(SPARE_M, this.pushedOut + Math.max(0, off - Math.max(was, this.limit)));
    }
    r.x += dx;
    r.z += dz;
    return true;
  }
}

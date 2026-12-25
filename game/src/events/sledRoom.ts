import { LetThrough, LET_THROUGH_S } from "../friendBodies/rules";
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
/** A sleigh starts to give way this many seconds before it would touch. */
const LEAD_S = 1;
const LEAST_S = 0.25;
/** Whoever is still ahead is given this much more room, so that nobody aims for a gap that is only just wide enough. */
const SPARE_ROOM_M = 0.2;
/** The reindeer steps aside at most this fast. */
const ASIDE_MPS = 3.5;
const EASE = 9;
/** An overlap opens at most this fast, so that nobody is thrown by a sleigh that is suddenly there. */
const OPEN_MPS = 9;
/** Whoever is pushed off one may be pushed into the next. */
const ROUNDS = 3;
/** Metres by which the other way round has to be shorter before a sleigh changes its mind. */
const CHANGE_M = 0.6;
/** Others may push a sleigh this far over the edge of the course, and it is not slowed there for that. */
const SPARE_M = 3;
const FORGET_MPS = 0.75;
/** Whoever goes slower than this can be squeezed past, so that nobody waits behind sleighs that have stopped. */
const PASS_MPS = 2;
const GLANCING = 0.7;
const STILL_MPS = 0.3;
const RIVALS = 3;

/** Keeps my sleigh out of the rivals', the friends' the posts of the finish banner, the herder and the tent. Only mine is moved. */
export class SledRoom {
  readonly friends: Rig[] = [];
  friendCount = 0;
  /** How far others have pushed me away from the course, in metres; forgotten bit by bit. */
  pushedOut = 0;
  private readonly things: Rig[];
  private readonly rivals: Rig[] = [];
  private field: ReturnType<typeof derbyHeat> = [];
  private fieldOf = NaN;
  private readonly through = new LetThrough();
  private readonly touching: number[] = [];
  private readonly near: Rig[] = [];
  private drift = 0;
  private outX = 0;
  private outZ = 0;
  /** where on my own line we touch */
  private spot = 0;
  private pressing = false;
  /** which way the last one I touched pushed me, more than 0 to my right */
  private side = 0;
  private gap = 0;
  private low = 0;
  private high = 0;
  private left = 0;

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
    this.drift = this.pushedOut = 0;
    this.through.reset();
  }

  /** `clock`: the race clock; `pressing`: whether the driver wants to get on. */
  keep(r: Driven, clock: number, raceOn: boolean, pressing: boolean, dt: number): void {
    this.pressing = pressing;
    this.pushedOut = Math.max(0, this.pushedOut - FORGET_MPS * dt);
    this.gather(clock, raceOn);
    this.giveWay(r, dt);
    let n = 0;
    for (const o of this.near) if (this.through.lets(o.id) && !this.inside(r, o)) this.through.clear(o.id);
    this.side = 0;
    for (let round = 0; round < ROUNDS; round++)
      for (const o of this.near) {
        if (this.through.lets(o.id) || !this.inside(r, o)) continue;
        this.pushOff(r, o, dt / ROUNDS);
        if (round === 0) this.touching[n++] = o.id;
      }
    this.through.step(this.touching, pressing ? n : 0, r, dt, LET_THROUGH_S);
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

  /** Steps aside in good time for whoever is ahead, or comes from behind and cannot. */
  private giveWay(r: Driven, dt: number): void {
    let want = 0;
    if (this.blocks(r, 0)) {
      const { left } = this;
      const more = this.wayRound(r, 1);
      const less = this.wayRound(r, -1);
      const bias = this.drift === 0 ? 0 : Math.sign(this.drift) * CHANGE_M;
      const pick = more - bias <= -less + bias ? more : less;
      const other = pick === more ? less : more;
      want = this.offAt(r, pick) > this.limit && this.offAt(r, other) < this.offAt(r, pick) ? other : pick;
      want = clamp(want / left, -ASIDE_MPS, ASIDE_MPS);
    }
    this.drift += (want - this.drift) * (1 - Math.exp(-EASE * dt));
    if (Math.abs(this.drift) < 0.01) this.drift = 0;
    else this.shift(r, Math.cos(r.yaw) * this.drift * dt, -Math.sin(r.yaw) * this.drift * dt);
  }

  private offAt(r: Driven, aside: number): number {
    return this.offCourse(r.x + Math.cos(r.yaw) * aside, r.z - Math.sin(r.yaw) * aside);
  }

  /** How far to one side the way ahead is free of everybody. */
  private wayRound(r: Driven, side: 1 | -1): number {
    let aside = 0;
    for (let k = 0; k < this.near.length && this.blocks(r, aside); k++) aside = side > 0 ? this.high : this.low;
    return aside;
  }

  /** Whether anybody is in the way `aside` metres to my right; notes how far they reach, and the seconds that are left. */
  private blocks(r: Driven, aside: number): boolean {
    const fx = -Math.sin(r.yaw),
      fz = -Math.cos(r.yaw);
    let found = false;
    this.left = LEAD_S;
    for (const o of this.near) {
      if (this.through.lets(o.id)) continue;
      const wide = HALF_WIDE_M + (o.round || HALF_WIDE_M);
      const closing = (r.vx - o.vx) * fx + (r.vz - o.vz) * fz;
      if (!this.pressing && Math.abs(closing) < STILL_MPS) continue;
      const front = NOSE_M + wide + Math.max(0, closing) * LEAD_S;
      const back = REAR_M - wide + (o.yields ? 0 : Math.min(0, closing) * LEAD_S);
      const dx = o.x - r.x - fx * SLED_AHEAD_M,
        dz = o.z - r.z - fz * SLED_AHEAD_M;
      const u = dx * fx + dz * fz,
        v = -dx * fz + dz * fx;
      const gx = o.round ? 0 : -Math.sin(o.yaw),
        gz = o.round ? 0 : -Math.cos(o.yaw);
      const du = gx * fx + gz * fz,
        dv = -gx * fz + gz * fx;
      let from = REAR_M,
        to = NOSE_M;
      if (Math.abs(du) > 1e-3) {
        const a = (back - u) / du,
          b = (front - u) / du;
        from = Math.max(from, Math.min(a, b));
        to = Math.min(to, Math.max(a, b));
        if (from > to) continue;
      } else if (u < back || u > front) continue;
      const ahead = Math.min(u + du * from, u + du * to) - NOSE_M - wide;
      const berth = wide + (ahead > 0 ? SPARE_ROOM_M : 0);
      const low = Math.min(v + dv * from, v + dv * to) - berth,
        high = Math.max(v + dv * from, v + dv * to) + berth;
      if (aside <= low + 1e-3 || aside >= high - 1e-3) continue;
      const behind = REAR_M - wide - Math.max(u + du * from, u + du * to);
      const room = Math.max(0, closing > 0 ? ahead : behind);
      this.left = clamp(room / Math.max(0.1, Math.abs(closing)), LEAST_S, this.left);
      this.low = found ? Math.min(this.low, low) : low;
      this.high = found ? Math.max(this.high, high) : high;
      found = true;
    }
    return found;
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
      const side = (fx * MIDDLE_M - dx - gx * MIDDLE_M) * -fz + (fz * MIDDLE_M - dz - gz * MIDDLE_M) * fx < 0 ? -1 : 1;
      nx = -fz * side;
      nz = fx * side;
    }
    this.outX = nx;
    this.outZ = nz;
    return true;
  }

  private pushOff(r: Driven, o: Rig, dt: number): void {
    const { outX: nx, outZ: nz } = this;
    const step = o.round ? this.gap : Math.min(this.gap, OPEN_MPS * dt);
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
    if ((o.x - r.x) * fx + (o.z - r.z) * fz < SLED_AHEAD_M) return;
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
      this.pushedOut = Math.min(SPARE_M, this.pushedOut + off - was);
    }
    r.x += dx;
    r.z += dz;
    return true;
  }
}

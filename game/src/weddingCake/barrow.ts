import { type CakeOp, validCake } from "./proto";

/** how far apart the two carriers stand when the poles are neither pulled nor pushed */
export const SPAN_M = 2.6;
export const SLACK_M = 0.6;
/** pulled this much too far apart, the poles leave somebody's hands */
export const BREAK_M = 2.8;
export const STRAIN_RATE = 9;
export const TROT_MPS = 4.8;
export const PAIR_SAFE_MPS = 4.2;
export const PAIR_WOBBLE = 0.5;
/** two who reach for their ends from the far side of each may stand this far apart until they have settled */
export const LOOSE_M = SPAN_M + BREAK_M + 1.5;
export const DROP_HIT = 15;
export const FALL_HIT = 30;
export const ARRIVE_M = 4.5;
export const END_REACH = 2;
export const TOGETHER = 1.25;
export const ALONE_AFTER_S = 10;
export const FRIEND_M = 15;
export const ABANDON_M = 120;
export const WALK_OFF_M = 40;

const HELD_REPEAT_S = 1;
const REST_REPEAT_S = 3;
const RETRY_S = 1;
const ASK_S = 4;
const SILENT_S = 8;
const JOIN_REACH = 8;
const SAME_CAKE_M = 4;
/** what is seen of a friend is about this old */
const VIEW_LAG_S = 0.2;
const SETTLE_S = 2;
const SAME_SECS = 1.5;
/** longer than a cake lying there goes unmentioned, plus a slow connection both ways */
const CLASH_S = 6;
/** a cake lying there is mentioned every REST_REPEAT_S, so an owner silent for this long was away */
const AWAY_S = 4;
/** two who gave in to each other hear of it within a slow connection both ways */
const CROSSED_S = 4;
const UNSEEN_S = 1;
const PAY_LATE_S = 5;
const PAY_RANGE_M = 25;
const LET_GO = 0;
const DROPPED = 1;
const FELL = 2;
/** said by an owner: I give mine up for yours, both are the same cake */
const FOR_YOURS = 1;

export interface Mover {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

export interface Friends {
  /** 0 when alone or offline */
  self(): number;
  room(): string;
  /** where that player walks now; false when they are gone, indoors, driving or on the ground */
  motion(id: number, out: Mover): boolean;
  send(op: CakeOp, data: number[]): boolean;
}

export interface Barrow {
  owner: number;
  x: number;
  z: number;
  yaw: number;
  cond: number;
  secs: number;
  ends: [number, number];
  /** metres pulled (+) or pushed (-) beyond the slack */
  strain: number;
  heard: number;
}

/** `left`: this player walked away from a friend's cake */
export type Loss = "ruined" | "gone" | "left";

export interface BarrowDeps {
  friends: Friends;
  dropped(b: Barrow): void;
  lost(why: Loss, b: Barrow): void;
  inherited(b: Barrow): void;
  returned(b: Barrow): void;
  delivered(b: Barrow, mate: number, ruined: number): void;
}

const clamp = (v: number, lo: number, hi: number): number => Math.min(hi, Math.max(lo, v));

export const overStretch = (dist: number): number => {
  const d = dist - SPAN_M;
  return Math.sign(d) * Math.max(0, Math.abs(d) - SLACK_M);
};

export const pairWobble = (strain: number, mps: number): number => Math.abs(strain) * STRAIN_RATE + Math.max(0, mps - PAIR_SAFE_MPS) * PAIR_WOBBLE;

/** How much of a carrier's pace the poles allow, given how far apart the two are and whether this one walks towards (+1) or away (-1). */
export function polePace(dist: number, towards: number): number {
  const d = dist - SPAN_M;
  if (d > 0) return 1 - 0.9 * clamp((d - 0.2) / 1.4, 0, 1) * clamp(-towards, 0, 1);
  return 1 - clamp((-d - 0.1) / 1.2, 0, 1) * clamp(towards, 0, 1);
}

/** The long cakes in the room. Each has one owner, who alone decides how it is. */
export class BarrowJob {
  mine: Barrow | null = null;
  readonly theirs = new Map<number, Barrow>();
  /** the owner of a friend's cake this player helps with, 0 for none */
  helping = 0;
  /** seconds this player has stood at one end with nobody at the other */
  waited = 0;
  ruined = 0;
  private holds = false;
  private asked = 0;
  private askT = 0;
  private retryIn = 0;
  private sayIn = 0;
  private day = -1;
  private room = "";
  private self = 0;
  private readonly goal = { x: 0, z: 0 };
  private readonly me: Mover = { x: 0, z: 0, vx: 0, vz: 0 };
  private readonly a: Mover = { x: 0, z: 0, vx: 0, vz: 0 };
  private readonly b: Mover = { x: 0, z: 0, vx: 0, vz: 0 };
  private offline = 0;
  private lastSelf = 0;
  private settling = 0;
  private readonly outbox: { op: CakeOp; data: number[] }[] = [];
  private lastHeld = { owner: 0, ago: Infinity };
  private readonly clash = { owner: 0, ago: 0 };
  /** the cake this player gave up for the other's, in case that one was given up at the same moment */
  private readonly given = { cake: null as Barrow | null, to: 0, ago: 0 };
  private heir = false;
  private unseen = 0;

  constructor(private readonly o: BarrowDeps) {}

  /** a negative day: no wedding */
  sync(day: number, x: number, z: number): void {
    this.goal.x = x;
    this.goal.z = z;
    if (day === this.day) return;
    this.clear();
    this.day = day;
  }

  clear(): void {
    if (this.mine) this.post("leave", [this.day, this.self, LET_GO]);
    else if (this.holds) this.post("leave", [this.day, this.helping, LET_GO]);
    this.ruined = 0;
    this.mine = null;
    this.theirs.clear();
    this.forget();
  }

  private forget(): void {
    this.helping = 0;
    this.holds = false;
    this.asked = 0;
    this.waited = 0;
    this.lastHeld.ago = Infinity;
    this.clash.owner = 0;
    this.given.cake = null;
    this.heir = false;
    this.unseen = 0;
  }

  get held(): Barrow | null {
    const b = this.mine ?? this.theirs.get(this.helping);
    if (!b || !this.self) return null;
    if (b === this.mine) return this.endOf(b, this.self) < 0 ? null : b;
    return this.holds ? b : null;
  }

  get current(): Barrow | null {
    return this.mine ?? this.theirs.get(this.helping) ?? null;
  }

  mateOf(b: Barrow): number {
    return b.ends[0] === this.self ? b.ends[1] : b.ends[0];
  }

  private endOf(b: Barrow, id: number): number {
    return b.ends[0] === id ? 0 : b.ends[1] === id ? 1 : -1;
  }

  private endGap(b: Barrow, end: number, x: number, z: number): number {
    const k = end === 0 ? -SPAN_M / 2 : SPAN_M / 2;
    return Math.hypot(b.x + Math.sin(b.yaw) * k - x, b.z + Math.cos(b.yaw) * k - z);
  }

  private nearestFree(b: Barrow, x: number, z: number): number {
    const f = b.ends[0] ? Infinity : this.endGap(b, 0, x, z);
    const k = b.ends[1] ? Infinity : this.endGap(b, 1, x, z);
    return f === Infinity && k === Infinity ? -1 : f <= k ? 0 : 1;
  }

  private canTake(b: Barrow, x: number, z: number): boolean {
    const e = this.nearestFree(b, x, z);
    return e >= 0 && this.endGap(b, e, x, z) < END_REACH;
  }

  offered(x: number, z: number): Barrow | null {
    if (this.held || this.asked || !this.self) return null;
    if (this.mine) return this.canTake(this.mine, x, z) ? this.mine : null;
    for (const b of this.theirs.values()) if (!this.helped(b) && this.canTake(b, x, z)) return b;
    return null;
  }

  /** the other end is for the owner, who alone can tell how the cake is */
  private helped(b: Barrow): boolean {
    return (b.ends[0] !== 0 && b.ends[0] !== b.owner) || (b.ends[1] !== 0 && b.ends[1] !== b.owner);
  }

  /** the player's own cake lies here with nobody at it, connection or not */
  loose(x: number, z: number): boolean {
    const b = this.mine;
    return !!b && !b.ends[0] && !b.ends[1] && this.canTake(b, x, z);
  }

  start(x: number, z: number, yaw: number): boolean {
    this.self = this.o.friends.self();
    if (!this.self || this.mine || this.day < 0) return false;
    this.forget();
    this.mine = { owner: this.self, x, z, yaw, cond: 100, secs: 0, ends: [0, 0], strain: 0, heard: 0 };
    this.sayIn = 0;
    return true;
  }

  take(b: Barrow): void {
    this.waited = 0;
    if (b === this.mine) {
      const e = this.nearestFree(b, this.me.x, this.me.z);
      if (e >= 0) b.ends[e] = this.self;
      this.sayIn = 0;
      return;
    }
    this.asked = b.owner;
    this.askT = 0;
    this.retryIn = 0;
  }

  letGo(how = LET_GO): void {
    const b = this.held;
    if (!b) return;
    this.waited = 0;
    if (b === this.mine) {
      b.ends[this.endOf(b, this.self)] = 0;
      b.strain = 0;
      this.sayIn = 0;
      return;
    }
    this.holds = false;
    this.lastHeld.ago = Infinity;
    this.post("leave", [this.day, b.owner, how]);
    if (how !== LET_GO && this.mateOf(b)) this.o.dropped(b);
  }

  cut(): Barrow | null {
    const b = this.mine;
    if (!b) return null;
    this.mine = null;
    this.forget();
    this.post("leave", [this.day, this.self, LET_GO]);
    return b;
  }

  private post(op: CakeOp, data: number[]): void {
    if (this.self && !this.o.friends.send(op, data)) this.outbox.push({ op, data });
  }

  /** `able`: on their feet outdoors, so they can hold a pole */
  update(dt: number, x: number, z: number, vx: number, vz: number, able: boolean, fell: boolean): void {
    const me = this.me;
    me.x = x;
    me.z = z;
    me.vx = vx;
    me.vz = vz;
    this.checkRoom();
    this.lastHeld.ago += dt;
    this.clash.ago += dt;
    this.given.ago += dt;
    if (this.mine) this.runMine(this.mine, dt, able, fell);
    if (!this.self) return this.alone(dt);
    this.offline = 0;
    if (this.outbox.length && this.o.friends.send(this.outbox[0].op, this.outbox[0].data)) this.outbox.shift();
    this.runTheirs(dt, able, fell);
    const b = this.held;
    this.waited = b && !this.mateOf(b) ? this.waited + dt : 0;
    this.ask(dt);
    this.tell(dt);
  }

  /** Offline a friend's cake cannot be followed, so after a while this player is free of it. */
  private alone(dt: number): void {
    this.offline += dt;
    const b = this.theirs.get(this.helping);
    if (this.offline <= SILENT_S) return;
    this.theirs.clear();
    if (b) this.gone(b, "gone");
  }

  private checkRoom(): void {
    const { friends } = this.o;
    const self = friends.self();
    const room = friends.room();
    if (self === this.self && room === this.room) return;
    if (!self) {
      // a lost connection: nobody at the other end can be seen, but the cake stays where it is
      this.self = 0;
      this.asked = 0;
      this.holds = false;
      const b = this.mine;
      if (!b) return;
      const carried = b.ends[0] && b.ends[1];
      b.ends[0] = b.ends[1] = 0;
      b.strain = 0;
      if (carried) this.o.dropped(b);
      return;
    }
    const moved = room !== this.room;
    this.self = self;
    this.room = room;
    if (moved || self !== this.lastSelf) this.outbox.length = 0;
    this.lastSelf = self;
    if (this.mine) {
      this.mine.owner = self;
      this.sayIn = 0;
    }
    if (!moved) return;
    const b = this.theirs.get(this.helping);
    this.theirs.clear();
    this.forget();
    if (b) this.o.lost("gone", b);
  }

  private seen(id: number, out: Mover): boolean {
    if (id === this.self) {
      Object.assign(out, this.me);
      return true;
    }
    if (!this.o.friends.motion(id, out)) return false;
    out.x += out.vx * VIEW_LAG_S;
    out.z += out.vz * VIEW_LAG_S;
    return true;
  }

  /** Puts a cake between its two carriers. False, with the cake left where it was, when one is not to be seen or they are too far apart. */
  private place(b: Barrow, limit = LOOSE_M): boolean {
    const { a, b: k } = this;
    if (!this.seen(b.ends[0], a) || !this.seen(b.ends[1], k)) return false;
    const dx = a.x - k.x;
    const dz = a.z - k.z;
    const dist = Math.hypot(dx, dz);
    if (dist > limit) return false;
    b.x = (a.x + k.x) / 2;
    b.z = (a.z + k.z) / 2;
    if (dist > 0.3) b.yaw = Math.atan2(-dx, -dz);
    b.strain = overStretch(dist);
    return true;
  }

  private runMine(b: Barrow, dt: number, able: boolean, fell: boolean): void {
    if (!this.self) return this.tether(b);
    if (b.secs > 0) b.secs += dt;
    const holding = this.endOf(b, this.self);
    if (holding >= 0 && !able) return this.drop(b, fell ? FALL_HIT : DROP_HIT);
    if (b.ends[0] && b.ends[1]) {
      if (b.secs === 0) b.secs = dt;
      this.settling -= dt;
      const settled = this.settling <= 0;
      if (!this.place(b, settled ? SPAN_M + BREAK_M : LOOSE_M)) return this.drop(b, DROP_HIT);
      const mps = Math.hypot(this.a.vx + this.b.vx, this.a.vz + this.b.vz) / 2;
      this.hurt(b, pairWobble(settled ? b.strain : 0, mps) * dt);
      if (this.mine === b && Math.hypot(b.x - this.goal.x, b.z - this.goal.z) < ARRIVE_M) this.arrive(b);
      return;
    }
    this.settling = SETTLE_S;
    if (holding >= 0) {
      if (this.endGap(b, holding, this.me.x, this.me.z) > END_REACH) this.letGo();
      return;
    }
    this.freeEnd(b, dt);
    this.tether(b);
  }

  private freeEnd(b: Barrow, dt: number): void {
    const id = b.ends[0] || b.ends[1];
    this.unseen = id && !this.o.friends.motion(id, this.a) ? this.unseen + dt : 0;
    if (this.unseen <= UNSEEN_S) return;
    b.ends[0] = b.ends[1] = 0;
    this.unseen = 0;
    this.sayIn = 0;
  }

  private tether(b: Barrow): void {
    if (Math.hypot(b.x - this.me.x, b.z - this.me.z) < ABANDON_M) return;
    this.cut();
    this.o.lost("gone", b);
  }

  private drop(b: Barrow, hit: number): void {
    b.ends[0] = b.ends[1] = 0;
    b.strain = 0;
    this.sayIn = 0;
    this.o.dropped(b);
    this.hurt(b, hit);
  }

  private hurt(b: Barrow, by: number): void {
    b.cond = Math.max(0, b.cond - by);
    // the wire has tenths, and there 0 means ruined
    if (b.cond >= 0.1) return;
    b.cond = 0;
    this.ruined++;
    this.post("prog", this.wire(b));
    this.mine = null;
    this.forget();
    this.o.lost("ruined", b);
  }

  private arrive(b: Barrow): void {
    const mate = this.mateOf(b);
    if (this.endOf(b, this.self) < 0) return;
    this.mine = null;
    this.forget();
    this.post("done", [this.day, mate, Math.round(b.cond * 10), Math.round(b.secs * 10), Math.min(99, this.ruined)]);
    this.o.delivered(b, mate, this.ruined);
  }

  private runTheirs(dt: number, able: boolean, fell: boolean): void {
    for (const b of this.theirs.values()) {
      b.heard += dt;
      if (b.ends[0] && b.ends[1]) this.place(b);
      else b.strain = 0;
      if (b.heard <= SILENT_S) continue;
      this.theirs.delete(b.owner);
      if (b.owner === this.helping) this.inherit(b);
    }
    const b = this.theirs.get(this.helping);
    if (!b) return;
    if (!this.holds) {
      if (Math.hypot(b.x - this.me.x, b.z - this.me.z) < WALK_OFF_M) return;
      this.forget();
      return this.o.lost("left", b);
    }
    this.lastHeld.owner = b.owner;
    this.lastHeld.ago = 0;
    const end = this.endOf(b, this.self);
    const strayed = !b.ends[1 - end] && this.endGap(b, end, this.me.x, this.me.z) > END_REACH;
    if (!able) this.letGo(fell ? FELL : DROPPED);
    else if (strayed) this.letGo();
  }

  private inherit(b: Barrow): void {
    const end = this.endOf(b, this.self);
    const held = this.holds && end >= 0;
    this.forget();
    if (!held) return this.o.lost("gone", b);
    b.owner = this.self;
    b.ends[1 - end] = 0;
    b.strain = 0;
    this.mine = b;
    this.heir = true;
    this.sayIn = 0;
    this.o.inherited(b);
  }

  private ask(dt: number): void {
    if (!this.asked) return;
    this.askT += dt;
    this.retryIn -= dt;
    if (this.askT > ASK_S || !this.theirs.has(this.asked)) {
      this.asked = 0;
      return;
    }
    if (this.retryIn <= 0 && this.o.friends.send("join", [this.day, this.asked])) this.retryIn = RETRY_S;
  }

  private tell(dt: number): void {
    const b = this.mine;
    if (!b) return;
    this.sayIn -= dt;
    if (this.sayIn > 0) return;
    if (this.o.friends.send("prog", this.wire(b))) this.sayIn = b.ends[0] || b.ends[1] ? HELD_REPEAT_S : REST_REPEAT_S;
  }

  private wire(b: Barrow): number[] {
    const yaw = Math.atan2(Math.sin(b.yaw), Math.cos(b.yaw));
    return [
      this.day,
      Math.round(b.cond * 10),
      Math.round(b.secs * 10),
      Math.round(b.x * 10),
      Math.round(b.z * 10),
      Math.round(yaw * 100),
      b.ends[0],
      b.ends[1],
    ];
  }

  hear(from: number, op: string, data: readonly unknown[]): void {
    this.checkRoom();
    if (!this.self || from === this.self || !validCake(op, data)) return;
    const d = data as number[];
    if (d[0] !== this.day) return;
    if (op === "prog") this.heardCake(from, d);
    else if (op === "join") this.heardJoin(from, d[1]);
    else if (op === "leave") this.heardLeave(from, d[1], d[2]);
    else this.heardDone(from, d);
  }

  private heardCake(from: number, d: number[]): void {
    const old = this.theirs.get(from);
    if (d[1] === 0) {
      if (old) this.gone(old, "ruined");
      return;
    }
    const b: Barrow = old ?? { owner: from, x: 0, z: 0, yaw: 0, cond: 100, secs: 0, ends: [0, 0], strain: 0, heard: 0 };
    if (this.clash.owner === from && (!old || b.heard > AWAY_S)) this.clash.owner = 0;
    b.heard = 0;
    b.cond = d[1] / 10;
    b.secs = d[2] / 10;
    const wasCarried = b.ends[0] !== 0 && b.ends[1] !== 0;
    b.ends[0] = d[6];
    b.ends[1] = d[7];
    // carried, it is drawn between its carriers as they are seen here
    if (!old || !b.ends[0] || !b.ends[1]) {
      b.x = d[3] / 10;
      b.z = d[4] / 10;
      b.yaw = d[5] / 100;
    }
    const same = this.mine && this.sameCake(this.mine, b);
    if (!same && this.clash.owner === from) this.clash.owner = 0;
    if (this.mine && same && this.yields(this.mine, b)) {
      const { heir, mine } = this;
      this.mine = null;
      this.forget();
      this.given.cake = mine;
      this.given.to = from;
      this.given.ago = 0;
      this.post("leave", [this.day, this.self, FOR_YOURS]);
      this.helping = from;
      if (heir) this.o.returned(b);
    }
    this.theirs.set(from, b);
    this.heardGrip(b, wasCarried);
  }

  private heardGrip(b: Barrow, wasCarried: boolean): void {
    const listed = this.endOf(b, this.self) >= 0;
    if (listed && this.asked === b.owner) {
      this.asked = 0;
      this.helping = b.owner;
      this.holds = true;
      return;
    }
    const held = this.holds && this.helping === b.owner;
    if (listed && !held) this.post("leave", [this.day, b.owner, LET_GO]);
    if (!held || listed) return;
    this.holds = false;
    if (wasCarried) this.o.dropped(b);
  }

  private sameCake(mine: Barrow, b: Barrow): boolean {
    if (Math.hypot(mine.x - b.x, mine.z - b.z) > SAME_CAKE_M || (b.ends[0] && b.ends[1])) return false;
    return this.endOf(mine, this.self) < 0 || !this.mateOf(mine);
  }

  /**
   * The cake carried further counts, then the lower id's. Each side hears the other's time late, so both can take their own for
   * the one that counts, though never for the one that does not: if both are still there after a while, the higher id gives in.
   */
  private yields(mine: Barrow, b: Barrow): boolean {
    const lower = b.owner < this.self;
    if (this.clash.owner === b.owner) return lower && this.clash.ago > CLASH_S;
    this.clash.owner = b.owner;
    this.clash.ago = 0;
    return Math.abs(b.secs - mine.secs) > SAME_SECS ? b.secs > mine.secs : lower;
  }

  private heardJoin(from: number, owner: number): void {
    const b = this.mine;
    if (!b || owner !== this.self) return;
    this.sayIn = 0;
    if (this.helped(b) || !this.o.friends.motion(from, this.a)) return;
    const e = this.nearestFree(b, this.a.x, this.a.z);
    if (e >= 0 && this.endGap(b, e, this.a.x, this.a.z) < JOIN_REACH) b.ends[e] = from;
  }

  private heardLeave(from: number, owner: number, how: number): void {
    if (from === owner) {
      const b = this.theirs.get(from);
      if (b && !(how === FOR_YOURS && this.crossed(b))) this.gone(b, "gone");
      return;
    }
    const b = this.mine;
    if (!b || owner !== this.self) return;
    const e = this.endOf(b, from);
    if (e < 0) return;
    if (how !== LET_GO && b.ends[1 - e]) return this.drop(b, how === FELL ? FALL_HIT : DROP_HIT);
    b.ends[e] = 0;
    b.strain = 0;
    this.sayIn = 0;
  }

  /** Both gave in to each other: the lower id takes theirs back, or no cake would be left, and the other waits for it. */
  private crossed(b: Barrow): boolean {
    const { cake, to, ago } = this.given;
    if (!cake || to !== b.owner || ago > CROSSED_S || this.mine) return false;
    if (this.self > to) return true;
    this.theirs.delete(to);
    this.forget();
    cake.ends[0] = cake.ends[1] = 0;
    cake.strain = 0;
    this.mine = cake;
    this.sayIn = 0;
    return true;
  }

  private gone(b: Barrow, why: Loss): void {
    this.theirs.delete(b.owner);
    if (this.clash.owner === b.owner) this.clash.owner = 0;
    if (this.helping !== b.owner) return;
    this.forget();
    this.o.lost(why, b);
  }

  private heardDone(from: number, d: number[]): void {
    const b = this.theirs.get(from);
    if (!b) return;
    const carried = this.lastHeld.owner === from && this.lastHeld.ago < PAY_LATE_S;
    const there = Math.hypot(this.me.x - this.goal.x, this.me.z - this.goal.z) < PAY_RANGE_M;
    if (!carried || !there || d[1] !== this.self) return this.gone(b, "gone");
    this.theirs.delete(from);
    this.forget();
    b.cond = d[2] / 10;
    b.secs = d[3] / 10;
    this.o.delivered(b, from, d[4]);
  }
}

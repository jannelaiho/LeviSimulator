import { doneEncounters, recallClaimed, saveClaimed } from "../events/done";
import { seedDay } from "../events/schedule";
import { Witness } from "../net/witness";
import { validRescue, type RescueOp } from "./proto";
import {
  CARE_M,
  DROP_LINE,
  FRIEND_CALLED_LINE,
  FRIEND_TOWS_LINE,
  HELPED_LINE,
  HELPER_LINE,
  LEAVE_S,
  LOADED_AT_S,
  PATROL_FEE,
  PATROL_LINE,
  PATROL_WAIT_S,
  LET_GO_LINE,
  PULLER_LINE,
  TAKEN_LINE,
  TEND_S,
  TOW_FEE,
  TOW_LINE,
  askAt,
  canReach,
  companyBonus,
  delivered,
  helperPay,
  planPatrol,
  pullerPay,
  trail,
  type Casualty,
  type PatrolRun,
} from "./rules";

const CLAIMED_KEY = "levi.rescue.claimed";
const NOBODY = 0;
const ME = -1;
const BUSY_REPEAT_S = 3;
const REPEAT_S = 8;
const RETRY_S = 1;
/** whoever has the skier says so every BUSY_REPEAT_S, so after this long they are gone */
const SILENT_S = 10;
const STILL_SPEED = 0.4;
const YIELD_S = 4;
/** two claims to one step: the one held longer wins, and within this the lower id */
const TIE_S = 2;
/** a step this far ahead is made up */
const MAX_JUMP = 100;
/** for somebody who has heard nothing yet; far below the highest step, so there is always a next one */
const MAX_FIRST_STEP = 5000;
/** after this many clashes with one rival over one step the ids alone decide, since ages near TIE_S can look different to each side */
const MAX_CLASHES = 3;
const AGE_SLACK_S = 1.5;
/** a sled needs this long to stop at the base */
const HOME_S = 10;
const NOTICE_M = 60;
/** a rope let go this late still counts as having pulled the sled to the base */
const LET_GO_S = 5;
const ASKS_PER_STEP = 1001;
const PATROL_END_S = PATROL_WAIT_S + TEND_S + LEAVE_S;

export interface Mover {
  x: number;
  z: number;
  vx: number;
  vz: number;
}

/** The other players, as far as a rescue needs them. */
export interface Friends {
  /** this player's id in the room, 0 when alone */
  self(): number;
  /** the room last joined, "" when none was */
  room(): string;
  nick(id: number): string;
  /** where that player is now; false when they are not to be seen */
  motion(id: number, out: Mover): boolean;
  /** that player hangs on a rope behind this player's snowmobile */
  pulled(id: number): boolean;
  players: Parameters<Witness["watch"]>[0];
  send(op: RescueOp, data: number[]): boolean;
}

export const ALONE: Friends = {
  self: () => 0,
  room: () => "",
  nick: () => "",
  motion: () => false,
  pulled: () => false,
  players: new Map(),
  send: () => false,
};

export interface JobDeps {
  base: () => { x: number; z: number };
  pay: (eur: number, text: string) => void;
  say?: (text: string) => void;
  sound?: (what: "loaded" | "lifted" | "dropped" | "home" | "calmed", x: number, z: number) => void;
  towedHome?: () => void;
  addStanding: () => boolean;
  friends?: Friends;
}

export interface Patrol {
  run: PatrolRun;
  /** seconds since the call */
  t: number;
  cx: number;
  cz: number;
  /** the fee is paid and the claim recorded once the skier is on the sled */
  loaded: boolean;
}

export interface Spot {
  id: string;
  x: number;
  z: number;
  start?: number;
  wofs?: number;
}

/** The injured skier everybody in the room shares: who has them, how they are doing and what it pays. */
export class RescueJob {
  cas: Casualty | null = null;
  patrol: Patrol | null = null;
  id = "";
  private day = 0;
  private step = 0;
  /** the highest step another player has told of; a higher one is only this player's word */
  private heardOf = 0;
  private by = NOBODY;
  /** seconds since this step began */
  private age = 0;
  private over = false;
  private lead = NOBODY;
  /** seconds left of the slide out after the skier was brought in */
  private homeIn = 0;
  /** who had the skier when they fell silent */
  private lost = NOBODY;
  /** the skier's place comes from whoever let them go, not from where a silent driver was last seen */
  private sure = true;
  private told = false;
  private readonly unsentMark = { step: -1, ask: -1 };
  private sayIn = Infinity;
  private silent = 0;
  private readonly clashes = new Map<number, number>();
  private askKey = -1;
  private calmedKey = -1;
  private asked = 0;
  private answered = 0;
  private mine = 0;
  private helper = NOBODY;
  /** seconds since the sled with the skier last hung on this player's rope */
  private slack = Infinity;
  private noticed = "";
  private forced = false;
  private claimed = recallClaimed(CLAIMED_KEY);
  private room = "";
  private clock = 0;
  private me = { x: NaN, z: NaN };
  private readonly mover: Mover = { x: 0, z: 0, vx: 0, vz: 0 };
  readonly witness = new Witness();
  private readonly friends: Friends;

  constructor(private readonly o: JobDeps) {
    this.friends = o.friends ?? ALONE;
  }

  /** the happening's skier appears while it runs; a skier already being helped stays until done */
  sync(h: Spot | null, now = 0): void {
    if (this.forced || (this.cas && this.cas.phase !== "down")) return;
    if (!h) {
      if (this.over && this.lead === ME && !this.told && this.room) return;
      this.id = "";
      this.cas = null;
      return;
    }
    if (this.id !== h.id) this.enter(h, now);
  }

  private enter(h: Spot, now: number): void {
    this.id = h.id;
    this.day = h.start === undefined ? 0 : seedDay(h as Parameters<typeof seedDay>[0]);
    this.over = h.id === this.claimed;
    this.cas = this.over ? null : { x: h.x, z: h.z, yaw: 0, phase: "down", wait: 0 };
    this.by = this.lead = this.lost = this.helper = NOBODY;
    this.sure = true;
    this.told = false;
    this.unsentMark.step = -1;
    this.age = this.step = this.heardOf = this.asked = this.answered = this.mine = this.silent = 0;
    this.askKey = this.calmedKey = -1;
    this.noticed = "";
    this.sayIn = Infinity;
    this.witness.start(this.clock, h.start !== undefined && now - h.start < 1);
  }

  private checkRoom(): void {
    const room = this.friends.room();
    if (room === this.room) return;
    this.room = room;
    if (this.by === ME) {
      this.sayIn = 0;
      return;
    }
    if (this.forced) return;
    // another room has its own skier, and ids mean other players there
    this.id = "";
    this.cas = null;
    this.by = NOBODY;
    if (this.patrol && !this.patrol.loaded) this.patrol = null;
  }

  update(dt: number, px: number, pz: number, vx: number, vz: number, sledding: boolean): void {
    this.clock += dt;
    this.me.x = px;
    this.me.z = pz;
    this.homeIn = Math.max(0, this.homeIn - dt);
    this.checkRoom();
    if (this.cas) this.witness.watch(this.friends.players, this.clock, this.cas.x, this.cas.z);
    this.age += dt;
    this.slack = this.by > NOBODY && this.friends.pulled(this.by) ? 0 : this.slack + dt;
    if (this.cas?.phase === "loaded") {
      if (this.by === ME) this.tow(this.cas, dt, px, pz, vx, vz, sledding);
      else this.follow(this.cas, dt);
    }
    if (this.patrol) this.runPatrol(this.patrol, dt);
    if (this.cas?.phase === "patrol" && this.by !== ME) this.standIn(dt);
    if (this.by !== NOBODY) this.ask();
    this.tell(dt);
  }

  private tow(c: Casualty, dt: number, px: number, pz: number, vx: number, vz: number, sledding: boolean): void {
    if (!sledding) {
      this.putDown(c);
      this.o.say?.(DROP_LINE);
      return;
    }
    trail(c, px, pz, vx, vz, dt);
    const b = this.o.base();
    if (delivered(c, b.x, b.z)) this.finish(true);
  }

  private follow(c: Casualty, dt: number): void {
    const m = this.mover;
    if (this.friends.motion(this.by, m)) trail(c, m.x, m.z, m.vx, m.vz, dt);
    this.silent += dt;
    if (this.silent > SILENT_S) this.putDown(c);
  }

  /** The patrol comes even if whoever called it has left, so somebody else tells the newcomers. */
  private standIn(dt: number): void {
    this.silent += dt;
    if (this.silent > SILENT_S && this.sayIn === Infinity) this.sayIn = this.soon();
  }

  private putDown(c: Casualty): void {
    const mine = this.by === ME;
    this.lost = mine ? NOBODY : this.by;
    this.sure = mine;
    this.step++;
    this.by = NOBODY;
    this.age = 0;
    c.phase = "down";
    this.sayIn = mine ? 0 : this.soon();
    this.o.sound?.("dropped", c.x, c.z);
  }

  private runPatrol(p: Patrol, dt: number): void {
    p.t += dt;
    if (!p.loaded && p.t >= PATROL_WAIT_S + LOADED_AT_S) {
      p.loaded = true;
      this.o.sound?.("lifted", p.cx, p.cz);
      this.finish(false);
    }
    if (p.t >= PATROL_END_S) this.patrol = null;
  }

  private key(ask: number): number {
    return this.step * ASKS_PER_STEP + ask;
  }

  private ask(): void {
    const ask = askAt(this.age);
    if (ask < 0 || this.key(ask) <= this.askKey) return;
    this.askKey = this.key(ask);
    this.asked++;
  }

  /** another player has the skier or helps this one, so the skier asks for company */
  get shared(): boolean {
    return this.by > NOBODY || this.helper !== NOBODY;
  }

  /** the player, or the friend whose sled they sit on, has the skier with them or has just brought them in */
  hauledBy(driver: number | null): boolean {
    const who = driver ?? ME;
    return (this.by === who && this.cas?.phase === "loaded") || (this.homeIn > 0 && this.lead === who);
  }

  /** The page stood still, as on a locked phone, while time went on for the others. */
  slept(secs: number): void {
    this.setAge(this.age + secs);
  }

  /** somebody has answered the skier since they last asked, so they lie still */
  get calm(): boolean {
    return this.by !== NOBODY && this.askKey >= this.key(0) && this.calmedKey >= this.askKey;
  }

  canCare(px: number, pz: number): boolean {
    const c = this.cas;
    if (!c || this.by === ME || this.by === NOBODY || this.askKey < this.key(0) || this.calmedKey >= this.askKey) return false;
    return Math.hypot(px - c.x, pz - c.z) < CARE_M;
  }

  care(): void {
    const c = this.cas;
    if (!c) return;
    const ask = this.askKey - this.step * ASKS_PER_STEP;
    this.mine++;
    this.calmed(ask);
    if (this.friends.send("mark", [this.day, this.step, ask])) return;
    this.unsentMark.step = this.step;
    this.unsentMark.ask = ask;
  }

  private retryMark(): void {
    const m = this.unsentMark;
    if (m.step < 0) return;
    if (m.step !== this.step || this.by === NOBODY || this.friends.send("mark", [this.day, m.step, m.ask])) m.step = -1;
  }

  private calmed(ask: number): void {
    if (this.key(ask) <= this.calmedKey) return;
    this.calmedKey = this.key(ask);
    this.answered++;
    if (this.cas) this.o.sound?.("calmed", this.cas.x, this.cas.z);
  }

  canTake(px: number, pz: number): boolean {
    return !!this.cas && this.cas.phase === "down" && canReach(this.cas, px, pz);
  }

  /** the player rolls the skier onto their own sled */
  load(): boolean {
    if (this.cas?.phase !== "down") return false;
    this.take(this.cas, "loaded", ME, this.step + 1, 0);
    this.o.sound?.("loaded", this.cas.x, this.cas.z);
    return true;
  }

  call(): boolean {
    if (this.cas?.phase !== "down") return false;
    this.take(this.cas, "patrol", ME, this.step + 1, 0);
    return true;
  }

  private take(c: Casualty, phase: "patrol" | "loaded", by: number, step: number, age: number): void {
    c.phase = phase;
    this.by = by;
    this.step = step;
    this.age = age;
    this.silent = 0;
    this.slack = Infinity;
    this.clashes.clear();
    this.lost = NOBODY;
    this.sayIn = by === ME ? 0 : Infinity;
    this.patrol = null;
    if (phase !== "patrol") return;
    const b = this.o.base();
    this.patrol = { run: planPatrol(c.x, c.z, b.x, b.z), t: age, cx: c.x, cz: c.z, loaded: false };
  }

  private finish(towed: boolean): void {
    const { by, cas } = this;
    this.lead = by;
    this.by = NOBODY;
    this.over = true;
    this.cas = null;
    this.claimed = this.id;
    this.sayIn = by === ME ? 0 : this.later();
    doneEncounters.add(this.id);
    saveClaimed(CLAIMED_KEY, this.id);
    if (towed) this.homeIn = HOME_S;
    if (towed && cas) this.o.sound?.("home", cas.x, cas.z);
    const fee = towed ? TOW_FEE : PATROL_FEE;
    if (by === ME) {
      if (towed) this.o.towedHome?.();
      const bonus = this.helper === NOBODY ? 0 : companyBonus(fee);
      const line = towed ? TOW_LINE(fee, this.o.addStanding()) : PATROL_LINE(fee);
      this.o.pay(fee + bonus, bonus ? line + HELPED_LINE(this.friends.nick(this.helper), bonus) : line);
    } else if (by !== NOBODY && this.mine > 0) {
      const eur = helperPay(fee, this.answered, this.asked);
      if (towed) this.o.addStanding();
      this.o.pay(eur, HELPER_LINE(this.friends.nick(by), eur, towed));
    } else if (by !== NOBODY && towed && this.slack < LET_GO_S) {
      const eur = pullerPay(fee);
      this.o.addStanding();
      this.o.pay(eur, PULLER_LINE(this.friends.nick(by), eur));
    }
  }

  private markIn = 0;
  private readonly soon = (): number => 0.2 + Math.random();
  private readonly later = (): number => 14 + Math.random() * 14;

  private tell(dt: number): void {
    const self = this.friends.self();
    if (!self || !this.id) return;
    this.markIn -= dt;
    if (this.markIn <= 0) {
      this.markIn = RETRY_S;
      this.retryMark();
    }
    if (this.sayIn === Infinity) return;
    this.sayIn -= dt;
    if (this.sayIn > 0) return;
    const busy = this.by === ME;
    this.sayIn = this.say(self) ? (busy ? BUSY_REPEAT_S : REPEAT_S) : RETRY_S;
  }

  private say(self: number): boolean {
    if (this.over) {
      this.told = this.friends.send("done", [this.day, this.step, this.lead === ME ? self : this.lead]);
      return this.told;
    }
    const c = this.cas;
    if (!c) return true;
    const data = [this.day, this.step, Math.round(this.age * 10), Math.round(c.x * 10), Math.round(c.z * 10)];
    if (c.phase === "down") return this.friends.send("leave", [...data, this.sure ? 1 : 0]);
    if (c.phase === "patrol") return this.friends.send("open", [...data, this.by === ME ? self : this.by]);
    return this.by !== ME || this.friends.send("prog", data);
  }

  hear(from: number, op: string, data: readonly unknown[]): void {
    if (from === this.friends.self() || !validRescue(op, data)) return;
    this.checkRoom();
    const [day, step, third, x, z, last] = data as number[];
    if (!this.id || day !== this.day) return;
    if (step > (this.step ? this.step + MAX_JUMP : MAX_FIRST_STEP) || this.witness.neverNear(from, this.clock)) return;
    if (op === "mark") return this.heardCare(from, step, third);
    if (op === "done") return this.heardDone(step, third);
    this.heardOf = Math.max(this.heardOf, step);
    if (this.over) {
      if (step <= this.step && this.sayIn < Infinity) this.sayIn = Math.min(this.sayIn, this.soon());
      return;
    }
    if (op === "open" && last !== from) {
      this.heardForCaller(from, last, step, third / 10, x / 10, z / 10);
      return;
    }
    this.heardStep(from, op as "open" | "prog" | "leave", step, third / 10, x / 10, z / 10, last === 1);
  }

  private heardCare(from: number, step: number, ask: number): void {
    if (this.by === NOBODY || step !== this.step || ask > askAt(this.age) + 1) return;
    if (this.by === ME) this.helper = from;
    this.calmed(ask);
  }

  private heardDone(step: number, lead: number): void {
    // whoever has the skier brings them in, whatever the others believe
    if (this.by === ME || (lead && this.witness.neverNear(lead, this.clock))) return;
    // a driver who fell silent and brought the skier in all the same is one step behind those who saw them put down
    const found = this.by === NOBODY && this.lost !== NOBODY && lead === this.lost && step === this.step - 1;
    // steps nobody else heard of were taken out of touch, while the others brought the skier in
    const missed = this.by === NOBODY && step >= this.heardOf;
    if (step < this.step && !found && !missed) return;
    if (found) this.by = lead;
    this.step = Math.max(this.step, step);
    if (this.over) {
      this.sayIn = this.later();
      return;
    }
    const towed = this.cas?.phase !== "patrol";
    // a patrol comes whoever called it, and its caller may be back under another id
    if (lead !== this.by) this.by = towed ? NOBODY : lead && lead !== this.friends.self() ? lead : this.by;
    this.finish(towed);
    this.lead = lead;
    if (this.patrol && !this.patrol.loaded) this.patrol.loaded = true;
  }

  private heardStep(from: number, op: "open" | "prog" | "leave", step: number, age: number, x: number, z: number, sure: boolean): void {
    const c = this.cas;
    if (!c) return;
    if (step < this.step) {
      this.correct();
      return;
    }
    if (op === "leave") {
      if (step === this.step) {
        if (this.by !== NOBODY) this.correct();
        else this.agree(c, from, x, z, sure);
        return;
      }
      if (this.by === ME && step === this.step + 1 && age < this.age) {
        // let go while this player had them: the others took this player for gone
        this.step = step + 1;
        this.age = 0;
        this.sayIn = 0;
        return;
      }
      if (this.by === ME) this.o.say?.(LET_GO_LINE);
      this.lost = sure ? NOBODY : this.by;
      this.sure = sure;
      this.step = step;
      this.by = NOBODY;
      this.age = age;
      this.patrol = null;
      c.phase = "down";
      this.move(c, x, z);
      this.sayIn = this.later();
      return;
    }
    if (step === this.step && this.by !== NOBODY) {
      if (from === this.by) {
        this.silent = 0;
        this.sayIn = Infinity;
        if (Math.abs(age - this.age) > AGE_SLACK_S) this.setAge(age);
        if (Math.hypot(this.mover.vx, this.mover.vz) < STILL_SPEED) this.move(c, x, z);
        return;
      }
      const rival = this.by === ME ? this.friends.self() : this.by;
      const held = this.age - age;
      const clashes = this.clashes.get(from) ?? 0;
      this.clashes.set(from, clashes + 1);
      // with three or more claims, age with its ties can go round in a circle until nobody keeps the skier
      const byAge = Math.abs(held) > TIE_S && clashes < MAX_CLASHES && this.clashes.size < 2;
      const keeps = byAge ? held > 0 : rival < from;
      if (keeps && !(this.by !== ME && this.silent > YIELD_S)) {
        this.correct();
        return;
      }
    }
    const lost = this.by === ME;
    this.move(c, x, z);
    this.take(c, op === "open" ? "patrol" : "loaded", from, step, age);
    if (op === "prog") this.o.sound?.("loaded", c.x, c.z);
    this.notice(from, op, lost);
  }

  /** A player tells of a patrol somebody else called: news for a newcomer, never a claim against the caller. */
  private heardForCaller(from: number, caller: number, step: number, age: number, x: number, z: number): void {
    if (step === this.step && this.by !== NOBODY) {
      if (this.by !== ME && this.sayIn < Infinity) this.sayIn = this.later();
      return;
    }
    this.heardStep(caller === this.friends.self() ? from : caller, "open", step, age, x, z, true);
  }

  /** Both know the skier was let go: the driver's word on where goes before a guess, then the lower id's. */
  private agree(c: Casualty, from: number, x: number, z: number, sure: boolean): void {
    const theirs = sure === this.sure ? from < this.friends.self() : sure;
    if (theirs) {
      this.move(c, x, z);
      this.sure = sure;
    }
    this.sayIn = theirs || Math.hypot(c.x - x, c.z - z) < 1 ? this.later() : Math.min(this.sayIn, this.soon());
  }

  private notice(from: number, op: "open" | "prog", lost: boolean): void {
    const c = this.cas;
    const key = `${op}:${from}`;
    if (!c || !(Math.hypot(this.me.x - c.x, this.me.z - c.z) < NOTICE_M)) return;
    const nick = this.friends.nick(from);
    if (lost) this.o.say?.(TAKEN_LINE(nick));
    else if (this.noticed !== key) this.o.say?.(op === "open" ? FRIEND_CALLED_LINE(nick) : FRIEND_TOWS_LINE(nick));
    this.noticed = key;
  }

  private setAge(age: number): void {
    this.age = age;
    if (this.patrol && !this.patrol.loaded) this.patrol.t = age;
  }

  private move(c: Casualty, x: number, z: number): void {
    c.x = x;
    c.z = z;
  }

  /** Somebody is behind: tell them how it stands, unless another player does first. */
  private correct(): void {
    const speaks = this.by === NOBODY || (this.cas?.phase === "patrol" && this.silent > YIELD_S);
    this.sayIn = this.by === ME ? 0 : speaks ? Math.min(this.sayIn, this.soon()) : Infinity;
  }

  force(x: number, z: number): void {
    this.claimed = "";
    this.patrol = null;
    this.enter({ id: `debug:${x}:${z}`, x, z }, 0);
    this.forced = true;
  }
}

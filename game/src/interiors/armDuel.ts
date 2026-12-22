export const GRIP_S = 2;
export const PULL_MAX_S = 45;
export const MARK_EVERY_S = 0.6;
export const OPEN_EVERY_S = 3;
export const SILENT_S = 8;
export const JOIN_WAIT_S = 4;
export const CHALLENGE_S = 90;
export const OVER_S = 2.2;
export const YIELD_WAIT_S = 3;
/** without a report from the guest this recent the host decides nothing: the guest may be gone */
export const FRESH_S = 1.5;
/** a host whose page slept longer than this mid-bout cannot tell what it missed */
export const ASLEEP_S = 4;
const LEAD_EASE = 8;
/** most a player can add per second at first: a perfect push on each of the two beats */
const PULL_RATE = 0.26;

/** arms tire, so late pushes move the hands more and even matches end */
export const tired = (t: number): number => 1 + Math.max(0, t - 10) * 0.06;

const pullLimit = (t: number): number => (t + 2) * PULL_RATE * tired(t + 2);

export interface DuelLink {
  send(op: string, data: number[]): boolean;
  /** 0 while offline */
  selfId(): number;
  nick(id: number): string;
  inRoom(id: number): boolean;
  company(): boolean;
}

export type DuelRole = "host" | "guest" | "watch";
export type DuelStage = "waiting" | "grip" | "pull" | "over";
export type DuelEnd = { kind: "won" | "lost" | "gaveUp"; secs: number } | { kind: "off"; why: "nobody" | "taken" | "gone" };

export interface Bout {
  readonly host: number;
  readonly run: number;
  readonly bet: number;
  readonly role: DuelRole;
  readonly self: number;
  guest: number;
  born: number;
  gripAt: number;
  hostPull: number;
  guestPull: number;
  heardHost: number;
  heardGuest: number;
  winner: number;
  secs: number;
  overAt: number;
  yieldedAt: number;
}

const int = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isInteger(v) && v >= lo && v <= hi;

/**
 * One arm wrestling bout between two players at the room's table, followed by everyone in the room. The host (who
 * put up the challenge) decides the result; each player reports the sum of their own pushes and the hands stand at
 * the difference. Messages: validArmDuel in net/protocol.ts.
 */
export class ArmDuel {
  link: DuelLink | null = null;
  bout: Bout | null = null;
  onChallenge: ((host: number, bet: number) => void) | null = null;
  /** a bout between two other players ended */
  onWatched: ((winner: number, secs: number) => void) | null = null;
  private ended: DuelEnd | null = null;
  private asked: { host: number; run: number; at: number } | null = null;
  private closed = "";
  private unsent: [string, number[]][] = [];
  private lastOpen = 0;
  private lastMark = 0;
  private lastTick = 0;
  /** the host's own sum at each of its pushes, so both sides are judged at the same moment of their own pull */
  private hostPulls: { t: number; sum: number }[] = [];
  private guestMarks = 0;
  /** when the guest's GO would have been heard here, by the least held up of its reports */
  private guestGo = 0;
  /** how long the guest had pulled, by its own clock, when it sent the newest report */
  private guestTime = 0;
  private lead = 0;

  private get self(): number {
    return this.link?.selfId() ?? 0;
  }

  get role(): DuelRole | null {
    return this.bout?.role ?? null;
  }

  get playing(): boolean {
    return !!this.bout && this.bout.role !== "watch";
  }

  get joining(): boolean {
    return !!this.asked;
  }

  get yielded(): boolean {
    return !!this.bout?.yieldedAt;
  }

  stage(now: number): DuelStage | null {
    const b = this.bout;
    if (!b) return null;
    if (b.winner) return "over";
    if (!b.guest) return "waiting";
    return now - b.gripAt < GRIP_S ? "grip" : "pull";
  }

  /** seconds since GO */
  pullTime(now: number): number {
    return this.bout ? Math.max(0, now - this.bout.gripAt - GRIP_S) : 0;
  }

  /** how far the hands lean towards this player's win, -1..1; 0 for anyone not at the table */
  leadOf(id: number): number {
    const b = this.bout;
    return !b ? 0 : id === b.host ? this.lead : id === b.guest ? -this.lead : 0;
  }

  get myLead(): number {
    return this.bout ? this.leadOf(this.bout.self) : 0;
  }

  /** the challenge a player at the table could take, if any */
  get offer(): Bout | null {
    const b = this.bout;
    return b && b.role === "watch" && !b.guest && !b.winner ? b : null;
  }

  takeEnd(): DuelEnd | null {
    const e = this.ended;
    this.ended = null;
    return e;
  }

  challenge(bet: number, now: number): boolean {
    const self = this.self;
    if (!self || this.bout) return false;
    this.ended = null;
    this.begin({ host: self, run: 1 + Math.floor(Math.random() * 1e6), bet, guest: 0, role: "host" }, self, now);
    this.sendOpen(now);
    return true;
  }

  join(now: number): boolean {
    const b = this.offer;
    if (!b || !this.self || this.asked) return false;
    this.ended = null;
    this.asked = { host: b.host, run: b.run, at: now };
    this.post("join", [b.host, b.run]);
    return true;
  }

  push(amount: number, now: number): void {
    const b = this.bout;
    if (!b || b.role === "watch" || this.stage(now) !== "pull" || b.yieldedAt) return;
    const add = amount * tired(this.pullTime(now));
    if (b.role === "host") {
      b.hostPull += add;
      this.hostPulls.push({ t: this.pullTime(now), sum: b.hostPull });
    } else b.guestPull += add;
  }

  /** stand up from the table: calls a challenge off, or gives up the bout if the hands are already pulling */
  giveUp(now: number): void {
    if (this.asked) {
      this.post("leave", [this.asked.host, this.asked.run, 0]);
      this.asked = null;
      return;
    }
    const b = this.bout;
    if (!b || b.role === "watch" || b.winner || b.yieldedAt) return;
    if (this.stage(now) !== "pull") {
      this.post("leave", [b.host, b.run, 0]);
      this.clear();
    } else if (b.role === "host") {
      if (now - b.heardGuest > FRESH_S) return this.stop("gone");
      b.yieldedAt = now;
      this.decide(b.guest, now);
    } else {
      b.yieldedAt = now;
      this.post("leave", [b.host, b.run, 1]);
    }
  }

  /** out of the room: a bout still open is given up and what is left of it forgotten */
  leaveRoom(now: number): void {
    this.giveUp(now);
    const b = this.bout;
    if (b?.role === "guest" && b.yieldedAt && !b.winner) this.concede(b, now, FRESH_S + YIELD_WAIT_S);
    this.clear();
  }

  onMsg(id: number, op: string, data: readonly unknown[], now: number): void {
    const [host, run] = data;
    const self = this.self;
    if (!self || id === self || !int(host, 1, 1e7) || !int(run, 1, 1e7)) return;
    if (op === "open") return this.heardOpen(id, host, run, data[2], data[3], now);
    const b = this.bout;
    if (!b || b.host !== host || b.run !== run) return;
    if (id === b.host) b.heardHost = now;
    else if (id === b.guest) b.heardGuest = now;
    if (op === "join") {
      if (b.role !== "host" || b.guest || b.winner || !this.link!.inRoom(id)) return;
      this.seatGuest(b, id, now);
      this.sendOpen(now);
    } else if (op === "mark") {
      const v = data[2];
      if (!int(v, 0, 100_000) || b.winner || !b.guest) return;
      const pulled = b.role === "watch" ? v / 1000 : Math.min(v / 1000, pullLimit(this.pullTime(now)));
      if (id === b.host) b.hostPull = Math.max(b.hostPull, pulled);
      else if (id === b.guest) {
        b.guestPull = Math.max(b.guestPull, pulled);
        if (b.role === "host") this.timeGuest(now);
      }
    } else if (op === "leave") {
      if (id === b.host) this.callOff("gone");
      else if (id === b.guest && b.role === "host" && !b.winner) {
        if (data[2] === 1) this.decide(b.host, now);
        else this.stop("gone");
      }
    } else if (op === "done") {
      const [, , winner, secs] = data;
      if (id !== b.host || !b.guest || b.winner || (winner !== b.host && winner !== b.guest) || !int(secs, 0, 60)) return;
      this.settle(winner, secs, now);
    }
  }

  tick(dt: number, now: number): void {
    if (!this.self) this.unsent.length = 0;
    while (this.unsent.length && this.link?.send(...this.unsent[0])) this.unsent.shift();
    if (this.asked && now - this.asked.at > JOIN_WAIT_S) {
      this.post("leave", [this.asked.host, this.asked.run, 0]);
      this.asked = null;
      this.ended = { kind: "off", why: "gone" };
    }
    const asleep = now - this.lastTick > ASLEEP_S;
    this.lastTick = now;
    const b = this.bout;
    if (!b) return;
    if (b.self !== this.self) return this.lose();
    const target = b.winner ? (b.winner === b.host ? 1 : -1) : Math.max(-0.97, Math.min(0.97, b.hostPull - b.guestPull));
    this.lead += (target - this.lead) * (1 - Math.exp(-LEAD_EASE * dt));
    if (b.winner) {
      if (now - b.overAt > OVER_S) this.clear();
      return;
    }
    if (b.role !== "host" && now - b.heardHost > SILENT_S) {
      if (b.yieldedAt) this.concede(b, now);
      else this.lose();
      return;
    }
    if (b.role === "guest" && b.yieldedAt && now - b.yieldedAt > YIELD_WAIT_S) return this.concede(b, now);
    const pulling = this.stage(now) === "pull";
    if (b.role !== "watch" && pulling && now - this.lastMark >= MARK_EVERY_S) this.sendMark(b, now);
    if (b.role !== "host") return;
    if (now - this.lastOpen >= OPEN_EVERY_S) this.sendOpen(now);
    if (!b.guest) {
      if (now - b.born > CHALLENGE_S) this.stop("nobody");
      return;
    }
    if (asleep || now - b.heardGuest > SILENT_S) return this.stop("gone");
    if (!pulling || now - b.heardGuest > FRESH_S) return;
    const lead = this.hostSumAt(this.guestTime) - b.guestPull;
    if (lead >= 1) this.decide(b.host, now);
    else if (lead <= -1) this.decide(b.guest, now);
    else if (this.pullTime(now) >= PULL_MAX_S) this.decide(lead > 0 || (lead === 0 && b.run % 2 === 0) ? b.host : b.guest, now);
  }

  private heardOpen(id: number, host: number, run: number, bet: unknown, guest: unknown, now: number): void {
    const self = this.self;
    if (id !== host || !int(bet, 0, 20) || !int(guest, 0, 1e7) || guest === host) return;
    if (this.closed === `${host}:${run}`) return;
    let b = this.bout;
    if (b && (b.host !== host || b.run !== run)) {
      const replaced = b.host === host;
      const mineStands = b.guest || b.winner || (!guest && b.host < host);
      if (!replaced && mineStands) return;
      if (b.role === "host") this.post("leave", [b.host, b.run, 0]);
      this.callOff("taken");
      b = null;
    }
    const asked = this.asked;
    const mine = asked?.host === host && asked.run === run;
    if (!b) {
      this.begin({ host, run, bet, guest: 0, role: "watch" }, self, now);
      b = this.bout!;
      if (!guest) this.onChallenge?.(host, bet);
    }
    b.heardHost = now;
    if (!guest || b.guest) return;
    if (guest === self) {
      // a seat given to a player who stopped waiting for it
      if (!mine) return this.post("leave", [host, run, 0]);
      this.asked = null;
      this.bout = b = { ...b, role: "guest" };
    } else if (mine) {
      this.asked = null;
      this.ended = { kind: "off", why: "taken" };
    }
    this.seatGuest(b, guest, now);
  }

  private begin(o: Pick<Bout, "host" | "run" | "bet" | "guest" | "role">, self: number, now: number): void {
    this.bout = { ...o, self, born: now, gripAt: 0, hostPull: 0, guestPull: 0, heardHost: now, heardGuest: now, winner: 0, secs: 0, overAt: 0, yieldedAt: 0 };
    this.lead = this.lastMark = this.guestMarks = this.guestTime = 0;
    this.guestGo = Infinity;
    this.hostPulls.length = 0;
  }

  private seatGuest(b: Bout, guest: number, now: number): void {
    b.guest = guest;
    b.gripAt = now;
    b.heardGuest = now;
  }

  /** The guest's first report leaves at its GO, which comes later than the host's by the way there, and the others at least MARK_EVERY_S apart. */
  private timeGuest(now: number): void {
    this.guestGo = Math.min(this.guestGo, now - this.guestMarks++ * MARK_EVERY_S);
    this.guestTime = now - this.guestGo;
  }

  private hostSumAt(t: number): number {
    let sum = 0;
    for (const p of this.hostPulls) {
      if (p.t > t) break;
      sum = p.sum;
    }
    return sum;
  }

  private secs(now: number): number {
    return Math.min(PULL_MAX_S, Math.round(this.pullTime(now)));
  }

  private decide(winner: number, now: number): void {
    const b = this.bout!;
    const secs = this.secs(now);
    this.post("done", [b.host, b.run, winner, secs]);
    this.settle(winner, secs, now);
  }

  private settle(winner: number, secs: number, now: number): void {
    const b = this.bout!;
    b.winner = winner;
    b.secs = secs;
    b.overAt = now;
    if (b.role === "watch") this.onWatched?.(winner, secs);
    else this.ended = { kind: winner === b.self ? "won" : b.yieldedAt ? "gaveUp" : "lost", secs };
  }

  /** the host has not answered a guest who let go: if it was silent for a while before that too, nobody is there to win */
  private concede(b: Bout, now: number, silent = FRESH_S): void {
    if (b.yieldedAt - b.heardHost > silent) this.lose();
    else this.settle(b.host, this.secs(now), now);
  }

  private stop(why: "nobody" | "gone"): void {
    this.post("leave", [this.bout!.host, this.bout!.run, 0]);
    this.callOff(why);
  }

  /** out of touch, not over: the host may still be sitting there when it is heard again */
  private lose(): void {
    this.callOff("gone");
    this.closed = "";
  }

  private callOff(why: "nobody" | "taken" | "gone"): void {
    const b = this.bout;
    if (b && !b.winner && b.role !== "watch") this.ended = { kind: "off", why };
    if (this.asked) {
      this.asked = null;
      this.ended = { kind: "off", why };
    }
    this.clear();
  }

  private clear(): void {
    const b = this.bout;
    if (b && (b.role !== "watch" || b.winner)) this.closed = `${b.host}:${b.run}`;
    this.bout = null;
    this.asked = null;
    this.lead = 0;
  }

  private post(op: string, data: number[]): void {
    if (this.unsent.length || !this.link?.send(op, data)) this.unsent.push([op, data]);
    if (this.unsent.length > 4) this.unsent.shift();
  }

  private sendOpen(now: number): void {
    const b = this.bout!;
    this.lastOpen = now;
    this.post("open", [b.host, b.run, b.bet, b.guest]);
  }

  private sendMark(b: Bout, now: number): void {
    const sum = b.role === "host" ? b.hostPull : b.guestPull;
    if (!this.link?.send("mark", [b.host, b.run, Math.min(100_000, Math.round(sum * 1000))])) return;
    this.lastMark = now;
  }
}

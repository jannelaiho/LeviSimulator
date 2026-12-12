/**
 * Live races between players: the pure half. One player hosts a race on a course, players next to the start join, the
 * host starts the countdown, and every racer times their own run from their own GO, so the network's delay changes
 * nobody's time. Finishers repeat their time for a while, so a racer whose connection dropped and came back within the
 * room's resume grace (same id) still gets everyone's result. race.feature.ts reads the course and the player; this file
 * only keeps the race, talks the wire (src/net/protocol.ts, RACE_QID) and ranks the racers, so it runs without a browser.
 */
import { FINISH_R, JUMP_M, MAX_S, OFF_M, OFF_S } from "../ghost/model";
import { RACE_MAX, type QuestData } from "../net/protocol";

/** seconds between the host's repeats of open + roster while gathering, and after which an unrepeated race is gone */
export const OPEN_S = 3;
export const OPEN_TTL_S = 10;
/** a roster without a joiner this long after their ask means the host left them out */
export const JOIN_WAIT_S = 2;
/** the 3-2-1 before GO */
export const COUNT_S = 3;
/** seconds between progress marks while racing */
export const MARK_S = 1;
/** a finisher repeats their time this often, for this long after finishing */
export const DONE_S = 4;
export const DONE_KEEP_S = 60;
/** a racer heard nothing from for this long is out: longer than the room's 30 s resume grace */
export const STALE_S = 40;
/** the standings stay up this long once every racer has a result */
export const RESULT_S = 12;
/** a racer whose distance down the course has not grown for this long has stopped racing: out, so the race can end */
export const STALL_S = 60;
/** metres down the course from its top line at GO that count as a jumped start, and what it costs */
export const FALSE_M = 8;
export const FALSE_PENALTY_S = 3;
export const FALSE_S_PER_M = 0.25;

export type Phase = "gather" | "count" | "run" | "over";

export interface Racer {
  id: number;
  nick: string;
  /** metres along the course */
  s: number;
  /** finish time in seconds, or null while racing */
  time: number | null;
  out: boolean;
  /** local clock of the last message from them */
  heard: number;
  /** local clock of the last time `s` grew */
  moved: number;
}

export interface Race {
  host: number;
  run: number;
  course: string;
  /** the start, metres */
  x: number;
  z: number;
  hostNick: string;
  phase: Phase;
  /** racers in roster order, the host first */
  racers: Racer[];
  /** local clock: when the countdown ends (count) / ended (run) */
  goAt: number;
  /** local clock: when every racer had a result */
  overAt: number;
  /** this player's own racer entry */
  me: Racer;
  /** a joiner is in once the host's roster names them */
  inRoster: boolean;
}

export interface Offer {
  host: number;
  nick: string;
  run: number;
  course: string;
  x: number;
  z: number;
  /** local clock of the last open heard */
  t: number;
}

export type Send = (op: string, data: QuestData) => boolean;

const num = (v: unknown, lo: number, hi: number): v is number => typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi;

/** finished first by time, then those still racing by how far they got, then the ones out */
export function rank(racers: readonly Racer[], out: Racer[] = []): Racer[] {
  out.length = 0;
  for (const r of racers) out.push(r);
  out.sort((a, b) => {
    const ka = a.time !== null ? 0 : a.out ? 2 : 1;
    const kb = b.time !== null ? 0 : b.out ? 2 : 1;
    if (ka !== kb) return ka - kb;
    if (ka === 0) return (a.time as number) - (b.time as number);
    return b.s - a.s;
  });
  return out;
}

export function ordinal(n: number): string {
  const t = n % 100;
  if (t >= 11 && t <= 13) return `${n}th`;
  return `${n}${["th", "st", "nd", "rd"][n % 10] ?? "th"}`;
}

/** offers are told apart by host and token together, so nobody can call off or overwrite another player's race */
export const offerKey = (host: number, run: number): number => host * 1e7 + run;

export class RaceBook {
  /** races being gathered by other players, by offerKey(host, run) */
  readonly offers = new Map<number, Offer>();
  race: Race | null = null;
  private openT = 0;
  private progT = 0;
  private markT = 0;
  /** this player's finish, repeated after the race is off the screen too */
  private done: { host: number; run: number; ms: number; t: number; until: number } | null = null;
  private readonly ranked: Racer[] = [];

  constructor(
    private readonly send: Send,
    private readonly self: () => { id: number; nick: string },
    /** whether a player asking to join is close enough to the start */
    private readonly near: (id: number, r: Race) => boolean = () => true,
  ) {}

  busy(): boolean {
    return this.race !== null;
  }

  /** start gathering a race as its host */
  host(course: string, x: number, z: number, run: number, now: number): Race | null {
    const me = this.self();
    if (this.race || !me.id) return null;
    const r = this.newRace(me.id, me.nick, run, course, x, z, now);
    this.race = r;
    this.openT = now;
    this.sendOpen(r);
    return r;
  }

  join(o: Offer, now: number): Race | null {
    const me = this.self();
    if (this.race || !me.id || o.host === me.id) return null;
    const r = this.newRace(o.host, o.nick, o.run, o.course, o.x, o.z, now);
    r.racers.push(r.me);
    // in place before the ask goes out, so a reply however quick finds it
    this.race = r;
    if (this.send("join", [o.host, o.run])) return r;
    this.race = null;
    return null;
  }

  /** the host starts the countdown; false when nobody else is in */
  start(now: number): boolean {
    const r = this.race;
    if (!r || r.phase !== "gather" || r.host !== r.me.id || r.racers.length < 2) return false;
    if (!this.send("prog", [r.host, r.run, COUNT_S * 1000])) return false;
    this.go(r, now, COUNT_S);
    this.progT = now;
    return true;
  }

  /** walk away from the race: before the start it is dropped, after it the racer is out */
  leave(now: number): void {
    const r = this.race;
    if (!r) return;
    this.send("leave", [r.host, r.run]);
    if (r.phase === "gather") {
      this.race = null;
      return;
    }
    if (r.phase === "count" || r.phase === "run") {
      r.me.out = true;
      this.settle(r, now);
    } else this.race = null;
  }

  /** where this racer is now, metres along the course */
  progress(s: number, now: number): void {
    const r = this.race;
    if (!r || r.phase !== "run" || r.me.out || r.me.time !== null) return;
    if (s > r.me.s) r.me.moved = now;
    r.me.s = s;
    r.me.heard = now;
    if (now - this.markT >= MARK_S) {
      this.markT = now;
      this.send("mark", [r.host, r.run, Math.round(s)]);
    }
  }

  finish(time: number, now: number): void {
    const r = this.race;
    if (!r || r.phase !== "run" || r.me.out || r.me.time !== null) return;
    // to the millisecond, as the others hear it, so every screen shows the same standings
    const ms = Math.round(time * 1000);
    r.me.time = ms / 1000;
    r.me.heard = now;
    this.done = { host: r.host, run: r.run, ms, t: now, until: now + DONE_KEEP_S };
    this.send("done", [r.host, r.run, ms]);
    this.settle(r, now);
  }

  /** a dropped connection is over: repeat the finish now rather than at the next beat */
  reconnected(now: number): void {
    if (this.done && now < this.done.until) {
      this.done.t = now;
      this.send("done", [this.done.host, this.done.run, this.done.ms]);
    }
  }

  /** the racers in their current order; the same array every call */
  ranking(): Racer[] {
    if (!this.race) this.ranked.length = 0;
    else rank(this.race.racers, this.ranked);
    return this.ranked;
  }

  onMsg(from: number, nick: string, op: string, data: readonly unknown[], now: number): void {
    const host = data[0];
    const run = data[1];
    if (!num(host, 1, 1e7) || !num(run, 1, 1e7)) return;
    const me = this.self().id;
    if (op === "open") {
      const [, , course, x, z] = data;
      if (from !== host || from === me || typeof course !== "string" || !num(x, -1e7, 1e7) || !num(z, -1e7, 1e7)) return;
      this.offers.set(offerKey(host, run), { host, nick, run, course, x: x / 100, z: z / 100, t: now });
      return;
    }
    // called off or started: nobody new can join
    if ((op === "leave" || op === "prog") && from === host) this.offers.delete(offerKey(host, run));
    const r = this.race;
    if (!r || r.run !== run || r.host !== host || from === me) return;
    const who = r.racers.find((q) => q.id === from);
    if (who) who.heard = now;
    switch (op) {
      case "join":
        if (r.me.id !== host || r.phase !== "gather" || who || r.racers.length >= RACE_MAX || !this.near(from, r)) return;
        r.racers.push(this.racer(from, nick, now));
        this.sendRoster(r);
        return;
      case "roster": {
        if (from !== host || r.phase !== "gather") return;
        const ids = data.slice(2);
        if (!ids.includes(me)) {
          // the host took this racer off, or left them out (full, or too far from the start) after their ask had time to arrive
          if (r.inRoster || now - r.me.heard > JOIN_WAIT_S) this.race = null;
          return;
        }
        const keep: Racer[] = [r.racers.find((q) => q.id === host) ?? this.racer(host, r.hostNick, now)];
        for (const id of ids) {
          if (!num(id, 1, 1e7) || id === host) continue;
          keep.push(r.racers.find((q) => q.id === id) ?? (id === me ? r.me : this.racer(id, "", now)));
        }
        r.racers = keep;
        r.me.heard = now;
        r.inRoster = true;
        return;
      }
      case "prog":
        if (from !== host || r.phase !== "gather") return;
        if (!r.inRoster) {
          this.race = null;
          return;
        }
        // a repeat heard late carries what is left of the countdown; an old host sends none
        this.go(r, now, num(data[2], 0, COUNT_S * 1000) ? data[2] / 1000 : COUNT_S);
        return;
      case "mark":
        if (who && r.phase !== "gather" && num(data[2], 0, 1e5) && who.time === null) {
          if (data[2] > who.s) who.moved = now;
          who.s = data[2];
        }
        return;
      case "done":
        if (who && r.phase !== "gather" && num(data[2], 1, 9e5)) {
          who.time = data[2] / 1000;
          who.out = false;
          this.settle(r, now);
        }
        return;
      case "leave":
        if (r.phase === "gather") {
          if (from === host) this.race = null;
          else if (who && r.me.id === host) {
            r.racers.splice(r.racers.indexOf(who), 1);
            this.sendRoster(r);
          }
        } else if (who && who.time === null) {
          who.out = true;
          this.settle(r, now);
        }
        return;
    }
  }

  /** repeats, expiries and the end of the race; returns the race (null when there is none) */
  tick(now: number): Race | null {
    for (const [k, o] of this.offers) if (now - o.t > OPEN_TTL_S) this.offers.delete(k);
    const d = this.done;
    if (d && now >= d.until) this.done = null;
    else if (d && now - d.t >= DONE_S) {
      d.t = now;
      this.send("done", [d.host, d.run, d.ms]);
    }
    const r = this.race;
    if (!r) return null;
    const hosting = r.me.id === r.host;
    if (r.phase === "gather") {
      if (hosting && now - this.openT >= OPEN_S) {
        this.openT = now;
        this.sendOpen(r);
        this.sendRoster(r);
      }
      if (!hosting && !this.offers.has(offerKey(r.host, r.run)) && now - r.me.heard > OPEN_TTL_S) this.race = null;
      return this.race;
    }
    if (r.phase === "count" && hosting && now - this.progT >= 1 && now < r.goAt) {
      // repeated through the countdown, so a joiner whose connection blinked still starts
      this.progT = now;
      this.send("prog", [r.host, r.run, Math.round((r.goAt - now) * 1000)]);
    }
    if (r.phase === "count" && now >= r.goAt) {
      r.phase = "run";
      this.markT = now - MARK_S;
    }
    if (r.phase === "run") {
      for (const q of r.racers) {
        if (q.time !== null || q.out) continue;
        if (q !== r.me && now - q.heard > STALE_S) q.out = true;
        else if (now - q.moved > STALL_S) {
          q.out = true;
          if (q === r.me) this.send("leave", [r.host, r.run]);
        }
      }
      this.settle(r, now);
    }
    if (r.phase === "over" && now - r.overAt > RESULT_S) this.race = null;
    return this.race;
  }

  private settle(r: Race, now: number): void {
    if (r.phase === "over" || r.phase === "gather") return;
    if (r.racers.every((q) => q.time !== null || q.out)) {
      r.phase = "over";
      r.overAt = now;
    }
  }

  private go(r: Race, now: number, left: number): void {
    r.phase = "count";
    r.goAt = now + left;
    for (const q of r.racers) q.heard = q.moved = now;
  }

  private newRace(host: number, hostNick: string, run: number, course: string, x: number, z: number, now: number): Race {
    const me = this.self();
    const mine = this.racer(me.id, me.nick, now);
    return {
      host,
      run,
      course,
      x,
      z,
      hostNick,
      phase: "gather",
      racers: host === me.id ? [mine] : [this.racer(host, hostNick, now)],
      goAt: 0,
      overAt: 0,
      me: mine,
      inRoster: host === me.id,
    };
  }

  private racer(id: number, nick: string, now: number): Racer {
    return { id, nick, s: 0, time: null, out: false, heard: now, moved: now };
  }

  private sendOpen(r: Race): void {
    this.send("open", [r.host, r.run, r.course, Math.round(r.x * 100), Math.round(r.z * 100)]);
  }

  private sendRoster(r: Race): void {
    const d: QuestData = [r.host, r.run];
    for (let i = 1; i < r.racers.length; i++) d.push(r.racers[i].id);
    this.send("roster", d);
  }
}

export type Verdict = "on" | "out" | "finish";

/**
 * One racer's run along the course, judged a few times a second from where they are: the furthest point reached, the
 * jumped-start penalty, and the ghost races' rules for going off the course, a teleport, the time limit and the finish.
 * A piste keeps the ghost races' off-piste distance; a vehicle route passes its own to reset().
 */
export class Judge {
  /** metres down the course reached */
  s = 0;
  penalty = 0;
  private started = false;
  private off = 0;
  private lastX = 0;
  private lastZ = 0;
  private offM = OFF_M;
  private offS = OFF_S;

  reset(x: number, z: number, offM = OFF_M, offS = OFF_S): void {
    this.offM = offM;
    this.offS = offS;
    this.s = 0;
    this.penalty = 0;
    this.started = false;
    this.off = 0;
    this.lastX = x;
    this.lastZ = z;
  }

  /**
   * `hitS`/`hitD` = where the racer projects onto the course line, `riding` = still on what they race on (skis or a board,
   * lying after a crash included; or the same kind of vehicle), `el` = seconds since GO, `dt` = seconds since the last call. Already well down the course at the first call
   * after GO is a jumped start.
   */
  step(len: number, hitS: number, hitD: number, x: number, z: number, riding: boolean, el: number, dt: number): Verdict {
    if (!this.started) {
      this.started = true;
      // more than any head start is worth: a skier needs well over a second for each 5 m from a standstill
      if (hitS > FALSE_M) this.penalty = FALSE_PENALTY_S + (hitS - FALSE_M) * FALSE_S_PER_M;
    }
    if (!riding || Math.hypot(x - this.lastX, z - this.lastZ) > JUMP_M || el > MAX_S) return "out";
    this.lastX = x;
    this.lastZ = z;
    this.off = hitD > this.offM ? this.off + dt : 0;
    if (this.off > this.offS) return "out";
    if (hitS > this.s) this.s = hitS;
    return this.s >= len - FINISH_R && hitD < this.offM ? "finish" : "on";
  }
}

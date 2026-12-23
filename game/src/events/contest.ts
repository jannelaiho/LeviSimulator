import { HeardLimit } from "../net/heard";
import { validContest } from "./contestWire";

type Data = (number | string)[];
type Op = "join" | "prog" | "done" | "leave";

interface Friend {
  nick: string;
  gates: number;
  at: number;
  racing: boolean;
  /** 0 while there is none */
  result: number;
}

export interface FriendResult {
  name: string;
  value: number;
}

export interface ContestLink {
  send: (op: Op, data: Data) => boolean;
  selfId: () => number;
  online: () => boolean;
  /** Whether that player is in the room and has been heard lately. */
  here: (id: number) => boolean;
  /** Whether a contest somebody tells of can be going on now. */
  known: (contest: string) => boolean;
}

const SEND_EVERY_S = 0.4;
const MAX_CONTESTS = 8;
const ANSWER_MIN_S = 0.3;
const ANSWER_SPREAD_S = 1.5;
/** seconds after coming to the room in which the others have told me what I missed */
const CATCH_UP_S = 3;
/** seconds a lost connection is waited for before the results are read without it */
const LOST_S = 10;
const MAX_OUTBOX = 12;

/** What friends did in the derby heats, the slalom and the Big Air, and telling them what I did. */
export class Contests {
  private heard = new Map<string, Map<number, Friend>>();
  private mine = new Map<string, number>();
  private outbox: { op: Op; data: Data }[] = [];
  private racing = "";
  private gates = -1;
  private at = 0;
  private wait = 0;
  private answerIn = 0;
  private catchUp = CATCH_UP_S;
  private lost = 0;
  private readonly asks = new HeardLimit(3, 60);

  constructor(
    private readonly link: ContestLink,
    private readonly random: () => number = Math.random,
  ) {}

  welcome(resumed: boolean): void {
    if (!resumed) this.heard.clear();
    this.outbox = this.outbox.filter((m) => m.op === "done" || m.op === "leave");
    this.outbox.unshift({ op: "join", data: [] });
    this.gates = -1;
    this.answerIn = ANSWER_MIN_S;
    this.catchUp = CATCH_UP_S;
  }

  /** A result kept in the save, for friends who have not heard it from this session. */
  recall(contest: string, value: number): void {
    if (!this.mine.has(contest)) this.mine.set(contest, value);
  }

  receive(from: number, nick: string, op: string, d: readonly unknown[], now: number): void {
    if (!validContest(op, d)) return;
    if (op === "join") {
      if (this.asks.ok(from, now / 1000)) this.answerIn ||= ANSWER_MIN_S + this.random() * ANSWER_SPREAD_S;
      return;
    }
    const contest = d[0] as string;
    if (!this.link.known(contest)) return;
    let field = this.heard.get(contest);
    if (!field) {
      this.heard.set(contest, (field = new Map()));
      if (this.heard.size > MAX_CONTESTS) this.heard.delete(this.heard.keys().next().value!);
    }
    let f = field.get(from);
    if (!f) field.set(from, (f = { nick, gates: 0, at: 0, racing: false, result: 0 }));
    f.nick = nick;
    for (const [id, old] of field)
      if (id !== from && old.nick === nick && !this.link.here(id)) {
        f.result ||= old.result;
        field.delete(id);
      }
    f.racing = op === "prog";
    if (op === "prog") {
      f.gates = d[1] as number;
      f.at = d[2] as number;
    } else if (op === "done") f.result = d[1] as number;
  }

  /** Called every step with the contest I am racing in, or "" for none; allocates only when a gate is passed. */
  race(contest: string, gates: number, at: number): void {
    if (contest === this.racing && gates === this.gates) return;
    if (this.racing && contest !== this.racing) this.post("leave", [this.racing]);
    this.racing = contest;
    this.gates = gates;
    this.at = at;
    if (contest) this.post("prog", [contest, gates, at]);
  }

  finish(contest: string, value: number): void {
    if (this.racing === contest) this.racing = "";
    this.gates = -1;
    if (value <= 0) return;
    this.mine.set(contest, value);
    if (this.mine.size > MAX_CONTESTS) this.mine.delete(this.mine.keys().next().value!);
    this.post("done", [contest, value]);
  }

  private post(op: Op, data: Data): void {
    this.outbox = this.outbox.filter((m) => m.op === "join" || m.data[0] !== data[0] || (m.op === "done" && op !== "done"));
    if (this.link.online() || op !== "prog") this.outbox.push({ op, data });
    if (this.outbox.length > MAX_OUTBOX) this.outbox.shift();
    this.wait = 0;
  }

  tick(dt: number): void {
    if (!this.link.online()) {
      this.lost += dt;
      this.catchUp = this.lost < LOST_S ? CATCH_UP_S : 0;
      return;
    }
    this.lost = 0;
    this.catchUp -= dt;
    if (this.answerIn > 0) {
      this.answerIn -= dt;
      if (this.answerIn <= 0) {
        this.answerIn = 0;
        for (const [contest, value] of this.mine) if (this.link.known(contest)) this.post("done", [contest, value]);
        if (this.racing) this.post("prog", [this.racing, this.gates, this.at]);
      }
    }
    this.wait -= dt;
    if (!this.outbox.length || this.wait > 0) return;
    this.wait = SEND_EVERY_S;
    const { op, data } = this.outbox[0];
    if ((op !== "join" && !this.link.known(data[0] as string)) || this.link.send(op, data)) this.outbox.shift();
  }

  /** I have been away and may not have heard yet what friends did meanwhile. */
  get catchingUp(): boolean {
    return this.catchUp > 0 || (!this.link.online() && this.lost < LOST_S);
  }

  /** Friends still in the race whose result could change mine. */
  waiting(contest: string): boolean {
    if (!this.link.online()) return false;
    const field = this.heard.get(contest);
    if (field) for (const [id, f] of field) if (f.racing && this.link.here(id)) return true;
    return false;
  }

  /** How many friends finished with a better value than mine; two equal ones go by player id. */
  better(contest: string, value: number, highWins = false): number {
    let n = 0;
    const field = this.heard.get(contest);
    if (field)
      for (const [id, f] of field) {
        if (!f.result) continue;
        if (f.result === value ? id < this.link.selfId() : f.result > value === highWins) n++;
      }
    return n;
  }

  /** How many friends race or finished. */
  entrants(contest: string): number {
    let n = 0;
    const field = this.heard.get(contest);
    if (field) for (const [id, f] of field) if (f.result || (f.racing && this.link.here(id))) n++;
    return n;
  }

  /** How many friends are further round the course than I am. */
  ahead(contest: string): number {
    let n = 0;
    const field = this.heard.get(contest);
    if (field)
      for (const [id, f] of field) {
        if (f.result) n++;
        else if (f.racing && this.link.here(id) && (f.gates > this.gates || (f.gates === this.gates && f.gates > 0 && f.at < this.at))) n++;
      }
    return n;
  }

  results(contest: string): FriendResult[] {
    const out: FriendResult[] = [];
    for (const f of this.heard.get(contest)?.values() ?? []) if (f.result) out.push({ name: f.nick, value: f.result });
    return out;
  }
}

import type { QuestOp } from "../net/protocol";
import { Witness } from "../net/witness";
import type { BoltGlue, Room } from "./reindeerbolt.late.feature";
import { validBolt } from "./proto";
import { Keeper } from "./share";

export const QUIET_SECS = 12;
const QUIET_SPREAD = 4;
const ASLEEP_SECS = 1;
/** Who first sees the deer later than this after it got loose may have missed who was near it. */
const SAW_START_SECS = 2;

export interface LinkIO extends Room {
  /** Real seconds. */
  now(): number;
  byField(id: number): boolean;
  /** Shows the witness where the others and the deer are. */
  watch(witness: Witness, now: number): void;
  send(op: QuestOp, data: number[]): boolean;
  paid(eur: number, lead: number): void;
}

/** Carries the deer between this player's game and the room. */
export class BoltLink {
  readonly keeper = new Keeper();
  private readonly witness = new Witness();
  private chase = "";
  private name = "";
  private drawnAt = 0;
  private waiting: { from: number; data: number[] } | null = null;

  constructor(
    private readonly glue: BoltGlue,
    private readonly io: LinkIO,
  ) {}

  hear(from: number, op: string, data: readonly unknown[]): void {
    const { io, glue } = this;
    if (from === io.self() || !validBolt(op, data)) return;
    if (op === "prog") {
      if (io.byField(from) && glue.concerns(data) && this.keeper.hear(io.now(), io.self(), from)) glue.heardWhere(data);
    } else if (io.now() - this.drawnAt > ASLEEP_SECS) this.waiting = { from, data };
    else this.caught(from, data);
  }

  /** After the deer has moved. `able`: this player is out by the field and the game is running. */
  frame(dt: number, gameNow: number, able: boolean): void {
    const { io, glue, keeper } = this;
    const now = io.now();
    this.drawnAt = now;
    if (this.name !== io.name()) {
      this.witness.missedSome();
      if (this.name) {
        glue.leaveRoom();
        keeper.id = 0;
        this.waiting = null;
      }
      this.name = io.name();
    }
    // a hidden tab hears the news but its clock stands still, so the news waited for this frame
    this.look(now);
    const news = this.waiting;
    this.waiting = null;
    if (news) this.caught(news.from, news.data);

    const due = keeper.tick(now, io.self(), able && glue.stage === "loose");
    glue.follows = keeper.id !== 0 && keeper.id !== io.self();
    if (io.alone()) return;
    if (due) {
      const word = glue.word();
      if (word && !io.send("prog", word)) keeper.unsent(now);
    }
    const told = glue.news.outgoing(dt, gameNow);
    if (told && !io.send("done", told)) glue.news.unsent();
  }

  private look(now: number): void {
    const { chase } = this.glue;
    if (chase !== this.chase) {
      this.chase = chase;
      if (chase) this.witness.start(now, this.glue.looseFor < SAW_START_SECS);
    }
    // the others stay where they were last seen while the connection is down
    if (!this.io.self()) this.witness.missedSome();
    if (chase) this.io.watch(this.witness, now);
  }

  private caught(from: number, data: number[]): void {
    // who tells it may only have heard of it, so it is the one named as the driver who must have been near, if anybody is
    if (this.witness.neverNear(data[2] || from, this.io.now())) return;
    const eur = this.glue.heardCaught(data, QUIET_SECS + Math.random() * QUIET_SPREAD);
    if (eur) this.io.paid(eur, data[2]);
  }
}

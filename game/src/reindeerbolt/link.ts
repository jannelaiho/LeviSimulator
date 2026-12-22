import type { BoltGlue, Room } from "./reindeerbolt.feature";
import { validBolt } from "./proto";
import { Keeper } from "./share";

export const QUIET_SECS = 12;
const QUIET_SPREAD = 4;
const ASLEEP_SECS = 1;

export interface LinkIO extends Room {
  /** Real seconds. */
  now(): number;
  byField(id: number): boolean;
  send(op: string, data: number[]): boolean;
  paid(eur: number, lead: number): void;
}

/** Carries the deer between this player's game and the room. */
export class BoltLink {
  readonly keeper = new Keeper();
  private name = "";
  private drawnAt = 0;
  private waiting: number[] | null = null;

  constructor(
    private readonly glue: BoltGlue,
    private readonly io: LinkIO,
  ) {}

  hear(from: number, op: string, data: readonly unknown[]): void {
    const { io, glue } = this;
    if (from === io.self() || !validBolt(op, data)) return;
    if (op === "prog") {
      if (io.byField(from) && glue.concerns(data) && this.keeper.hear(io.now(), io.self(), from)) glue.heardWhere(data);
    } else if (io.now() - this.drawnAt > ASLEEP_SECS) this.waiting = data;
    else this.caught(data);
  }

  /** After the deer has moved. `able`: this player is out by the field and the game is running. */
  frame(dt: number, gameNow: number, able: boolean): void {
    const { io, glue, keeper } = this;
    const now = io.now();
    this.drawnAt = now;
    if (this.name !== io.name()) {
      if (this.name) {
        glue.leaveRoom();
        keeper.id = 0;
        this.waiting = null;
      }
      this.name = io.name();
    }
    // a hidden tab hears the news but its clock stands still, so the news waited for this frame
    const news = this.waiting;
    this.waiting = null;
    if (news) this.caught(news);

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

  private caught(data: number[]): void {
    const eur = this.glue.heardCaught(data, QUIET_SECS + Math.random() * QUIET_SPREAD);
    if (eur) this.io.paid(eur, data[2]);
  }
}

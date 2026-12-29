import { HeardLimit } from "../net/heard";
import type { QuestOp } from "../net/protocol";
import { HOLDING } from "./limits.ts";
import type { PromiseState } from "./sim";
import { ASK, NONE, TELL, validPromise } from "./wire";

export interface Pinned {
  kind: number;
  state: number;
  held: number;
  tries: number;
}

interface Person {
  readonly nick: string;
  readonly muted: boolean;
}

interface FriendNote extends Pinned {
  nick: string;
  muted: boolean;
  who: Person;
}

export interface Line {
  online(): boolean;
  send(op: QuestOp, data: number[]): boolean;
  sendCatchUp(op: QuestOp, data: number[]): boolean;
  person(id: number): Person | undefined;
}

const ASKS = 2;
const ASKS_AGAIN_S = 6;
const ANSWER_S = [0.5, 2.5] as const;
const AGAIN_S = 0.4;
const LOOK_S = 1;
const NEWS = { most: 2, seconds: 60 };

/** The promises of the players in this room, kept in step with theirs. */
export class PromiseBook {
  readonly friends = new Map<number, FriendNote>();
  /** goes up when a friend's note changes */
  version = 0;
  /** somebody here broke or kept the promise they had */
  onNews: ((id: number, who: Person, p: Pinned) => void) | null = null;
  private readonly news = new HeardLimit(NEWS.most, NEWS.seconds);
  private asks = 0;
  private askIn = 0;
  private tellIn = 0;
  /** the player did it just now, so it goes out before anything that only catches up */
  private urgent = false;
  /** friends in this room have been told of a promise of ours */
  private told = false;
  private lookIn = 0;

  constructor(private readonly line: Line) {}

  /** A room joined, for the first time or again. */
  welcome(): void {
    this.friends.clear();
    this.version++;
    this.asks = ASKS;
    this.askIn = Math.random() * ANSWER_S[1];
    this.answerSoon();
  }

  changed(): void {
    this.tellIn = Number.EPSILON;
    this.urgent = true;
  }

  private answerSoon(): void {
    if (this.tellIn <= 0) this.tellIn = ANSWER_S[0] + Math.random() * (ANSWER_S[1] - ANSWER_S[0]);
  }

  hear(id: number, op: string, data: readonly unknown[]): void {
    const who = this.line.person(id);
    if (!who || !validPromise(op, data)) return;
    if (op === ASK) return this.answerSoon();
    if (op === NONE) {
      if (this.friends.delete(id)) this.version++;
      return;
    }
    const [kind, state, held, tries] = data as number[];
    const had = this.friends.get(id);
    if (had?.who === who && had.kind === kind && had.state === state && had.tries === tries) return;
    const ended = had?.who === who && had.kind === kind && had.tries === tries && had.state === HOLDING;
    const note = { who, nick: who.nick, muted: who.muted, kind, state, held, tries };
    this.friends.set(id, note);
    this.version++;
    if (ended && !who.muted && this.news.ok(id)) this.onNews?.(id, who, note);
  }

  /** `dt` runs on while the game is paused, so that a friend who asks is still answered. */
  tick(dt: number, mine: PromiseState | null): void {
    if ((this.lookIn -= dt) <= 0) {
      this.lookIn = LOOK_S;
      this.forgetLeavers();
    }
    if (!this.line.online()) return;
    if (this.asks > 0 && (this.askIn -= dt) <= 0) {
      const sent = this.line.sendCatchUp(ASK, []);
      if (sent) this.asks--;
      this.askIn = sent ? ASKS_AGAIN_S : AGAIN_S;
    }
    if (this.tellIn <= 0 || (this.tellIn -= dt) > 0) return;
    if (!mine) {
      this.urgent = false;
      if (this.told && !this.line.sendCatchUp(NONE, [])) this.tellIn = AGAIN_S;
      else this.told = false;
      return;
    }
    const data = [mine.kind, mine.state, Math.floor(mine.held), mine.tries];
    const sent = this.urgent ? this.line.send(TELL, data) : this.line.sendCatchUp(TELL, data);
    if (sent) {
      this.urgent = false;
      this.told = true;
    } else this.tellIn = AGAIN_S;
  }

  /** A number is given to the next arrival at once, so the player behind it is compared too. */
  private forgetLeavers(): void {
    for (const [id, n] of this.friends) {
      const here = this.line.person(id) === n.who;
      if (here && n.nick === n.who.nick && n.muted === n.who.muted) continue;
      if (here) [n.nick, n.muted] = [n.who.nick, n.who.muted];
      else this.friends.delete(id);
      this.version++;
    }
  }
}

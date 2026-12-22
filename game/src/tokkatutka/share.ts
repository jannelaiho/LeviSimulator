import type { Board } from "./board";
import { SELF, type Warning } from "./board";
import { encodeTold, LIFE_S } from "./wire";

const ANSWER_MIN_MS = 300;
const ANSWER_SPREAD_MS = 1500;

/** Asks for the others' warnings on coming in, and gives this player's own to those who ask. */
export class TokkaShare {
  private ask = false;
  private answerAt = 0;
  private toSend: Warning[] = [];
  private thanks: number[][] = [];

  constructor(
    private readonly board: Board,
    private readonly send: (op: "join" | "prog" | "done", data: number[]) => boolean,
    private readonly random: () => number = Math.random,
  ) {}

  welcome(resumed: boolean, now: number): void {
    if (!resumed) {
      this.board.forgetOthers();
      this.thanks.length = 0;
    }
    this.ask = true;
    this.answerAt = now + ANSWER_MIN_MS;
  }

  asked(now: number): void {
    this.answerAt ||= now + ANSWER_MIN_MS + this.random() * ANSWER_SPREAD_MS;
  }

  /** A warning the room could not take just now. */
  later(w: Warning): void {
    this.toSend.push(w);
  }

  thank(id: number, doubted: boolean): void {
    this.thanks.push([id, doubted ? 1 : 0]);
  }

  /** One message at a time, so a few warnings never use up what the room lets a player send. */
  tick(now: number): void {
    if (this.ask) {
      if (this.send("join", [])) this.ask = false;
      return;
    }
    if (this.answerAt && now >= this.answerAt) {
      this.answerAt = 0;
      this.toSend = this.board.all.filter((w) => w.from === SELF);
    }
    const w = this.toSend[0];
    if (!w) {
      if (this.thanks.length && this.send("done", this.thanks[0])) this.thanks.shift();
      return;
    }
    const ageS = LIFE_S - (w.until - now) / 1000;
    if (ageS >= LIFE_S || this.send("prog", encodeTold({ ...w, ageS }))) this.toSend.shift();
  }
}

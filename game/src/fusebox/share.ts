import { decodeAsk, decodeFixed, encodeAnswer, encodeFixed, isAnswer } from "./rules";

const ANSWER_MIN_MS = 300;
const ANSWER_SPREAD_MS = 1200;
const RETRY_MS = 1000;
// nobody can have fixed a cut this young (game minutes), so those who saw it start need not ask
const FRESH_MIN = 1;

export interface FixShareOptions {
  send(op: "done" | "join", data: (string | number)[]): boolean;
  online(): boolean;
  knows(id: string): boolean;
  heard(id: string, nick: string | null): void;
}

export class FixShare {
  private unsent = "";
  private asked = "";
  private answerId = "";
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(private o: FixShareOptions) {}

  fixed(id: string): void {
    this.unsent = id;
  }

  forgetFix(): void {
    this.unsent = "";
  }

  welcome(): void {
    this.asked = "";
  }

  tick(cut: { id: string; start: number } | null, time: number): void {
    if (this.unsent && this.o.send("done", encodeFixed(this.unsent))) this.unsent = "";
    if (!cut || cut.id === this.asked || !this.o.online()) return;
    if (time - cut.start < FRESH_MIN || this.o.knows(cut.id) || this.o.send("join", encodeFixed(cut.id))) this.asked = cut.id;
  }

  receive(op: string, data: unknown, nick: string, own: boolean): void {
    const fixedId = decodeFixed(op, data);
    if (fixedId) {
      if (fixedId === this.answerId) this.dropAnswer();
      this.o.heard(fixedId, isAnswer(data) ? null : nick);
      return;
    }
    const askedId = decodeAsk(op, data);
    if (!askedId || own || this.answerId || !this.o.knows(askedId)) return;
    this.answerId = askedId;
    this.answerIn(ANSWER_MIN_MS + Math.random() * ANSWER_SPREAD_MS);
  }

  dispose(): void {
    this.dropAnswer();
  }

  private answerIn(ms: number): void {
    this.timer = setTimeout(() => {
      if (!this.o.online() || this.o.send("done", encodeAnswer(this.answerId))) this.dropAnswer();
      else this.answerIn(RETRY_MS);
    }, ms);
  }

  private dropAnswer(): void {
    clearTimeout(this.timer);
    this.answerId = "";
  }
}

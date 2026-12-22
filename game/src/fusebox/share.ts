import { decodeAsk, decodeFixed, encodeAnswer, encodeFixed, isAnswer } from "./rules";

const ANSWER_MIN_MS = 300;
const ANSWER_SPREAD_MS = 1200;
const RETRY_MS = 1000;
// nobody can have fixed a cut this young (game minutes), so those who saw it start need not ask
const FRESH_MIN = 1;

export interface Fix {
  id: string;
  room: string;
}

export interface FixShareOptions {
  send(op: "done" | "join", data: (string | number)[]): boolean;
  online(): boolean;
  heard(id: string, nick: string | null): void;
}

export class FixShare {
  private heard: Fix = { id: "", room: "" };
  private room = "";
  private cutId = "";
  private unsent = "";
  private settled = "";
  private answerId = "";
  private timer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private o: FixShareOptions,
    public own: Fix = { id: "", room: "" },
  ) {}

  knows(id: string): boolean {
    return this.own.id === id || this.heard.id === id;
  }

  fix(id: string): void {
    this.own = { id, room: this.room };
    this.unsent = id;
  }

  forget(): void {
    this.own = { id: "", room: "" };
    this.unsent = "";
  }

  newTrip(): void {
    this.unsent = "";
  }

  welcome(room: string): void {
    this.dropAnswer();
    this.room = room;
    this.settled = "";
  }

  tick(cut: { id: string; start: number } | null, time: number): void {
    this.cutId = cut?.id ?? "";
    const online = this.o.online();
    // offline happenings have other ids than the room's, so a fix made offline means nothing to the others
    if (this.unsent && (!online || this.o.send("done", encodeFixed(this.unsent)))) this.unsent = "";
    if (!cut || !online || cut.id === this.settled) return;
    if (this.knows(cut.id)) this.answer(cut.id);
    else if (time - cut.start >= FRESH_MIN && !this.o.send("join", encodeFixed(cut.id))) return;
    this.settled = cut.id;
  }

  receive(op: string, data: unknown, nick: string, own: boolean): void {
    const fixedId = decodeFixed(op, data);
    if (fixedId) {
      if (fixedId === this.answerId) this.dropAnswer();
      if (fixedId !== this.cutId) return;
      const news = !this.knows(fixedId);
      this.heard = { id: fixedId, room: this.room };
      if (news) this.o.heard(fixedId, isAnswer(data) ? null : nick);
      return;
    }
    const askedId = decodeAsk(op, data);
    if (askedId && !own) this.answer(askedId);
  }

  dispose(): void {
    this.dropAnswer();
  }

  private knowsHere(id: string): boolean {
    return (this.own.id === id && this.own.room === this.room) || (this.heard.id === id && this.heard.room === this.room);
  }

  private answer(id: string): void {
    if (this.answerId || !this.knowsHere(id)) return;
    this.answerId = id;
    this.answerIn(ANSWER_MIN_MS + Math.random() * ANSWER_SPREAD_MS);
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

import type { QuestOp } from "../net/protocol";
import { decodePrizeDeer, encodePrizeDeer, type WireDeer } from "./wire";

/** Real seconds. Owners answer a visitor spread over this long, and never more often than the gap. */
const ANSWER_SPREAD = 2.5;
const ANSWER_GAP = 5;

export interface LinkIO {
  online(): boolean;
  self(): number;
  room(): string;
  present(id: number): boolean;
  send(op: QuestOp, data: (number | string)[]): boolean;
  random(): number;
}

/** Whose reindeer live at the farm: tells the room about mine and remembers what the others told. */
export class PrizeDeerLink {
  readonly others = new Map<number, WireDeer>();
  /** Goes up whenever `others` changes. */
  version = 0;
  private joined = "";
  private asked = false;
  private told = false;
  private owed = Infinity;
  private sentAt = -Infinity;

  constructor(private readonly io: LinkIO) {}

  hear(from: number, op: string, data: readonly unknown[], now: number): void {
    if (from === this.io.self()) return;
    if (op === "join") this.owe(now + this.io.random() * ANSWER_SPREAD);
    else if (op === "prog") {
      const d = decodePrizeDeer(data);
      if (!d) return;
      this.others.set(from, d);
      this.version++;
    } else if (op === "leave") this.forget((id) => id !== from);
  }

  /** My reindeer has a new name, or I play another character. */
  changed(now: number): void {
    this.owed = now;
  }

  tick(now: number, mine: WireDeer | null, atFarm: boolean): void {
    const { io } = this;
    if (!io.online()) {
      this.joined = "";
      this.forget(() => false);
      return;
    }
    const joined = `${io.room()}:${io.self()}`;
    if (joined !== this.joined) {
      this.joined = joined;
      this.asked = false;
      this.forget(() => false);
      this.owe(now + io.random() * ANSWER_SPREAD);
    }
    this.forget((id) => io.present(id));
    if (atFarm && !this.asked) this.asked = io.send("join", []);
    if (now < this.owed) return;
    if (mine ? !io.send("prog", encodePrizeDeer(mine)) : this.told && !io.send("leave", [])) return;
    this.owed = Infinity;
    this.told = mine !== null;
    if (mine) this.sentAt = now;
  }

  private owe(at: number): void {
    this.owed = Math.min(this.owed, Math.max(at, this.sentAt + ANSWER_GAP));
  }

  private forget(keep: (id: number) => boolean): void {
    for (const id of this.others.keys())
      if (!keep(id)) {
        this.others.delete(id);
        this.version++;
      }
  }
}

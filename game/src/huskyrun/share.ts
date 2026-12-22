import { HUSKY_QID, validHusky } from "./proto";

export const REPEAT_SECS = 8;
export const RETRY_SECS = 1;

/** The catcher keeps telling the room until the happening is over, so players who join late do not find the animal loose. */
export class CatchNews {
  private data: number[] | null = null;
  private until = 0;
  private sendIn = 0;

  tell(day: number, at: number, until: number): void {
    this.say([day, at], until);
  }

  say(data: number[], until: number): void {
    this.data = data;
    this.until = until;
    this.sendIn = 0;
  }

  outgoing(dt: number, now: number): number[] | null {
    if (!this.data) return null;
    if (now >= this.until) {
      this.data = null;
      return null;
    }
    this.sendIn -= dt;
    if (this.sendIn > 0) return null;
    this.sendIn = REPEAT_SECS;
    return this.data;
  }

  /** Somebody else has just told it, so not again for `secs`. */
  hush(secs: number): void {
    this.sendIn = Math.max(this.sendIn, secs);
  }

  clear(): void {
    this.data = null;
  }

  unsent(): void {
    this.sendIn = RETRY_SECS;
  }
}

export interface QuestNet {
  selfId: number;
  onQuest?: (id: number, nick: string, op: string, qid: string, data: unknown[]) => void;
}

export function listenForCatches(net: QuestNet, caught: (id: number, nick: string, day: number, centisecs: number) => void): () => void {
  const prev = net.onQuest;
  net.onQuest = (id, nick, op, qid, data) => {
    if (qid !== HUSKY_QID) return prev?.(id, nick, op, qid, data);
    if (id !== net.selfId && validHusky(op, data)) caught(id, nick, data[0] as number, data[1] as number);
  };
  return () => {
    net.onQuest = prev;
  };
}

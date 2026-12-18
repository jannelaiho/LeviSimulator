import type { Net } from "../net";
import { KNOCK_QID } from "../snowman/keep";

export { KNOCK_QID };
export const HOW_CODE = { full: 0, head: 1, bend: 2, collapse: 3 } as const;
export type HowName = keyof typeof HOW_CODE;
export const HOW_NAME: HowName[] = ["full", "head", "bend", "collapse"];

export const angOf = (dx: number, dz: number): number => Math.round(Math.atan2(dx, dz) * 1000);
export const dirOf = (a: number): [number, number] => [Math.sin(a / 1000), Math.cos(a / 1000)];

interface Pending {
  data: number[];
  until: number;
  key?: string;
}

export class KnockNet {
  private tok = 2;
  private tokT = 0;
  private queue: Pending[] = [];
  private knocks: number[] = [];
  readonly stats = { sent: 0, recv: 0, dropped: 0 };
  onMsg: ((id: number, d: number[]) => void) | null = null;

  constructor(private net: Net) {
    const prev = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid !== KNOCK_QID) return prev?.(id, nick, op, qid, data);
      if (id === net.selfId || !Array.isArray(data) || !data.every((v) => typeof v === "number")) return;
      this.stats.recv++;
      this.onMsg?.(id, data as number[]);
    };
  }

  get online(): boolean {
    return this.net.client.isOnline;
  }
  get selfId(): number {
    return this.net.selfId;
  }

  knock(id: number, dx: number, dz: number, speed: number, how: HowName): void {
    if (!this.online) return;
    this.knocks.push(id, angOf(dx, dz), Math.min(999, Math.round(speed * 10)) + HOW_CODE[how] * 1000);
    if (this.knocks.length > 30) this.knocks.splice(0, this.knocks.length - 30);
  }

  send(data: number[], key?: string, life = 6): void {
    if (!this.online) return;
    const until = performance.now() + life * 1000;
    if (key) {
      const q = this.queue.find((e) => e.key === key);
      if (q) {
        q.data = data;
        q.until = until;
        return;
      }
    }
    if (this.queue.length >= 16) {
      this.queue.shift();
      this.stats.dropped++;
    }
    this.queue.push({ data, until, key });
  }

  flush(): void {
    if (!this.online) {
      this.queue.length = 0;
      this.knocks.length = 0;
      return;
    }
    const t = performance.now();
    this.tok = Math.min(2, this.tok + ((t - (this.tokT || t)) / 1000) * 0.8);
    this.tokT = t;
    while (this.tok >= 1) {
      let data: number[] | null = null;
      if (this.knocks.length) data = [1, ...this.knocks.splice(0, 6)];
      else {
        while (this.queue.length && this.queue[0].until < t) {
          this.queue.shift();
          this.stats.dropped++;
        }
        const q = this.queue.shift();
        if (q) data = q.data;
      }
      if (!data) break;
      this.tok -= 1;
      if (this.net.sendQuest("mark", KNOCK_QID, data)) this.stats.sent++;
    }
  }
}

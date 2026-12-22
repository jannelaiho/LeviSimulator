import type { Net } from "../net";
import { KNOCK_QID } from "../snowman/keep";

export { KNOCK_QID };
export const HOW_CODE = { full: 0, head: 1, bend: 2, collapse: 3 } as const;
export type HowName = keyof typeof HOW_CODE;
export const HOW_NAME: HowName[] = ["full", "head", "bend", "collapse"];

export const angOf = (dx: number, dz: number): number => Math.round(Math.atan2(dx, dz) * 1000);
export const dirOf = (a: number): [number, number] => [Math.sin(a / 1000), Math.cos(a / 1000)];

const LIST_MS = 2000;
const RETRY_TOK = 0.7;
export const KEPT_LIFE_S = 60;

type Message = number[] | (() => number[] | null);

interface Pending {
  data: Message;
  until: number;
  key?: string;
}

export class KnockNet {
  private tok = 2;
  private tokT = 0;
  private queue: Pending[] = [];
  private knocks: number[] = [];
  private listUntil = 0;
  readonly stats = { sent: 0, recv: 0, dropped: 0 };
  onMsg: ((id: number, d: number[]) => void) | null = null;
  readonly onRejoin: ((sameRoom: boolean) => void)[] = [];
  private room = "";
  resumed = false;
  readonly onListed: (() => void)[] = [];
  readonly onEcho: ((d: number[]) => void)[] = [];

  constructor(private net: Net) {
    const prev = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid !== KNOCK_QID) return prev?.(id, nick, op, qid, data);
      if (!Array.isArray(data) || !data.every((v) => typeof v === "number")) return;
      if (id === net.selfId && !this.listing) {
        for (const f of this.onEcho) f(data as number[]);
        return;
      }
      this.stats.recv++;
      this.onMsg?.(id, data as number[]);
    };
    const prevWelcome = net.onWelcome;
    net.onWelcome = (room, resumed) => {
      prevWelcome?.(room, resumed);
      if (net.client.watch) return;
      this.queue.length = 0;
      this.knocks.length = 0;
      this.listUntil = performance.now() + LIST_MS;
      this.resumed = resumed;
      const same = room === this.room;
      this.room = room;
      for (const f of this.onRejoin) f(same);
    };
  }

  get online(): boolean {
    return this.net.client.isOnline;
  }
  // the room lists what it keeps right after the welcome; nothing is sent meanwhile, so own ids then are never echoes
  get listing(): boolean {
    return this.listUntil > 0;
  }
  get selfId(): number {
    return this.net.selfId;
  }

  knock(id: number, dx: number, dz: number, speed: number, how: HowName): void {
    if (!this.online) return;
    this.knocks.push(id, angOf(dx, dz), Math.min(999, Math.round(speed * 10)) + HOW_CODE[how] * 1000);
    if (this.knocks.length > 30) this.knocks.splice(0, this.knocks.length - 30);
  }

  send(data: Message, key?: string, life = 6): void {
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
      this.listUntil = 0;
      return;
    }
    const t = performance.now();
    if (this.listing) {
      if (t < this.listUntil) return;
      this.listUntil = 0;
      for (const f of this.onListed) f();
    }
    this.tok = Math.min(2, this.tok + ((t - (this.tokT || t)) / 1000) * 0.8);
    this.tokT = t;
    while (this.tok >= 1) {
      const n = Math.min(6, this.knocks.length);
      while (!n && this.queue.length && this.queue[0].until < t) {
        this.queue.shift();
        this.stats.dropped++;
      }
      const next = this.queue[0]?.data;
      const data = n ? [1, ...this.knocks.slice(0, n)] : typeof next === "function" ? next() : next;
      if (!data) {
        if (!next) break;
        this.queue.shift();
        continue;
      }
      if (!this.net.sendQuest("mark", KNOCK_QID, data)) {
        // refused when other features spent the shared quest budget: try again a little later
        this.tok = RETRY_TOK;
        break;
      }
      if (n) this.knocks.splice(0, n);
      else this.queue.shift();
      this.tok -= 1;
      this.stats.sent++;
    }
  }
}

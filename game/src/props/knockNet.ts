/**
 * Room relay for knocked props and built snowmen. No new message and no worker change: it rides the quest
 * relay (["q", "mark", "knock", ints]) whose generic check is validQuest (op in QUEST_OPS, <= 8 numbers); the server
 * echoes it to everyone (we drop our own). Server budget is 3/s burst 6 per player, shared with the snowball fight,
 * pee, quests…: we keep to 0.8/s burst 2 and queue the rest briefly (newest snowman pose per key replaces older).
 *
 * data[0] = type:
 *   1  prop knocks, up to two per message: [1, id, angMrad, sh, id, angMrad, sh]  sh = speed*10 (0..999) + how*1000
 *      how: 0 full, 1 head (snowman), 2 bend (sign / heater), 3 collapse (finish a beheaded snowman / bent post)
 *   2  my snowman stands / grew:  [2, sid, xCm, zCm, stage + decor*4 + (lean+50)*64, sizePct]
 *   3  a built snowman knocked:   [3, ownerId, sid, angMrad, sh]   sh = speed*10 + keep*1000 (keep 2 = beheaded, 0 = all)
 *   4  my snowman is gone:        [4, sid]
 *   5  strain on a heavy prop:    [5, id, impulse*10]  (two people shoving a bench: everyone adds the others' pushes)
 *   6  from the room (player -1): [6, ownerId, sid, roomSid]  the builder left; their snowman is now the room's
 *      (roomSid 0: it is gone). The room also sends 2 and 4 as player -1 for its own snowmen, and a knock on one is
 *      [3, -1, roomSid, …] (src/snowman/keep.ts SNOW_ROOM_ID).
 *   7–10 player-built snow forts (src/snowman/fortKeep.ts has their layout): 7 my fort stands / grew, 8 blocks
 *      knocked off one, 9 my fort is gone, 10 the room took it over. Clients from before forts ignore them.
 */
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

  /** per frame */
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

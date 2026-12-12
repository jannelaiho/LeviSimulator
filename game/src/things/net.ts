/**
 * Room relay for fed fires and lit grills, so a player at a laavu sees the fire another player fed and a lit grill
 * is lit for everyone. It rides the quest relay like the loot spots (no worker change; ["q", op, "fires", ints]):
 *
 *   mark [kind, idHash, minutesLeft]   kind 0 = a log was thrown on, 1 = the grill was lit; idHash = 23 bits of the
 *                                      heat source id's hash (every client registers the same ids)
 *   join [0]                           I just arrived: who has fires going?
 *
 * Only the lowest-id player present answers a join, after a short random delay, with a mark for each fire still
 * burning (at most MAX_ANSWER). The sender keeps to the shared client budget (Net.sendQuest), spaced by SEND_GAP_S.
 */
import type { Net } from "../net";
import type { SimState } from "../sim";
import { heatSources } from "../world/heat";
import { thingsOf } from "./sim";

export const FIRES_QID = "fires";
const MAX_ANSWER = 6;
const SEND_GAP_S = 0.5;
const SCAN_S = 1;

export const heatHash = (id: string): number => {
  let h = 2166136261;
  for (let i = 0; i < id.length; i++) h = Math.imul(h ^ id.charCodeAt(i), 16777619);
  return (h >>> 0) & 0x7fffff;
};

export class FiresNet {
  private queue: number[][] = [];
  private sendT = 0;
  private scanT = 0;
  private answerAt = 0;
  private wasOnline = false;
  /** expiry (s.time) of every fire we know of, local or received, so only a changed one is sent */
  private seen: Record<string, number> = {};

  constructor(
    private net: Net,
    private getState: () => SimState,
  ) {
    const prev = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid !== FIRES_QID) return prev?.(id, nick, op, qid, data);
      if (id === net.selfId || !Array.isArray(data) || !data.every((v) => Number.isInteger(v))) return;
      if (op === "mark") this.apply(data as number[]);
      else if (op === "join") {
        let low = net.selfId;
        for (const rid of net.remotes.map.keys()) if (rid !== id && rid < low) low = rid;
        if (low === net.selfId) this.answerAt = performance.now() + 400 + Math.random() * 900;
      }
    };
  }

  private apply(d: number[]): void {
    const [kind, hash, left] = d;
    if (kind !== 0 && kind !== 1) return;
    if (!(left > 0 && left <= 480)) return;
    const s = this.getState();
    const t = thingsOf(s);
    for (const h of heatSources()) {
      if (heatHash(h.id) !== hash) continue;
      const until = s.time + left;
      const book = kind ? t.lit : t.fed;
      if ((book[h.id] ?? 0) < until) book[h.id] = this.seen[`${kind}:${h.id}`] = until;
      return;
    }
  }

  private push(m: number[]): void {
    if (this.queue.length >= 12) this.queue.shift();
    this.queue.push(m);
  }

  private remaining(): number[][] {
    const s = this.getState();
    const t = thingsOf(s);
    const out: number[][] = [];
    for (const [kind, book] of [
      [0, t.fed],
      [1, t.lit],
    ] as const)
      for (const id in book) {
        const left = Math.round(book[id] - s.time);
        if (left > 0) out.push([kind, heatHash(id), left]);
      }
    return out;
  }

  update(dt: number): void {
    const online = this.net.client.isOnline;
    if (!online) {
      this.wasOnline = false;
      this.queue.length = 0;
      return;
    }
    const now = performance.now();
    if (!this.wasOnline) {
      this.wasOnline = true;
      this.push([-1]);
    }
    if (this.answerAt && now >= this.answerAt) {
      this.answerAt = 0;
      for (const m of this.remaining().slice(0, MAX_ANSWER)) this.push(m);
    }
    if ((this.scanT -= dt) <= 0) {
      this.scanT = SCAN_S;
      const s = this.getState();
      const t = thingsOf(s);
      for (const [kind, book] of [
        [0, t.fed],
        [1, t.lit],
      ] as const)
        for (const id in book) {
          const k = `${kind}:${id}`;
          if (book[id] > s.time && this.seen[k] !== book[id]) {
            this.seen[k] = book[id];
            this.push([kind, heatHash(id), Math.round(book[id] - s.time)]);
          }
        }
    }
    if ((this.sendT -= dt) <= 0 && this.queue.length) {
      const m = this.queue[0];
      const ok = m[0] < 0 ? this.net.sendQuest("join", FIRES_QID, [0]) : this.net.sendQuest("mark", FIRES_QID, m);
      if (ok) {
        this.queue.shift();
        this.sendT = SEND_GAP_S;
      }
    }
  }
}

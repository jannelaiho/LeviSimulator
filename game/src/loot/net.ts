/**
 * (loot) Room relay for taken loot spots. No new message and no worker change: it rides the quest relay
 * (["q", op, "loot", ints]; the room's generic validQuest: op in QUEST_OPS, <= 8 numbers within ±1e7) and the
 * server echoes it to everyone (we drop our own). One shared client budget (Net.sendQuest); on top of it we keep
 * to 0.5 msg/s, burst 2, and queue the rest for a while.
 *
 *   mark   [day, room, i0, i1, …i5]   I picked these spots up (they vanish for everyone)
 *   join   [day, room]                 I just arrived: who has today's list?
 *   roster [day, room, b0..b5]         spots taken today: 6 × 23-bit masks (bit k of b_j = spot j*23 + k)
 *   prog   [1, xCm, yCm, zCm]          a firecracker went off here (everyone near sees / hears it, their NPCs scatter)
 *   prog   [2, gid, code, xCm, yCm, zCm, extra]  a found thing lies on the ground (Q-dropped weapon: code = full weapon
 *                                       index, extra = durability; a pocket thing: code = 100 + POCKET_IDS index,
 *                                       extra = wallet owner); gid = the dropper's own id for it
 *   prog   [3, owner, gid]             that thing is gone (picked up by the sender, or tidied by its owner)
 *
 * `room` = 23 bits of the room name's hash, so a message from a stale room / day is ignored. Only the
 * lowest-id player present answers a join (after a short random delay), so a busy room sends one roster.
 */
import type { Net } from "../net";

export const LOOT_QID = "loot";
const BITS = 23;
const MASKS = 6;
/** spots the roster can carry */
export const ROSTER_SPOTS = BITS * MASKS;

export class LootNet {
  private tok = 2;
  private tokT = 0;
  private queue: { op: string; data: number[]; until: number }[] = [];
  private answerAt = 0;
  private answerDay = -1;
  private wasOnline = false;
  readonly stats = { sent: 0, recv: 0 };
  /** spots someone took (their id) */
  onTaken: ((day: number, room: number, idx: number[]) => void) | null = null;
  /** (loot) a relayed happening: firecracker / something on the ground / it's gone (data after the kind) */
  onEvent: ((from: number, kind: number, d: number[]) => void) | null = null;
  /** today's taken list for a roster answer */
  takenNow: ((day: number, room: number) => number[]) | null = null;

  constructor(private net: Net) {
    const prev = net.onQuest;
    net.onQuest = (id, nick, op, qid, data) => {
      if (qid !== LOOT_QID) return prev?.(id, nick, op, qid, data);
      if (id === net.selfId || !Array.isArray(data) || !data.every((v) => Number.isInteger(v))) return;
      this.stats.recv++;
      this.recv(id, op, data as number[]);
    };
  }

  get online(): boolean {
    return this.net.client.isOnline;
  }

  private recv(from: number, op: string, d: number[]): void {
    const [day, room] = d;
    if (op === "prog") return this.onEvent?.(from, d[0], d.slice(1));
    if (op === "mark")
      this.onTaken?.(
        day,
        room,
        d.slice(2).filter((i) => i >= 0 && i < 512),
      );
    else if (op === "roster") {
      const idx: number[] = [];
      for (let j = 0; j < MASKS; j++) {
        const m = d[2 + j] ?? 0;
        for (let k = 0; k < BITS; k++) if (m & (1 << k)) idx.push(j * BITS + k);
      }
      if (idx.length) this.onTaken?.(day, room, idx);
      if (this.answerDay === day) this.answerAt = 0; // somebody answered: no need
    } else if (op === "join") {
      // the lowest id in the room (not the asker) answers
      let low = this.net.selfId;
      for (const id of this.net.remotes.map.keys()) if (id !== from && id < low) low = id;
      if (low !== this.net.selfId) return;
      this.answerDay = day;
      this.answerRoom = room;
      this.answerAt = performance.now() + 400 + Math.random() * 900;
    }
  }
  private answerRoom = 0;

  private push(op: string, data: number[], life = 20): void {
    if (!this.online) return;
    if (this.queue.length >= 12) this.queue.shift();
    this.queue.push({ op, data, until: performance.now() + life * 1000 });
  }

  /** (loot) a happening others should see (kind 1..3, see above) */
  event(kind: number, data: number[]): void {
    this.push("prog", [kind, ...data].slice(0, 8), 8);
  }

  mark(day: number, room: number, idx: number[]): void {
    for (let k = 0; k < idx.length; k += 6) this.push("mark", [day, room, ...idx.slice(k, k + 6)]);
  }

  roster(day: number, room: number, idx: number[]): void {
    const m = new Array(MASKS).fill(0);
    let any = false;
    for (const i of idx) {
      if (i < 0 || i >= ROSTER_SPOTS) continue;
      m[Math.floor(i / BITS)] |= 1 << (i % BITS);
      any = true;
    }
    if (any) this.push("roster", [day, room, ...m]);
  }

  /** per frame: day / room of today's stock */
  flush(day: number, room: number): void {
    const on = this.online;
    if (on && !this.wasOnline) {
      // arrived (or reconnected): ask for today's list, and share what we have
      this.push("join", [day, room]);
      const mine = this.takenNow?.(day, room) ?? [];
      if (mine.length) this.roster(day, room, mine);
    }
    this.wasOnline = on;
    if (!on) {
      this.queue.length = 0;
      return;
    }
    const t = performance.now();
    if (this.answerAt && t > this.answerAt) {
      this.answerAt = 0;
      if (this.answerDay === day && this.answerRoom === room) this.roster(day, room, this.takenNow?.(day, room) ?? []);
    }
    this.tok = Math.min(2, this.tok + ((t - (this.tokT || t)) / 1000) * 0.5);
    this.tokT = t;
    while (this.tok >= 1 && this.queue.length) {
      while (this.queue.length && this.queue[0].until < t) this.queue.shift();
      const q = this.queue.shift();
      if (!q) break;
      if (!this.net.sendQuest(q.op, LOOT_QID, q.data)) {
        this.queue.unshift(q); // the shared budget is spent: try again next frame
        break;
      }
      this.tok -= 1;
      this.stats.sent++;
    }
  }
}

import type { QuestOp } from "../net/protocol";
import type { Net } from "../net";
import { HeardLimit, senderNear } from "../net/heard";

export const LOOT_QID = "loot";
const BITS = 23;
const MASKS = 6;
/** a message may wait a while in the sender's queue */
const NEAR_M = 250;
const ANSWER_MS = 20_000;
export const ROSTER_SPOTS = BITS * MASKS;

export class LootNet {
  private tok = 2;
  private tokT = 0;
  private queue: { op: QuestOp; data: number[]; until: number }[] = [];
  private answerAt = 0;
  private answerDay = -1;
  private wasOnline = false;
  private askedAt = -Infinity;
  private readonly marks = new HeardLimit(20, 60);
  readonly stats = { sent: 0, recv: 0 };
  onTaken: ((day: number, room: number, idx: number[]) => void) | null = null;
  onEvent: ((from: number, kind: number, d: number[]) => void) | null = null;
  spotAt: ((i: number) => { x: number; z: number } | undefined) | null = null;
  takenNow: ((day: number, room: number) => readonly number[]) | null = null;

  constructor(private net: Net) {
    net.listenQuest(LOOT_QID, (id, _nick, op, data) => {
      if (id === net.selfId || !Array.isArray(data) || !data.every((v) => Number.isInteger(v))) return;
      this.stats.recv++;
      this.recv(id, op, data as number[]);
    });
  }

  get online(): boolean {
    return this.net.client.isOnline;
  }

  private recv(from: number, op: string, d: number[]): void {
    const [day, room] = d;
    if (op === "prog") {
      if (d[0] === 1 && !this.near(from, { x: d[1] / 100, z: d[3] / 100 })) return;
      return this.onEvent?.(from, d[0], d.slice(1));
    }
    if (op === "mark") {
      const idx = d.slice(2).filter((i) => this.near(from, this.spotAt?.(i)));
      if (idx.length && this.marks.ok(from)) this.onTaken?.(day, room, idx);
    } else if (op === "roster") {
      if (performance.now() - this.askedAt > ANSWER_MS) return;
      const idx: number[] = [];
      for (let j = 0; j < MASKS; j++) {
        const m = d[2 + j] ?? 0;
        for (let k = 0; k < BITS; k++) if (m & (1 << k)) idx.push(j * BITS + k);
      }
      if (idx.length) this.onTaken?.(day, room, idx);
      if (this.answerDay === day) this.answerAt = 0;
    } else if (op === "join") {
      let low = this.net.selfId;
      for (const id of this.net.remotes.map.keys()) if (id !== from && id < low) low = id;
      if (low !== this.net.selfId) return;
      this.answerDay = day;
      this.answerRoom = room;
      this.answerAt = performance.now() + 400 + Math.random() * 900;
    }
  }
  private answerRoom = 0;

  near(from: number, at: { x: number; z: number } | undefined): boolean {
    return !!at && senderNear(this.net.remotes.map, from, at.x, at.z, NEAR_M);
  }

  private push(op: QuestOp, data: number[], life = 20): void {
    if (!this.online) return;
    if (this.queue.length >= 12) this.queue.shift();
    this.queue.push({ op, data, until: performance.now() + life * 1000 });
  }

  event(kind: number, data: number[]): void {
    this.push("prog", [kind, ...data].slice(0, 8), 8);
  }

  mark(day: number, room: number, idx: number[]): void {
    for (let k = 0; k < idx.length; k += 6) this.push("mark", [day, room, ...idx.slice(k, k + 6)]);
  }

  roster(day: number, room: number, idx: readonly number[]): void {
    const m = new Array(MASKS).fill(0);
    let any = false;
    for (const i of idx) {
      if (i < 0 || i >= ROSTER_SPOTS) continue;
      m[Math.floor(i / BITS)] |= 1 << (i % BITS);
      any = true;
    }
    if (any) this.push("roster", [day, room, ...m]);
  }

  flush(day: number, room: number): void {
    const on = this.online;
    if (on && !this.wasOnline) {
      this.push("join", [day, room]);
      this.askedAt = performance.now();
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
      const catchingUp = q.op === "join" || q.op === "roster";
      if (!(catchingUp ? this.net.sendCatchUp(q.op, LOOT_QID, q.data) : this.net.sendQuest(q.op, LOOT_QID, q.data))) {
        this.queue.unshift(q);
        break;
      }
      this.tok -= 1;
      this.stats.sent++;
    }
  }
}

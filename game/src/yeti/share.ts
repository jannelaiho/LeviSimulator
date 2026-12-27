import type { QuestOp } from "../net/protocol";
import type { YetiState } from "./rules";

export const YETI_QID = "yeti";
export const STATES: readonly YetiState[] = ["wander", "curious", "wave", "leave", "bolt"];

export interface Lair {
  x: number;
  z: number;
  off: number;
  left: number;
  lurking: boolean;
}
export interface Pose {
  x: number;
  z: number;
  yaw: number;
  state: YetiState;
  v: number;
}

const BEAT_LURK_S = 4;
const BEAT_OUT_S = 6;
const POSE_S = 1;
const POSE_FAR_S = 5;
const WATCH_R = 400;
const HAND_S = 3;
export const REFUSED_S = 60;
export const SILENT_S = 12;
export const HANDOFF_M = 15;
export const HEIR_R = 200;
const DONE_TRY_S = 10;
/** two players can take over the same event at once; for this long after it, either may end it for both */
const RIVAL_S = 30;
const LEFT_MAX = 3600;

const TAU = Math.PI * 2;
const wrap = (a: number): number => ((a % TAU) + TAU) % TAU;
const cm = (m: number): number => Math.round(m * 100);
const ints = (d: unknown, n: number): number[] | null =>
  Array.isArray(d) && d.length >= n && d.slice(0, n).every((v) => typeof v === "number" && Number.isInteger(v)) ? (d.slice(0, n) as number[]) : null;

export const encodeOpen = (ev: number, l: Lair): number[] => [
  ev,
  cm(l.x),
  cm(l.z),
  Math.round(wrap(l.off) * 1000),
  Math.max(0, Math.round(l.left)),
  l.lurking ? 1 : 0,
];

export function decodeOpen(d: unknown): { ev: number; lair: Lair } | null {
  const v = ints(d, 6);
  if (!v || v[0] <= 0) return null;
  return { ev: v[0], lair: { x: v[1] / 100, z: v[2] / 100, off: v[3] / 1000, left: Math.max(0, Math.min(LEFT_MAX, v[4])), lurking: (v[5] & 1) === 1 } };
}

export const encodePose = (ev: number, p: Pose): number[] => [
  ev,
  cm(p.x),
  cm(p.z),
  Math.round(wrap(p.yaw) * 1000),
  Math.max(0, STATES.indexOf(p.state)),
  Math.max(0, cm(p.v)),
];

export function decodePose(d: unknown): { ev: number; pose: Pose } | null {
  const v = ints(d, 6);
  if (!v || v[0] <= 0 || v[4] < 0 || v[4] >= STATES.length) return null;
  return { ev: v[0], pose: { x: v[1] / 100, z: v[2] / 100, yaw: v[3] / 1000, state: STATES[v[4]], v: Math.min(20, Math.max(0, v[5] / 100)) } };
}

export interface ShareIO {
  self(): number;
  send(op: QuestOp, data: number[]): boolean;
  present(id: number): boolean;
  /** nobody else is in the room, so there is nobody to tell */
  alone(): boolean;
}

export interface ShareHost {
  lair(): Lair | null;
  pose(): Pose | null;
  adopt(l: Lair, fresh: boolean): void;
  show(p: Pose): void;
  drop(over: boolean): void;
  setMirror(on: boolean): void;
  mirroring(): boolean;
  epoch(): number;
}

export type Role = "idle" | "owner" | "mirror";

export class YetiShare {
  role: Role = "idle";
  ev = 0;
  owner = 0;
  readonly stats = { sent: 0, recv: 0, passes: 0, claims: 0 };
  private heard = 0;
  private tookAt = Number.NEGATIVE_INFINITY;
  private tickedAt = Number.NEGATIVE_INFINITY;
  /** who handed the event on, until the heir speaks: one who never does leaves it with them */
  private passer = 0;
  private beatAt = 0;
  private poseAt = Number.NEGATIVE_INFINITY;
  private sentState = "";
  private sentLurk: boolean | null = null;
  private epoch = -1;
  private handTo = 0;
  private handUntil = 0;
  private readonly refused = new Map<number, number>();
  private doneEv = 0;
  /** the last few events that ended, so a message that crossed their "done" does not bring them back */
  private readonly over = [0, 0, 0, 0];
  private overAt = 0;
  private doneUntil = 0;

  constructor(
    private io: ShareIO,
    private host: ShareHost,
    private rnd: () => number = Math.random,
  ) {}

  tick(now: number, mine: number, heir: { id: number; d: number } | null): void {
    const self = this.io.self();
    // the words of those who took over while the page slept may only come after its first frame
    if (this.role === "owner" && now - this.tickedAt > SILENT_S) this.tookAt = now;
    this.tickedAt = now;
    if (this.doneEv) {
      if (now > this.doneUntil || this.io.alone() || this.io.send("done", [this.doneEv])) this.doneEv = 0;
    }
    if (this.role === "mirror" && !this.host.mirroring()) {
      this.role = "idle";
      this.ev = 0;
    }
    if (this.role === "mirror") {
      if (!self || now - this.heard > SILENT_S || !this.io.present(this.owner)) this.claim(now);
      else return;
    }
    const l = this.host.lair();
    if (!l) {
      if (this.role === "owner" && this.ev) this.ended(this.ev, now, !!self);
      this.role = "idle";
      this.ev = 0;
      return;
    }
    if (this.role === "idle") {
      this.role = "owner";
      this.ev = 1 + Math.floor(this.rnd() * 9_999_998);
      this.epoch = this.host.epoch();
      this.handTo = 0;
      this.resend();
    }
    if (this.epoch !== this.host.epoch()) {
      this.epoch = this.host.epoch();
      this.ev = 1 + Math.floor(this.rnd() * 9_999_998);
      this.handTo = 0;
      this.resend();
    }
    this.owner = self;
    if (!self || this.io.alone()) return;
    if (this.handTo) {
      // the creature keeps running here, unseen by the room, until the heir answers; one who never does is skipped for a while
      if (now < this.handUntil) return;
      this.refused.set(this.handTo, now + REFUSED_S);
      this.handTo = 0;
      this.resend();
    }
    if (heir && heir.d < HEIR_R && heir.d + HANDOFF_M < mine && !(now < (this.refused.get(heir.id) ?? 0))) {
      if (this.io.send("pass", [this.ev, heir.id])) {
        this.stats.sent++;
        this.stats.passes++;
        this.handTo = heir.id;
        this.handUntil = now + HAND_S;
      }
      return;
    }
    // the pose first: each message stands alone, so a nearly spent relay budget still moves the copies
    const p = this.host.pose();
    if (p && (p.state !== this.sentState || now - this.poseAt >= (heir && heir.d < WATCH_R ? POSE_S : POSE_FAR_S))) {
      if (this.io.send("prog", encodePose(this.ev, p))) {
        this.stats.sent++;
        this.poseAt = now;
        this.sentState = p.state;
      }
    }
    if (!p !== this.sentLurk || now >= this.beatAt) {
      if (this.io.send("open", encodeOpen(this.ev, l))) {
        this.stats.sent++;
        this.beatAt = now + (p ? BEAT_OUT_S : BEAT_LURK_S);
        this.sentLurk = !p;
      }
    }
  }

  onMsg(from: number, op: string, data: unknown, now: number): void {
    const self = this.io.self();
    if (from <= 0 || from === self) return;
    this.stats.recv++;
    if (op === "done") {
      const v = ints(data, 1);
      if (v && v[0] === this.ev && this.role !== "idle") {
        if (!this.decides(from, now)) return;
        // An heir tells the room too: a player who heard its first word before the passer's "done" would keep the event.
        if (this.role === "owner") this.ended(this.ev, now, true);
        this.end();
      } else if (v && v[0] !== this.ev) this.forget(v[0]);
      return;
    }
    if (op === "pass") {
      const v = ints(data, 2);
      if (!v || v[0] !== this.ev || this.role !== "mirror" || !this.decides(from, now)) return;
      if (v[1] === self) {
        this.role = "owner";
        this.owner = self;
        this.tookAt = now;
        this.epoch = this.host.epoch();
        this.host.setMirror(false);
        this.resend();
      } else {
        this.passer = from;
        this.owner = v[1];
        this.heard = now;
      }
      return;
    }
    const open = op === "open" ? decodeOpen(data) : null;
    const prog = op === "prog" ? decodePose(data) : null;
    const ev = open?.ev ?? prog?.ev;
    if (!ev) return;
    // a late word about an event that is over (it crossed the "done") must not start it again
    if (this.isOver(ev)) return;
    if (ev !== this.ev) {
      // another event in the room: the lower player id keeps theirs, so every screen settles on one creature
      if (this.role === "owner") {
        if (from > self) {
          this.beatAt = 0;
          return;
        }
        this.host.drop(false);
      } else if (this.role === "mirror" && from > this.owner) return;
      if (!open) return;
      this.role = "mirror";
      this.ev = ev;
      this.owner = from;
      this.passer = 0;
      this.heard = now;
      this.host.setMirror(true);
      this.host.adopt(open.lair, true);
      return;
    }
    if (this.role === "owner") {
      // the heir answers a handover with its first word as owner; otherwise two of us claim the same event
      if (from !== this.handTo && from > self) {
        this.beatAt = 0;
        return;
      }
      this.role = "mirror";
      this.handTo = 0;
      this.host.setMirror(true);
    }
    if (this.role === "mirror" && from > this.owner && !this.decides(from, now)) return;
    this.owner = from;
    this.passer = 0;
    this.heard = now;
    if (open) this.host.adopt(open.lair, false);
    if (prog) this.host.show(prog.pose);
  }

  /** The owner, their heir, or anybody once the owner is gone or their tab sleeps: only they hand the event on or end it. */
  private decides(from: number, now: number): boolean {
    if (this.role === "owner") return from === this.handTo || now - this.tookAt < RIVAL_S || now - this.tickedAt > SILENT_S;
    return from === this.owner || from === this.passer || !this.io.present(this.owner) || now - this.heard > SILENT_S;
  }

  private claim(now: number): void {
    this.tookAt = now;
    this.stats.claims++;
    this.handTo = 0;
    this.role = "owner";
    this.owner = this.io.self();
    this.epoch = this.host.epoch();
    this.host.setMirror(false);
    this.resend();
  }

  private ended(ev: number, now: number, tell: boolean): void {
    this.forget(ev);
    if (!tell) return;
    this.doneEv = ev;
    this.doneUntil = now + DONE_TRY_S;
  }

  private forget(ev: number): void {
    this.over[this.overAt] = ev;
    this.overAt = (this.overAt + 1) % this.over.length;
  }

  private isOver(ev: number): boolean {
    for (let i = 0; i < this.over.length; i++) if (this.over[i] === ev) return true;
    return false;
  }

  private end(): void {
    this.forget(this.ev);
    this.role = "idle";
    this.ev = 0;
    this.owner = 0;
    this.host.drop(true);
  }

  private resend(): void {
    this.beatAt = 0;
    this.poseAt = Number.NEGATIVE_INFINITY;
    this.sentState = "";
    this.sentLurk = null;
  }
}

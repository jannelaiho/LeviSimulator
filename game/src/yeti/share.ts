/**
 * One Yeti for the whole room: the same rumour, the same search circle and the same creature at the same time for
 * everyone. Plain numbers, no three.js, so a Node test can run it.
 *
 * One player owns the event and runs the creature (rules.ts) on their own screen; everyone else draws a copy from what
 * the owner sends. The owner is whoever heard the rumour first. It hands the creature to a player who is clearly
 * nearer, so the player it is curious about is the one whose moves it reacts to; the owner keeps running it until the
 * heir answers as owner, and skips a player who does not (an older client). When the owner leaves or falls
 * silent, the others take it over from their copy; two claims on one room settle on the lower player id.
 *
 * It rides the room's quest relay (["q", op, "yeti", ints], validQuest), so the worker needs no change and clients
 * that do not know "yeti" ignore it and keep their own private Yeti:
 *   open [ev, lairXcm, lairZcm, offMrad, leftS, bits]   the event: where it waits, the circle's offset, seconds the
 *                                                        rumour still runs, bit 1 = waiting hidden at its lair
 *   prog [ev, xCm, zCm, yawMrad, state, vCm]            where it is and what it is doing while it is out (each second
 *                                                        while another player is near it, and on every change)
 *   pass [ev, newOwner]                                  the sender hands the event to that player
 *   done [ev]                                            it is over for everyone
 * `ev` is a random event number; it tells one sighting from the next.
 */
import type { YetiState } from "./rules";

export const YETI_QID = "yeti";
export const STATES: readonly YetiState[] = ["wander", "curious", "wave", "leave", "bolt"];

/** What the room knows about the event: where the creature waits, the circle's offset and the rumour's time left. */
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

/** what the owner resends while the creature waits hidden, and while it is out */
const BEAT_LURK_S = 4;
const BEAT_OUT_S = 6;
const POSE_S = 1;
/** the pose is sent this often while no other player outdoors is within WATCH_R of the creature */
const POSE_FAR_S = 5;
const WATCH_R = 400;
/** a handover the heir has not answered in HAND_S is called off, and that player is not offered it again for REFUSED_S */
const HAND_S = 3;
export const REFUSED_S = 60;
/** a copy whose owner has said nothing for this long takes the event over */
export const SILENT_S = 12;
/** another player takes the creature over once they are this much nearer to it than the owner, and within HEIR_R of it */
export const HANDOFF_M = 15;
export const HEIR_R = 200;
/** how long an owner keeps trying to send "done" when the relay is busy */
const DONE_TRY_S = 10;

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
  return { ev: v[0], lair: { x: v[1] / 100, z: v[2] / 100, off: v[3] / 1000, left: Math.max(0, v[4]), lurking: (v[5] & 1) === 1 } };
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

/** The room as the share sees it. */
export interface ShareIO {
  /** my player id; 0 while offline */
  self(): number;
  /** false when the relay is busy or offline: the share tries again next frame */
  send(op: string, data: number[]): boolean;
  /** that player is still in the room */
  present(id: number): boolean;
  /** nobody else is in the room, so there is nobody to tell */
  alone(): boolean;
}

/** The creature itself (YetiGlue). */
export interface ShareHost {
  /** the event going on here, or null */
  lair(): Lair | null;
  /** where it is while it is out, null while it waits hidden */
  pose(): Pose | null;
  /** draw the room's event; `fresh` the first time this event is heard of */
  adopt(l: Lair, fresh: boolean): void;
  show(p: Pose): void;
  /** the room's event is over (`over`), or lost to another one that replaces it */
  drop(over: boolean): void;
  /** true: draw a copy of someone else's creature; false: run it here */
  setMirror(on: boolean): void;
  mirroring(): boolean;
  /** goes up each time a new creature is started here */
  epoch(): number;
}

export type Role = "idle" | "owner" | "mirror";

export class YetiShare {
  role: Role = "idle";
  ev = 0;
  owner = 0;
  readonly stats = { sent: 0, recv: 0, passes: 0, claims: 0 };
  private heard = 0;
  private beatAt = 0;
  /** when the pose was last sent */
  private poseAt = Number.NEGATIVE_INFINITY;
  private sentState = "";
  private sentLurk: boolean | null = null;
  private epoch = -1;
  /** a handover waiting for the heir's first word, and players who did not answer one */
  private handTo = 0;
  private handUntil = 0;
  /** who handed us the event we own, so their "done" still counts */
  private passedBy = 0;
  /** we took the event over from a copy (not handed it), so another claimant of it may end it before they hear us */
  private claimed = false;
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

  /**
   * Once a frame, before the creature moves. `now` seconds. `mine` = my distance to it (Infinity when I cannot meet
   * it, e.g. indoors); `heir` = the nearest other player outdoors and their distance to it.
   */
  tick(now: number, mine: number, heir: { id: number; d: number } | null): void {
    const self = this.io.self();
    if (this.doneEv) {
      if (now > this.doneUntil || this.io.alone() || this.io.send("done", [this.doneEv])) this.doneEv = 0;
    }
    // the creature was started or cleared here on its own (a debug call): that is a local event again
    if (this.role === "mirror" && !this.host.mirroring()) {
      this.role = "idle";
      this.ev = 0;
    }
    if (this.role === "mirror") {
      if (!self || now - this.heard > SILENT_S || !this.io.present(this.owner)) this.claim();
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
      this.claimed = false;
      this.ev = 1 + Math.floor(this.rnd() * 9_999_998);
      this.epoch = this.host.epoch();
      this.handTo = 0;
      this.resend();
    }
    if (this.epoch !== this.host.epoch()) {
      // a new creature replaced the last one here at once (a debug call): the room hears of it as a new event
      this.epoch = this.host.epoch();
      this.ev = 1 + Math.floor(this.rnd() * 9_999_998);
      this.claimed = false;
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
        this.claimed = false;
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

  /** A relayed "yeti" quest message (our own echo included). */
  onMsg(from: number, op: string, data: unknown, now: number): void {
    const self = this.io.self();
    if (from <= 0 || from === self) return;
    this.stats.recv++;
    if (op === "done") {
      const v = ints(data, 1);
      // the player who just handed it to us may have ended it before our first word reached them (they went indoors);
      // likewise a rival claimant, who ended it before it heard that we claimed it too
      if (v && v[0] === this.ev && (this.role === "mirror" || (this.role === "owner" && (from === this.passedBy || this.claimed)))) {
        // an heir tells the room too: a player who heard its first word before the passer's "done" would keep the event
        if (this.role === "owner") this.ended(this.ev, now, true);
        this.end();
      } else if (v && v[0] !== this.ev) this.forget(v[0]);
      return;
    }
    if (op === "pass") {
      const v = ints(data, 2);
      if (!v || v[0] !== this.ev || this.role !== "mirror") return;
      if (v[1] === self) {
        this.passedBy = from;
        this.claimed = false;
        this.role = "owner";
        this.owner = self;
        this.epoch = this.host.epoch();
        this.host.setMirror(false);
        this.resend();
      } else {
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
      // its pose cannot be drawn before we know the event; the owner's next "open" comes within seconds
      if (!open) return;
      this.role = "mirror";
      this.ev = ev;
      this.owner = from;
      this.heard = now;
      this.host.setMirror(true);
      this.host.adopt(open.lair, true);
      return;
    }
    if (this.role === "owner") {
      // the heir answering a handover with its first word as owner; otherwise two of us claimed the same event
      // (the owner left and we both took over)
      if (from !== this.handTo && from > self) {
        this.beatAt = 0;
        return;
      }
      this.role = "mirror";
      this.claimed = false;
      this.handTo = 0;
      this.host.setMirror(true);
    }
    this.owner = from;
    this.heard = now;
    if (open) this.host.adopt(open.lair, false);
    if (prog) this.host.show(prog.pose);
  }

  private claim(): void {
    this.stats.claims++;
    this.passedBy = 0;
    this.claimed = true;
    this.handTo = 0;
    this.role = "owner";
    this.owner = this.io.self();
    this.epoch = this.host.epoch();
    this.host.setMirror(false);
    this.resend();
  }

  /** The event is over: remember it, and (when `tell`) send "done" until the relay takes it. */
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

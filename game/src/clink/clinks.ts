import type { ArmAt } from "../hands/timing";
import { CLINK_AT } from "../hands/timing";
import { HeardLimit } from "../net/heard";
import { F } from "../net/protocol";
import { PRIORITY, aimAt, registerAction } from "../player/actions";
import type { SimState } from "../sim";
import { escapeHtml } from "../ui/escapeHtml.ts";
import { CLINK_RANGE_M, clinkPeer } from "./proto";
import { Raises } from "./raises";
import { GLASS_R, reachFor, shoulderHeight, type Build } from "./reach";

interface Seen {
  x: number;
  y: number;
  z: number;
  interior?: string;
  mode: string;
  flags: number;
}
interface Friend {
  id: number;
  nick: string;
  muted?: boolean;
  cur: Seen | null;
  look: Build;
}

export interface ClinkDeps {
  selfId(): number;
  friends(): ReadonlyMap<number, Friend>;
  send(peer: number): boolean;
  listen(heard: (id: number, nick: string, op: string, data: readonly unknown[]) => void): () => void;
  getState(): SimState;
  build(): Build;
  /** A drink bought in this room is still in the hand. */
  cupIndoors(): boolean;
  handsFree(): boolean;
  move(id: number, kind: "raise" | "clink", face: number, key: string, hold: ArmAt, to: ArmAt | null): void;
  sound(x: number, y: number, z: number, indoors: boolean): void;
}

interface Spot extends Build {
  x: number;
  y: number;
  z: number;
  room: string;
}

interface Near {
  id: number;
  nick: string;
  x: number;
  z: number;
}

const HOLD_AHEAD_M = 0.38;
const HOLD_RIGHT_M = 0.09;
const HOLD_ABOVE_M = 0.03;
const MEET_BELOW_M = 0.13;
const STEP_MAX_M = 0.3;
const SEEN_APART_M = 4;
const FACING = 0.4;
const WALK_MAX = 2.5;
/** A page that drew nothing for a while must not play what it missed. */
const SOUND_LATE_S = 1;
const SOUNDS_MAX = 4;
/** Until the server sends my own raise back, a second tap must not send another. */
const SENT_S = 1;

const onOwnFeet = (s: SimState): boolean =>
  s.interior ? s.interior.seat < 0 : s.player.mode === "walk" && !s.player.bench && Math.abs(s.player.speed) < WALK_MAX;

const newArm = (): ArmAt => ({ sh: 0, el: 0, out: 0, tw: 0, lean: 0 });
const now = (): number => performance.now() / 1000;
const faceTo = (a: Spot, b: Spot): number => (Math.hypot(b.x - a.x, b.z - a.z) < 0.05 ? NaN : Math.atan2(-(b.x - a.x), -(b.z - a.z)));

function holdArm(a: Spot): ArmAt {
  const arm = newArm();
  reachFor(arm, a, HOLD_AHEAD_M * a.scale, HOLD_RIGHT_M * a.scale, shoulderHeight(a) + HOLD_ABOVE_M * a.scale);
  return arm;
}

export class Clinks {
  readonly raises = new Raises();
  clinks = 0;
  private readonly limit = new HeardLimit(12, 10);
  private sentAt = Number.NEGATIVE_INFINITY;
  private readonly sounds: { at: number; x: number; y: number; z: number; indoors: boolean }[] = [];
  private readonly found: Near = { id: 0, nick: "", x: 0, z: 0 };
  private readonly stops: (() => void)[];
  private pruneT = 0;

  constructor(private d: ClinkDeps) {
    const answer = { label: (s: SimState) => this.label(s, true), run: (s: SimState) => this.run(s) };
    this.stops = [
      d.listen((id, _nick, op, data) => this.heard(id, op, data)),
      // A raised glass waits seconds: answering it goes before the seats and the counter, as taking a gift does.
      registerAction({ id: "clink:answer", priority: PRIORITY.seat + 1, where: "outdoors", ...answer }),
      registerAction({ id: "clink:answer:in", priority: PRIORITY.interior + 23, where: "indoors", ...answer }),
      registerAction({
        id: "clink:raise",
        standing: true,
        priority: PRIORITY.talk - 3,
        where: "both",
        focus: "mobile",
        label: (s) => this.label(s, false),
        run: (s) => this.run(s),
        unfinished: () => this.raises.raisedTo(d.selfId(), now()) !== 0,
        aim: (s) => {
          const n = this.offer(s);
          const me = s.interior ?? s.player;
          return n ? aimAt(me.x, me.z, me.yaw, n.x, n.z) : 0;
        },
        at: (s) => {
          const n = this.offer(s);
          return n ? { x: n.x, z: n.z } : null;
        },
      }),
    ];
  }

  private holdsDrink(s: SimState): boolean {
    // Friends are told only that the hand holds something, and see a glass in it.
    return !!s.carry?.hand || (!!s.interior && this.d.cupIndoors());
  }

  private nearest(s: SimState): Near | null {
    if (!onOwnFeet(s)) return null;
    const me = s.interior ?? s.player;
    const room = s.interior?.id ?? "";
    const self = this.d.selfId();
    const t = now();
    const found = this.found;
    let bd = Infinity;
    for (const r of this.d.friends().values()) {
      const c = r.cur;
      if (r.muted || !c || (c.interior ?? "") !== room || !(c.flags & F.cup) || c.flags & F.seated) continue;
      if (c.mode !== "walk" && c.mode !== "inside") continue;
      const dist = Math.hypot(c.x - me.x, c.z - me.z);
      if (dist > CLINK_RANGE_M || (!s.interior && Math.abs(c.y - s.player.y) > STEP_MAX_M)) continue;
      const asks = this.raises.raisedTo(r.id, t) === self;
      if (!asks && aimAt(me.x, me.z, me.yaw, c.x, c.z) < FACING) continue;
      const score = asks ? dist - CLINK_RANGE_M : dist;
      if (score < bd) {
        bd = score;
        found.id = r.id;
        found.nick = r.nick;
        found.x = c.x;
        found.z = c.z;
      }
    }
    return bd < Infinity ? found : null;
  }

  /** The friend a tap of E would clink with. */
  offer(s: SimState): Near | null {
    const t = now();
    if (t - this.sentAt < SENT_S || this.raises.raisedTo(this.d.selfId(), t) || !this.holdsDrink(s) || !this.d.handsFree()) return null;
    return this.nearest(s);
  }

  label(s: SimState, answer: boolean): string | null {
    const n = this.offer(s);
    return n && (this.raises.raisedTo(n.id, now()) === this.d.selfId()) === answer ? `Clink glasses with ${escapeHtml(n.nick)}` : null;
  }

  run(s: SimState): boolean {
    const n = this.offer(s);
    if (!n || !this.d.send(n.id)) return false;
    this.sentAt = now();
    return true;
  }

  private spot(s: SimState, id: number): Spot | null {
    if (id === this.d.selfId()) {
      const me = s.interior ?? s.player;
      const { scale, bulk } = this.d.build();
      return { x: me.x, y: s.interior ? 0 : s.player.y, z: me.z, room: s.interior?.id ?? "", scale, bulk };
    }
    const r = this.d.friends().get(id);
    const c = r?.cur;
    return r && c ? { x: c.x, y: c.interior ? 0 : c.y, z: c.z, room: c.interior ?? "", scale: r.look.scale, bulk: r.look.bulk } : null;
  }

  private heard(id: number, op: string, data: readonly unknown[]): void {
    const peer = clinkPeer(op, data, id);
    if (!peer || this.d.friends().get(id)?.muted || !this.limit.ok(id)) return;
    const s = this.d.getState();
    const a = this.spot(s, id);
    const b = this.spot(s, peer);
    // Only a pair seen apart is refused: one of them out of sight may well stand beside the other.
    if (a && b && (a.room !== b.room || Math.hypot(b.x - a.x, b.z - a.z) > SEEN_APART_M)) return;
    const t = now();
    const answers = this.raises.heard(id, peer, t);
    if (!a) return;
    const key = `clink:${id}:${peer}`;
    if (!answers || !b) return this.d.move(id, "raise", b ? faceTo(a, b) : NaN, key, holdArm(a), null);
    const dist = Math.hypot(b.x - a.x, b.z - a.z);
    const meet = (a.y + shoulderHeight(a) + b.y + shoulderHeight(b)) / 2 - MEET_BELOW_M;
    for (const [who, me, other] of [
      [id, a, b],
      [peer, b, a],
    ] as const) {
      const to = newArm();
      reachFor(to, me, dist / 2 - GLASS_R, 0, meet - me.y);
      this.d.move(who, "clink", faceTo(me, other), key, holdArm(me), to);
    }
    this.clinks++;
    const mine = s.interior?.id ?? "";
    if (a.room === mine && this.sounds.length < SOUNDS_MAX && !this.d.friends().get(peer)?.muted)
      this.sounds.push({ at: t + CLINK_AT, x: (a.x + b.x) / 2, y: meet, z: (a.z + b.z) / 2, indoors: !!mine });
  }

  update(dt: number): void {
    const sounds = this.sounds;
    if (sounds.length) {
      const t = now();
      for (let i = sounds.length - 1; i >= 0; i--) {
        const c = sounds[i];
        if (t < c.at) continue;
        sounds.splice(i, 1);
        if (t - c.at <= SOUND_LATE_S) this.d.sound(c.x, c.y, c.z, c.indoors);
      }
    }
    this.pruneT -= dt;
    if (this.pruneT <= 0) {
      this.pruneT = 5;
      const self = this.d.selfId();
      const friends = this.d.friends();
      this.raises.prune(now(), (id) => id === self || friends.has(id));
    }
  }

  dispose(): void {
    for (const stop of this.stops) stop();
  }
}

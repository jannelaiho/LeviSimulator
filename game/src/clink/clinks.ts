import type { ArmAt } from "../hands/timing";
import { CLINK_AT, TWIST_MAX } from "../hands/timing";
import { clamp } from "../math.ts";
import { HeardLimit } from "../net/heard";
import { F } from "../net/protocol";
import { PRIORITY, aimAt, registerAction } from "../player/actions";
import type { SimState } from "../sim";
import { deed } from "../sim/deeds";
import { escapeHtml } from "../ui/escapeHtml.ts";
import { CLINK_RANGE_M, clinkPeer } from "./proto";
import { Raises } from "./raises";
import { GLASS_R, reachFor, shoulderHeight, type Build } from "./reach";

declare module "../sim/deeds" {
  interface Deeds {
    clink: true;
  }
}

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

export interface Sitting {
  x: number;
  y: number;
  z: number;
  yaw: number;
  crouch: number;
  pitch: number;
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
  /** False for a seat nobody clinks from, and until they have settled on it. The player has `selfId`. */
  seat(id: number, out: Sitting): boolean;
  /** Indoors: E on the player's seat would only get up. */
  seatIdle(s: SimState): boolean;
  move(id: number, kind: "raise" | "clink", face: number, key: string, hold: ArmAt, to: ArmAt | null): void;
  sound(x: number, y: number, z: number, indoors: boolean): void;
}

interface Spot extends Build {
  x: number;
  y: number;
  z: number;
  room: string;
  sits: boolean;
  known: boolean;
  yaw: number;
}

interface Met {
  sig: number[];
  since: number;
  solved: boolean;
  ok: boolean;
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
/** Higher over a table, where a candle stands in the middle. */
const MEET_BELOW_SEATED_M = 0.07;
const STEP_MAX_M = 0.3;
const SEEN_APART_M = 4;
const FACING = 0.4;
const WALK_MAX = 2.5;
/** A page that drew nothing for a while must not play what it missed. */
const SOUND_LATE_S = 1;
const SOUNDS_MAX = 4;
/** Until the server sends my own raise back, a second tap must not send another. */
const SENT_S = 1;
const MEETS_M = 0.015;
const SEATED_AHEAD_M = 0.3;
const SEATED_RANGE_M = 1.8;
/** At a table the friend one faces, or looks at, goes before a nearer one: this many metres for looking straight at them. */
const SEATED_AIM_M = 2;
const ASKED = 10;
/** Further round than this the glass would be held behind the back. */
const SEATED_SIDE_MAX = 1.25;
/** A pair has to keep still this long before the arms are worked out for it. */
const STILL_S = 0.15;
/** One solve can take most of a frame, so friends who sit down together are solved in turn. */
const SOLVE_GAP_S = 0.008;
/** After a clink, what the seat itself offers on E, such as ordering from a bar stool, comes first this long. */
const SEAT_FIRST_S = 30;
const REFUSED_S = 3;
const SEAT_KEEP_S = 0.4;
const RAISED_APART_M = 2.5;
const SIG = 14;

const onOwnFeet = (s: SimState): boolean =>
  s.interior ? s.interior.seat < 0 : s.player.mode === "walk" && !s.player.bench && Math.abs(s.player.speed) < WALK_MAX;

const seated = (s: SimState): boolean => (s.interior ? s.interior.seat >= 0 : s.player.mode === "walk" && !!s.player.bench);

const newArm = (): ArmAt => ({ sh: 0, el: 0, out: 0, tw: 0, lean: 0 });
const newSpot = (): Spot => ({ x: 0, y: 0, z: 0, room: "", scale: 1, bulk: 1, sits: false, known: true, yaw: 0, crouch: 0, pitch: 0 });
const wrap = (a: number): number => a - Math.round(a / (Math.PI * 2)) * Math.PI * 2;
/** Two who sit side by side clink in front of themselves, not across each other's chests. */
const ahead = (a: Spot, b: Spot): number => (a.sits && b.sits ? SEATED_AHEAD_M / 2 : 0);
/** Across a table the glasses meet nearer to the smaller of the two; side by side, halfway. */
const share = (a: Spot, b: Spot): number => (a.sits && b.sits ? 0.5 + (a.scale / (a.scale + b.scale) - 0.5) * Math.max(0, -Math.cos(a.yaw - b.yaw)) : 0.5);
const meetX = (a: Spot, b: Spot): number => a.x + (b.x - a.x) * share(a, b) - (Math.sin(a.yaw) + Math.sin(b.yaw)) * ahead(a, b);
const meetZ = (a: Spot, b: Spot): number => a.z + (b.z - a.z) * share(a, b) - (Math.cos(a.yaw) + Math.cos(b.yaw)) * ahead(a, b);
const faceTo = (a: Spot, b: Spot): number => {
  const dx = (a.sits ? meetX(a, b) : b.x) - a.x,
    dz = (a.sits ? meetZ(a, b) : b.z) - a.z;
  return Math.hypot(dx, dz) < 0.05 ? NaN : Math.atan2(-dx, -dz);
};
const meetAt = (a: Spot, b: Spot): number => (a.y + shoulderHeight(a) + b.y + shoulderHeight(b)) / 2 - (a.sits && b.sits ? MEET_BELOW_SEATED_M : MEET_BELOW_M);
const now = (): number => performance.now() / 1000;

function reachTo(out: ArmAt, me: Spot, other: Spot, meet: number): number {
  const dx = other.x - me.x,
    dz = other.z - me.z;
  const dist = Math.hypot(dx, dz);
  if (!me.sits) return reachFor(out, me, dist / 2 - GLASS_R, 0, meet - me.y);
  const k = dist > 0.05 ? GLASS_R / dist : 0;
  const px = meetX(me, other) - me.x - dx * k,
    pz = meetZ(me, other) - me.z - dz * k;
  const reach = Math.hypot(px, pz);
  const rel = wrap(Math.atan2(-px, -pz) - me.yaw);
  if (Math.abs(rel) > SEATED_SIDE_MAX) return Infinity;
  return reachFor(out, me, reach * Math.cos(rel), -reach * Math.sin(rel), meet - me.y, clamp(rel, -TWIST_MAX, TWIST_MAX));
}

function moved(sig: number[], i: number, p: Spot): boolean {
  const same =
    sig[i] === p.x &&
    sig[i + 1] === p.y &&
    sig[i + 2] === p.z &&
    sig[i + 3] === p.yaw &&
    sig[i + 4] === (p.crouch ?? 0) &&
    sig[i + 5] === p.scale &&
    sig[i + 6] === p.bulk;
  sig[i] = p.x;
  sig[i + 1] = p.y;
  sig[i + 2] = p.z;
  sig[i + 3] = p.yaw;
  sig[i + 4] = p.crouch ?? 0;
  sig[i + 5] = p.scale;
  sig[i + 6] = p.bulk;
  return !same;
}

function holdArm(a: Spot): ArmAt {
  const arm = newArm();
  reachFor(arm, a, HOLD_AHEAD_M * a.scale, HOLD_RIGHT_M * a.scale, shoulderHeight(a) + HOLD_ABOVE_M * a.scale);
  return arm;
}

/** A press on a prompt that has just gone runs whatever is next on E, which from a seat is getting up: the prompt stays a moment. */
function kept(): (s: SimState, label: string | null) => string | null {
  let shown = "";
  let at = Number.NEGATIVE_INFINITY;
  return (s, label) => {
    const t = now();
    if (!label) return seated(s) && t - at < SEAT_KEEP_S ? shown : null;
    shown = label;
    at = t;
    return label;
  };
}

export class Clinks {
  readonly raises = new Raises();
  clinks = 0;
  private readonly limit = new HeardLimit(12, 10);
  private sentAt = Number.NEGATIVE_INFINITY;
  private sentTo = 0;
  private seatTurnAt = Number.NEGATIVE_INFINITY;
  private refusedAt = Number.NEGATIVE_INFINITY;
  private readonly sounds: { at: number; x: number; y: number; z: number; indoors: boolean }[] = [];
  private readonly found: Near = { id: 0, nick: "", x: 0, z: 0 };
  private readonly a = newSpot();
  private readonly b = newSpot();
  private readonly sat: Sitting = { x: 0, y: 0, z: 0, yaw: 0, crouch: 0, pitch: 0 };
  private readonly arm = newArm();
  private solvedAt = -1;
  private readonly met = new Map<number, Met>();
  private readonly stops: (() => void)[];
  private pruneT = 0;

  constructor(private d: ClinkDeps) {
    const keeps = { run: (s: SimState) => this.seatRun(s) };
    const asked = kept();
    const own = kept();
    const answer = { label: (s: SimState) => asked(s, this.label(s, true)), ...keeps };
    const raise = {
      standing: true,
      run: (s: SimState) => this.run(s),
      unfinished: () => this.raises.raisedTo(d.selfId(), now()) !== 0,
    };
    this.stops = [
      d.listen((id, _nick, op, data) => this.heard(id, op, data)),
      // A raised glass waits seconds: answering it goes before the seats and the counter, as taking a gift does.
      registerAction({ id: "clink:answer", priority: PRIORITY.seat + 1, where: "outdoors", ...answer }),
      registerAction({ id: "clink:answer:in", priority: PRIORITY.interior + 23, where: "indoors", ...answer }),
      registerAction({ id: "clink:seated", priority: PRIORITY.seat + 1, where: "outdoors", label: (s) => own(s, this.seatedLabel(s)), ...raise, ...keeps }),
      registerAction({
        id: "clink:seated:in",
        priority: PRIORITY.interior + 1,
        where: "indoors",
        label: (s) => {
          const label = this.seatedLabel(s);
          return own(s, label && (this.glassUp(s) !== 0 || now() - this.seatTurnAt > SEAT_FIRST_S || d.seatIdle(s)) ? label : null);
        },
        ...raise,
        ...keeps,
      }),
      registerAction({
        id: "clink:raise",
        priority: PRIORITY.talk - 3,
        where: "both",
        focus: "mobile",
        label: (s) => (seated(s) ? null : this.label(s, false)),
        ...raise,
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
    const sat = seated(s);
    if (!sat && !onOwnFeet(s)) return null;
    const me = s.interior ?? s.player;
    const room = s.interior?.id ?? "";
    const self = this.d.selfId();
    const t = now();
    const found = this.found;
    let bd = Infinity;
    for (const r of this.d.friends().values()) {
      const c = r.cur;
      if (r.muted || !c || (c.interior ?? "") !== room || !(c.flags & F.cup)) continue;
      if (c.mode !== "walk" && c.mode !== "inside") continue;
      const dist = Math.hypot(c.x - me.x, c.z - me.z);
      const theySit = (c.flags & F.seated) !== 0;
      if (dist > (sat && theySit ? SEATED_RANGE_M : CLINK_RANGE_M) || (!s.interior && Math.abs(c.y - s.player.y) > STEP_MAX_M)) continue;
      const asks = this.raises.raisedTo(r.id, t) === self;
      const aim = aimAt(me.x, me.z, me.yaw, c.x, c.z);
      if (!sat && !asks && aim < FACING) continue;
      if ((sat || theySit) && !this.meets(s, r.id)) continue;
      const score = (asks ? -ASKED : 0) + (sat ? dist - SEATED_AIM_M * aim : dist);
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
    if (t - this.sentAt < SENT_S || t - this.refusedAt < REFUSED_S || this.raises.raisedTo(this.d.selfId(), t) || !this.holdsDrink(s) || !this.d.handsFree())
      return null;
    return this.nearest(s);
  }

  label(s: SimState, answer: boolean): string | null {
    const n = this.offer(s);
    return n && (this.raises.raisedTo(n.id, now()) === this.d.selfId()) === answer ? `Clink glasses with ${escapeHtml(n.nick)}` : null;
  }

  /** From a seat the next thing on E is getting up: while the glass is up the prompt stays, and a second tap does nothing. */
  private seatedLabel(s: SimState): string | null {
    if (!seated(s)) return null;
    const to = this.glassUp(s);
    return to ? `Clink glasses with ${escapeHtml(this.d.friends().get(to)?.nick ?? "")}` : this.label(s, false);
  }

  private glassUp(s: SimState): number {
    const t = now();
    const to = t - this.sentAt < SENT_S ? this.sentTo : this.raises.raisedTo(this.d.selfId(), t);
    const c = to ? this.d.friends().get(to)?.cur : null;
    const me = s.interior ?? s.player;
    return c && (c.interior ?? "") === (s.interior?.id ?? "") && Math.hypot(c.x - me.x, c.z - me.z) < RAISED_APART_M ? to : 0;
  }

  /** A tap on a clink prompt from a seat never falls through to getting up or the counter, whatever became of the clink. */
  private seatRun(s: SimState): boolean {
    if (!seated(s)) return this.run(s);
    if (!this.glassUp(s) && this.offer(s) && !this.run(s)) this.refusedAt = now();
    return true;
  }

  run(s: SimState): boolean {
    const n = this.offer(s);
    if (!n || !this.d.send(n.id)) return false;
    this.sentAt = this.seatTurnAt = now();
    this.sentTo = n.id;
    return true;
  }

  private put(out: Spot, s: SimState, id: number): Spot | null {
    const self = id === this.d.selfId();
    const r = self ? null : this.d.friends().get(id);
    if (self) {
      const me = s.interior ?? s.player;
      const { scale, bulk } = this.d.build();
      out.x = me.x;
      out.y = s.interior ? 0 : s.player.y;
      out.z = me.z;
      out.room = s.interior?.id ?? "";
      out.scale = scale;
      out.bulk = bulk;
      out.sits = seated(s);
    } else {
      const c = r?.cur;
      if (!r || !c) return null;
      out.x = c.x;
      out.y = c.interior ? 0 : c.y;
      out.z = c.z;
      out.room = c.interior ?? "";
      out.scale = r.look.scale;
      out.bulk = r.look.bulk;
      out.sits = (c.flags & F.seated) !== 0;
    }
    out.yaw = out.crouch = out.pitch = 0;
    const on = this.sat;
    out.known = !out.sits || this.d.seat(id, on);
    out.sits &&= out.known;
    if (!out.sits) return out;
    out.x = on.x;
    out.y = on.y;
    out.z = on.z;
    out.yaw = on.yaw;
    out.crouch = on.crouch;
    out.pitch = on.pitch;
    return out;
  }

  private meets(s: SimState, id: number): boolean {
    const a = this.put(this.a, s, this.d.selfId());
    const b = this.put(this.b, s, id);
    if (!a || !b || !a.known || !b.known) return false;
    let m = this.met.get(id);
    if (!m) this.met.set(id, (m = { sig: new Array<number>(SIG).fill(NaN), since: 0, solved: false, ok: false }));
    const t = now();
    const mine = moved(m.sig, 0, a);
    if (moved(m.sig, SIG / 2, b) || mine) {
      m.since = t;
      m.solved = false;
    }
    if (m.solved) return m.ok;
    if (t - m.since < STILL_S || t - this.solvedAt < SOLVE_GAP_S) return false;
    m.solved = true;
    const meet = meetAt(a, b);
    m.ok = reachTo(this.arm, a, b, meet) <= MEETS_M && reachTo(this.arm, b, a, meet) <= MEETS_M;
    this.solvedAt = now();
    return m.ok;
  }

  private heard(id: number, op: string, data: readonly unknown[]): void {
    const peer = clinkPeer(op, data, id);
    if (!peer || this.d.friends().get(id)?.muted || !this.limit.ok(id)) return;
    const s = this.d.getState();
    const a = this.put(this.a, s, id);
    const b = this.put(this.b, s, peer);
    // Only a pair seen apart is refused: one of them out of sight may well stand beside the other.
    if (a && b && (a.room !== b.room || Math.hypot(b.x - a.x, b.z - a.z) > SEEN_APART_M)) return;
    const t = now();
    const answers = this.raises.heard(id, peer, t);
    if (!a) return;
    const key = `clink:${id}:${peer}`;
    if (!answers || !b) return this.d.move(id, "raise", b ? faceTo(a, b) : NaN, key, holdArm(a), null);
    const meet = meetAt(a, b);
    for (const [who, me, other] of [
      [id, a, b],
      [peer, b, a],
    ] as const) {
      const to = newArm();
      reachTo(to, me, other, meet);
      this.d.move(who, "clink", faceTo(me, other), key, holdArm(me), to);
    }
    this.clinks++;
    const self = this.d.selfId();
    if (id === self || peer === self) {
      this.seatTurnAt = t;
      deed(s, "clink");
    }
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
      for (const id of this.met.keys()) if (!friends.has(id)) this.met.delete(id);
    }
  }

  dispose(): void {
    for (const stop of this.stops) stop();
  }
}

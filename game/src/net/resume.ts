import { ROOM_CAP, type WireLook, type WireState } from "./protocol";

export const RESUME_GRACE_MS = 30_000;

/** how long a passenger keeps the seat while the connection is away, on either side */
export const SEAT_WAIT_S = 12;
/** after coming back, the others need a moment to be heard again */
export const BACK_WAIT_S = 4;

/** Seconds a passenger still waits in a lost ride before getting out. */
export class SeatPatience {
  private back = 0;

  /** true while the connection is away or only just back, when nothing seen of the ride can be trusted */
  tick(online: boolean, dt: number): boolean {
    this.back = online ? Math.max(0, this.back - dt) : BACK_WAIT_S;
    return this.back > 0;
  }

  reset(): void {
    this.back = 0;
  }
}

type RideAt = { x: number; z: number; kind: string };
type RidePose = RideAt & { y: number; yaw: number; speed: number };

/** A driver back from a lost connection can be far ahead; anyone else with the driver's old id counts only if beside us. */
export function sameRide(ride: RideAt & { nick: string }, car: RideAt, driverNick: string | undefined): boolean {
  return Math.hypot(car.x - ride.x, car.z - ride.z) < 30 || (driverNick === ride.nick && car.kind === ride.kind);
}

/** keeps the name up to date, so a driver who renamed on the way is still known after a lost connection */
export function followRide(ride: RidePose & { nick: string }, car: RidePose, driverNick: string | undefined): boolean {
  if (!sameRide(ride, car, driverNick)) return false;
  ride.x = car.x;
  ride.y = car.y;
  ride.z = car.z;
  ride.yaw = car.yaw;
  ride.speed = car.speed;
  if (driverNick) ride.nick = driverNick;
  return true;
}

export const CLOSE_RECONNECTING = 4000;

export function keepsSlot(code: number): boolean {
  return code !== 1000 && code !== 1001;
}

/** the newest invitation from each player: the only one of theirs that the invitee's game shows */
export type InvitedBy = Map<number, { t: number; act: string; msg: unknown[] }>;

/**
 * By who answered, the newest answer to my invitation, for my next connection: this one may be dead already. An answer sent here is kept only
 * `until` I can invite the same player again, which is at once after a reconnect: that invitation may get lost, and my game would take the old
 * answer for its own.
 */
export type InviteAnswers = Map<number, { until: number; msg: unknown[] }>;

export interface Held {
  tok: string;
  id: number;
  nick: string;
  look: WireLook | null;
  s: WireState | null;
  rx: number;
  jt?: number;
  out?: [number, number];
  pk?: number[];
  invBy?: InvitedBy;
  answers?: InviteAnswers;
  until: number;
}

export type RosterEntry = Pick<Held, "tok" | "id" | "nick" | "look" | "jt" | "pk">;

const rosterEntry = ({ tok, id, nick, look, jt, pk }: RosterEntry): RosterEntry => ({ tok, id, nick, look, jt, pk });

/** who is in the room, saved so that a restarted server can hold everyone's slot until they reconnect */
export function rosterOf(live: Iterable<Partial<RosterEntry>>, held: HeldSlots): RosterEntry[] {
  const out: RosterEntry[] = [];
  for (const a of live) if (a.tok && a.id && a.id > 0 && a.nick) out.push(rosterEntry(a as RosterEntry));
  for (const h of held.map.values()) out.push(rosterEntry(h));
  return out;
}

export class HeldSlots {
  readonly map = new Map<string, Held>();

  constructor(private readonly graceMs = RESUME_GRACE_MS) {}

  hold(h: Omit<Held, "until">, now: number): void {
    this.map.set(h.tok, { ...h, until: now + this.graceMs });
  }

  /** holds everyone in a saved roster who has no live connection; true when there was someone */
  holdLost(roster: readonly RosterEntry[], liveIds: ReadonlySet<number>, now: number): boolean {
    let any = false;
    for (const e of roster) {
      if (liveIds.has(e.id) || this.hasId(e.id)) continue;
      this.hold({ ...rosterEntry(e), s: null, rx: now }, now);
      any = true;
    }
    return any;
  }

  take(tok: string | undefined, now: number): Held | null {
    const h = tok ? this.map.get(tok) : undefined;
    if (!h || h.until <= now) return null;
    this.map.delete(h.tok);
    return h;
  }

  expire(now: number): Held[] {
    const out: Held[] = [];
    for (const [tok, h] of this.map)
      if (h.until <= now) {
        this.map.delete(tok);
        out.push(h);
      }
    return out;
  }

  nextDue(now: number): number {
    let t = Infinity;
    for (const h of this.map.values()) t = Math.min(t, h.until);
    return t === Infinity ? -1 : Math.max(0, t - now);
  }

  hasId(id: number): boolean {
    for (const h of this.map.values()) if (h.id === id) return true;
    return false;
  }

  owns(propId: number): boolean {
    for (const h of this.map.values()) if (h.pk?.includes(propId)) return true;
    return false;
  }
}

/** `others`: every other connection in the room. A dropped player's place is theirs until the hold ends. */
export function hasPlace(tok: string | undefined, others: readonly { id: number; tok?: string }[], held: HeldSlots, cap = ROOM_CAP): boolean {
  const inRoom = others.filter((o) => o.id > 0);
  if (tok && (held.map.has(tok) || inRoom.some((o) => o.tok === tok))) return true;
  return inRoom.length + held.map.size < cap;
}

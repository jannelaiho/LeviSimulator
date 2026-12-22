import { ROOM_CAP, type WireLook, type WireState } from "./protocol";

export const RESUME_GRACE_MS = 30_000;

export const CLOSE_RECONNECTING = 4000;

export function keepsSlot(code: number): boolean {
  return code !== 1000 && code !== 1001;
}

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
  until: number;
}

export class HeldSlots {
  readonly map = new Map<string, Held>();

  constructor(private readonly graceMs = RESUME_GRACE_MS) {}

  hold(h: Omit<Held, "until">, now: number): void {
    this.map.set(h.tok, { ...h, until: now + this.graceMs });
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

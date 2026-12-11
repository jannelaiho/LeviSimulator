/**
 * Reconnect grace: a player whose connection drops keeps their place in the room for a short while, so a
 * reconnect from the same page resumes it (same id, nick and last pose) instead of everyone seeing them fly
 * home and arrive again. The room (worker/room.ts) holds the slot; the client keeps the others on screen for
 * the same time while it reconnects. See README.md here.
 */
import type { WireLook, WireState } from "./protocol";

/** how long a dropped player's slot waits for them, and how long a disconnected client keeps the others drawn */
export const RESUME_GRACE_MS = 30_000;

/**
 * The close code a client sends when it drops a connection it thinks is dead and is about to reconnect.
 * Clients before this code closed with 1000 there, which the room treats as leaving (the old behaviour).
 */
export const CLOSE_RECONNECTING = 4000;

/**
 * whether a joined socket that closed with this code keeps its slot. 1000 is a deliberate close (page hidden
 * for good, room switch, going offline); 1001 is the browser closing the page. Anything else (1006 when the
 * network vanished, CLOSE_RECONNECTING, an error) is a drop the player may come back from.
 */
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
  /** when the slot is given up (ms) */
  until: number;
}

/** The slots of dropped players, by page token. Plain data and the clock passed in, so it unit-tests without a room. */
export class HeldSlots {
  readonly map = new Map<string, Held>();

  hold(h: Omit<Held, "until">, now: number): void {
    this.map.set(h.tok, { ...h, until: now + RESUME_GRACE_MS });
  }

  /** the slot this page token left behind, removed, if it is still waiting; one past its time stays for expire() to announce */
  take(tok: string | undefined, now: number): Held | null {
    const h = tok ? this.map.get(tok) : undefined;
    if (!h || h.until <= now) return null;
    this.map.delete(h.tok);
    return h;
  }

  /** the slots whose wait is over, removed: the room announces these as gone */
  expire(now: number): Held[] {
    const out: Held[] = [];
    for (const [tok, h] of this.map)
      if (h.until <= now) {
        this.map.delete(tok);
        out.push(h);
      }
    return out;
  }

  /** ms until the next slot is due, or -1 when none is held */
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

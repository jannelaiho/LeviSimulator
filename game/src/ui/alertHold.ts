import type { NotifAlert } from "./notifQueue";

/** seconds between two alerts that waited */
export const RELEASE_GAP_S = 40;

interface Held {
  alert: NotifAlert;
  send: () => void;
}

/** Alerts that came while a new player was busy with the arrival steps or anybody was in a race on a touch screen, told later one at a time if they still hold. */
export class AlertHold {
  private readonly held = new Map<string, Held>();
  private next = 0;

  add(key: string, alert: NotifAlert, send: () => void): void {
    this.held.set(key, { alert, send });
  }

  /** `ownOnly` while the arrival steps still hold back everything but the player's own errands. */
  release(now: number, ownOnly = false): void {
    if (!this.held.size || now < this.next) return;
    for (const [key, h] of this.held) {
      if (ownOnly && !h.alert.own) continue;
      this.held.delete(key);
      if (!h.alert.still()) continue;
      this.next = now + RELEASE_GAP_S;
      h.send();
      return;
    }
  }

  clear(): void {
    this.held.clear();
  }
}

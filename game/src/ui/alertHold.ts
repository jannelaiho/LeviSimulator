import type { NotifAlert } from "./notifQueue";

/** seconds between two alerts that waited, and how long one without a `still` stays true */
export const RELEASE_GAP_S = 40;
export const STALE_S = 180;

interface Held {
  t: number;
  alert: NotifAlert;
  send: () => void;
}

/** Alerts that came while a new player was busy with the arrival steps, told later one at a time if they still hold. */
export class AlertHold {
  private readonly held = new Map<string, Held>();
  private next = 0;

  add(key: string, alert: NotifAlert, now: number, send: () => void): void {
    this.held.set(key, { t: now, alert, send });
  }

  release(now: number): void {
    if (!this.held.size || now < this.next) return;
    for (const [key, h] of this.held) {
      this.held.delete(key);
      if (!(h.alert.still?.() ?? now - h.t < STALE_S)) continue;
      this.next = now + RELEASE_GAP_S;
      h.send();
      return;
    }
  }

  clear(): void {
    this.held.clear();
  }
}

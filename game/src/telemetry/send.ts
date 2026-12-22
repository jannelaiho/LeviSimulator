import type { DEEDS } from "./engage";
import { statsOptOut } from "./optout";

export const countsHere = (debugOn: boolean): boolean => !statsOptOut() && !debugOn && !/^(localhost|127\.|\[::1\])/.test(location.hostname);

export function send(events: string[], uid?: string): void {
  try {
    if (events.length) navigator.sendBeacon("/api/ev", new Blob([JSON.stringify(uid ? { e: events, u: uid } : { e: events })], { type: "text/plain" }));
  } catch {}
}

export function countDeed(deed: (typeof DEEDS)[number], debugOn: boolean): void {
  if (countsHere(debugOn)) send([`d:${deed}`]);
}

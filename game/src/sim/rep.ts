/**
 * Reputation that lasts the holiday: how the venue staff and the poliisi remember what you did. A strike
 * is kept per venue (thrown out) and one for the poliisi (booked). Each fades by itself: a venue strike
 * after one clean day, a police mark after two, so every consequence has the same way back: stay out of
 * trouble. Plain serialisable state on SimState.rep (optional: old saves lack it). No three.js.
 */
import { day } from "./state";
import type { SimState } from "./types";

export interface RepMark {
  /** strikes when last written (before fading) */
  n: number;
  /** the day of the last strike */
  d: number;
}

export interface RepState {
  venues: Record<string, RepMark>;
  police?: RepMark;
}

export const VENUE_FADE_DAYS = 1;
export const POLICE_FADE_DAYS = 2;
/** minutes thrown out of a venue by strikes already on the record (0, 1, 2, 3+): the first matches the old flat hour */
export const OUT_MINUTES = [60, 120, 240, 480];
export const MAX_POLICE_MARKS = 3;
const MAX_VENUES = 40;

export function repOf(s: SimState): RepState {
  return (s.rep ??= { venues: {} });
}

function left(m: RepMark | undefined, today: number, fade: number): number {
  if (!m || !(m.n > 0) || !Number.isFinite(m.d)) return 0;
  return Math.max(0, Math.floor(m.n) - Math.floor(Math.max(0, today - m.d) / fade));
}

export function venueStrikes(s: SimState, venueId: string): number {
  return left(s.rep?.venues[venueId], day(s), VENUE_FADE_DAYS);
}

export function policeMarks(s: SimState): number {
  return Math.min(MAX_POLICE_MARKS, left(s.rep?.police, day(s), POLICE_FADE_DAYS));
}

/** A thrown-out: returns how many minutes the door stays shut, counting the strikes there before this one. */
export function strikeVenue(s: SimState, venueId: string): number {
  const r = repOf(s);
  const prior = venueStrikes(s, venueId);
  const keys = Object.keys(r.venues);
  if (keys.length >= MAX_VENUES && !r.venues[venueId]) {
    const t = day(s);
    for (const k of keys) if (left(r.venues[k], t, VENUE_FADE_DAYS) === 0) delete r.venues[k];
  }
  r.venues[venueId] = { n: prior + 1, d: day(s) };
  return OUT_MINUTES[Math.min(prior, OUT_MINUTES.length - 1)];
}

/** Booked by the poliisi: returns the marks there were before this one. */
export function markPolice(s: SimState): number {
  const r = repOf(s);
  const prior = policeMarks(s);
  r.police = { n: Math.min(MAX_POLICE_MARKS, prior + 1), d: day(s) };
  return prior;
}

/**
 * Marks for a save from before this existed: its arrests, as of today, so the fine does not drop for them.
 * Called where the arrest count is read.
 */
export function adoptArrests(s: SimState, arrests: number): void {
  const r = repOf(s);
  if (!r.police && arrests > 0) r.police = { n: Math.min(MAX_POLICE_MARKS, arrests), d: day(s) };
}

const pad = (n: number) => String(n).padStart(2, "0");

/** "14:30", or "tomorrow 09:10" when the door opens on another day */
export function reopens(s: SimState, until: number): string {
  const t = Math.floor(until);
  const hhmm = `${pad(Math.floor((t % 1440) / 60))}:${pad(t % 60)}`;
  return Math.floor(t / 1440) > Math.floor(s.time / 1440) ? `tomorrow ${hhmm}` : hhmm;
}

/** What the door staff say to someone already thrown out, by how many strikes they have there */
export function doorLine(strikes: number): string {
  return strikes >= 3 ? `Strike ${strikes} this holiday. Ei.` : "You again? Ei.";
}

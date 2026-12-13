/**
 * Reputation that lasts the holiday: how the venue staff and the poliisi remember what you did. A strike
 * is kept per venue (thrown out) and one for the poliisi (booked). Each fades by itself: a venue strike
 * 24 hours after the last one, a police mark 48 hours after, so every consequence has the same way back: stay
 * out of trouble. Stolen-car and drink-driving stops do not add police marks. Plain serialisable state on SimState.rep (optional: old saves lack it). No three.js.
 */
import type { SimState } from "./types";

export interface RepMark {
  /** strikes when last written (before fading) */
  n: number;
  /** game minute of the last strike */
  t: number;
}

export interface RepState {
  venues: Record<string, RepMark>;
  police?: RepMark;
  /** the arrests of a save from before this existed have been turned into marks */
  adopted?: boolean;
}

export const VENUE_FADE_MIN = 1440;
export const POLICE_FADE_MIN = 2880;
/** minutes thrown out of a venue by strikes already on the record (0, 1, 2, 3+): the first matches the old flat hour */
export const OUT_MINUTES = [60, 120, 240, 480];
export const MAX_POLICE_MARKS = 3;
const MAX_VENUES = 40;

export function repOf(s: SimState): RepState {
  const r = (s.rep ??= { venues: {} });
  if (!r.venues || typeof r.venues !== "object") r.venues = {};
  return r;
}

function left(m: RepMark | undefined, now: number, fade: number): number {
  if (!m || !(m.n > 0) || !Number.isFinite(m.t)) return 0;
  return Math.max(0, Math.floor(m.n) - Math.floor(Math.max(0, now - m.t) / fade));
}

export function venueStrikes(s: SimState, venueId: string): number {
  return left(s.rep?.venues?.[venueId], s.time, VENUE_FADE_MIN);
}

export function policeMarks(s: SimState): number {
  return Math.min(MAX_POLICE_MARKS, left(s.rep?.police, s.time, POLICE_FADE_MIN));
}

/** A thrown-out: returns how many minutes the door stays shut, counting the strikes there before this one. */
export function strikeVenue(s: SimState, venueId: string): number {
  const r = repOf(s);
  const prior = venueStrikes(s, venueId);
  const keys = Object.keys(r.venues);
  if (keys.length >= MAX_VENUES && !r.venues[venueId]) {
    for (const k of keys) if (left(r.venues[k], s.time, VENUE_FADE_MIN) === 0) delete r.venues[k];
  }
  r.venues[venueId] = { n: prior + 1, t: s.time };
  return OUT_MINUTES[Math.min(prior, OUT_MINUTES.length - 1)];
}

/** Booked by the poliisi: returns the marks there were before this one. */
export function markPolice(s: SimState): number {
  const r = repOf(s);
  const prior = policeMarks(s);
  r.police = { n: Math.min(MAX_POLICE_MARKS, prior + 1), t: s.time };
  return prior;
}

/**
 * Once per save, at the first booking: arrests already on the record become marks as of now, so the fine does
 * not drop for a save from before this existed. A record made since then is never overridden.
 */
export function adoptArrests(s: SimState, arrests: number): void {
  const r = repOf(s);
  if (r.adopted) return;
  r.adopted = true;
  if (!r.police && arrests > 0) r.police = { n: Math.min(MAX_POLICE_MARKS, Math.floor(arrests)), t: s.time };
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

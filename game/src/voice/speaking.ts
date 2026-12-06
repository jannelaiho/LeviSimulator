/**
 * Whether a remote player is speaking, judged on each listener from the level of the audio it already receives,
 * and how many sound arcs the mark over their name shows. Pure and allocation-free so a unit test can drive it
 * with made-up levels and times. It does not read audio itself and knows nothing about who is heard: the caller
 * passes 0 for a player it does not hear.
 */

/** RMS (0..1) of the received audio above which a reading counts as voice; the sender's gate already cut the hiss */
export const SPEAK_LEVEL = 0.01;
/** voice must run this long (ms) before the mark shows, so a click or a single loud packet does not flash it */
export const SPEAK_ATTACK_MS = 60;
/** before the mark shows, a quiet stretch longer than this (ms) restarts the attack, so separate clicks never add up */
export const SPEAK_GAP_MS = 40;
/** the mark stays this long (ms) after the last voiced reading, so it does not flicker between words */
export const SPEAK_HOLD_MS = 500;
/** received level (RMS) above which the mark shows two sound arcs, and three */
export const SPEAK_ARC2_LEVEL = 0.025;
export const SPEAK_ARC3_LEVEL = 0.06;
/** the arcs change at most this often (ms): they step with the voice rather than flutter with every packet */
export const SPEAK_ARC_STEP_MS = 120;
/** the level envelope falls back with this time constant (ms) after a peak */
const ENVELOPE_FALL_MS = 200;

export interface SpeakState {
  /** when the current run of voice started (ms), -1 before any */
  since: number;
  /** the last voiced reading (ms) */
  last: number;
  on: boolean;
  /** the previous reading (ms), -1 before any */
  t: number;
  /** level envelope: jumps to a peak, falls back slowly */
  env: number;
  /** sound arcs shown: 1 to 3, always 1 while not speaking */
  arcs: 1 | 2 | 3;
  /** when the arcs last changed (ms) */
  arcsT: number;
}

export function newSpeakState(): SpeakState {
  return { since: -1, last: Number.NEGATIVE_INFINITY, on: false, t: -1, env: 0, arcs: 1, arcsT: Number.NEGATIVE_INFINITY };
}

/** Feed one reading (level RMS 0..1 at `now` ms); returns whether the player counts as speaking. */
export function speakStep(s: SpeakState, level: number, now: number): boolean {
  if (level > SPEAK_LEVEL) {
    // a pause longer than the hold ends the run: the next voice starts a new one, with its own attack
    if (s.since < 0 || now - s.last >= SPEAK_HOLD_MS) s.since = now;
    s.last = now;
  } else if (!s.on && s.since >= 0 && now - s.last > SPEAK_GAP_MS) s.since = -1;
  s.on = s.since >= 0 && now - s.last < SPEAK_HOLD_MS && s.last - s.since >= SPEAK_ATTACK_MS;
  const dt = s.t < 0 ? 0 : Math.max(0, now - s.t);
  s.t = now;
  s.env = level > s.env ? level : s.env * Math.exp(-dt / ENVELOPE_FALL_MS);
  const want = !s.on ? 1 : s.env > SPEAK_ARC3_LEVEL ? 3 : s.env > SPEAK_ARC2_LEVEL ? 2 : 1;
  if (want !== s.arcs && (!s.on || now - s.arcsT >= SPEAK_ARC_STEP_MS)) {
    s.arcs = want;
    s.arcsT = now;
  }
  return s.on;
}

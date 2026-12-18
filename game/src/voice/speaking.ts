/**
 * Whether a remote player is speaking, judged on each listener from the level of the audio it already receives,
 * and how many sound arcs the mark over their name shows; and, with the same onset rule, when the open microphone
 * sends. Pure and allocation-free so a unit test can drive it with made-up levels and times. It does not read audio
 * itself and knows nothing about who is heard: the caller passes 0 for a player it does not hear.
 */

export const SPEAK_LEVEL = 0.01;
/** voice must run this long (ms) before the mark shows, so a click or a single loud packet does not flash it */
export const SPEAK_ATTACK_MS = 60;
/** before the mark shows, a quiet stretch longer than this (ms) restarts the attack, so separate clicks never add up */
export const SPEAK_GAP_MS = 40;
export const SPEAK_GAP_MAX_MS = 120;
export const SPEAK_HOLD_MS = 500;
export const SPEAK_ARC2_LEVEL = 0.025;
export const SPEAK_ARC3_LEVEL = 0.06;
export const SPEAK_ARC_STEP_MS = 120;
const ENVELOPE_FALL_MS = 200;

export const SEND_HOLD_MS = 450;

export interface OnsetState {
  since: number;
  last: number;
  on: boolean;
  prev: number;
  frame: number;
}

export function newOnsetState(): OnsetState {
  return { since: -1, last: Number.NEGATIVE_INFINITY, on: false, prev: -1, frame: 0 };
}

export function onsetGap(frameMs: number): number {
  return Math.min(SPEAK_GAP_MAX_MS, Math.max(SPEAK_GAP_MS, 1.5 * frameMs));
}

export function onsetStep(s: OnsetState, voiced: boolean, now: number, holdMs: number): boolean {
  if (voiced) {
    if (s.since < 0 || now - s.last >= holdMs) s.since = now;
    s.last = now;
  }
  const dt = s.prev < 0 ? 0 : now - s.prev;
  if (!voiced && !s.on && s.since >= 0 && now - s.last > onsetGap(s.frame > 0 ? Math.min(dt, s.frame) : dt)) s.since = -1;
  s.prev = now;
  s.frame = dt;
  s.on = s.since >= 0 && now - s.last < holdMs && s.last - s.since >= SPEAK_ATTACK_MS;
  return s.on;
}

export function openMicStep(s: OnsetState, level: number, gate: number, held: boolean, now: number): boolean {
  return onsetStep(s, level > gate, now, SEND_HOLD_MS) || held;
}

export interface SpeakState extends OnsetState {
  t: number;
  env: number;
  arcs: 1 | 2 | 3;
  arcsT: number;
}

export function newSpeakState(): SpeakState {
  return { since: -1, last: Number.NEGATIVE_INFINITY, on: false, prev: -1, frame: 0, t: -1, env: 0, arcs: 1, arcsT: Number.NEGATIVE_INFINITY };
}

export function speakStep(s: SpeakState, level: number, now: number): boolean {
  onsetStep(s, level > SPEAK_LEVEL, now, SPEAK_HOLD_MS);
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

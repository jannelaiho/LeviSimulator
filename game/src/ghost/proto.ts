/**
 * Shared ghost wire format (client src/ghost, server worker/scores.ts): a run is packed to one short string so a best
 * run costs a few kilobytes, and the server can check it is a plausible run without knowing the piste.
 *
 * Packed run: STRIDE integers per sample, column by column delta-coded against the previous sample, base 36, comma
 * separated. Units: x, z in decimetres, yaw in hundredths of a radian, metres along the course, flags, lean in hundredths.
 */
import { MAX_S, SAMPLE_DT, STRIDE, type Run } from "./model";

export const GHOST_PISTE_RE = /^[A-Za-z0-9_.-]{1,40}$/;
export const GHOST_ID_RE = /^[0-9a-f]{24}$/;
/** the fastest runs kept per piste */
export const GHOST_KEEP = 10;
/** at most this many pistes hold ghosts on the server */
export const GHOST_PISTES_MAX = 200;
export const GHOST_MAX_SAMPLES = Math.ceil(MAX_S / SAMPLE_DT) + 2;
export const GHOST_MAX_CHARS = 110_000;
export const GHOST_MIN_TIME = 6;
/** nobody skis faster than this over a whole run (m/s), which also catches garbage coordinates */
export const GHOST_MAX_SPEED = 75;
/** the furthest two neighbouring samples may be apart (the client itself ends a run at a 60 m frame jump) */
export const GHOST_MAX_STEP = 150;
/** rows shown in a piste's table */
export const GHOST_SHOW = 8;

const SCALE = [10, 10, 100, 1, 1, 100];

export function packRun(r: Run): string {
  const prev = [0, 0, 0, 0, 0, 0];
  const out: string[] = [];
  for (let i = 0; i < r.d.length; i++) {
    const c = i % STRIDE;
    const v = Math.round(r.d[i] * SCALE[c]);
    out.push((v - prev[c]).toString(36));
    prev[c] = v;
  }
  return out.join(",");
}

/** the run, or null when the text is not a well-formed run */
export function unpackRun(text: unknown, time: number): Run | null {
  if (typeof text !== "string" || text.length > GHOST_MAX_CHARS || !text) return null;
  const parts = text.split(",");
  if (parts.length % STRIDE || parts.length < STRIDE * 2 || parts.length > GHOST_MAX_SAMPLES * STRIDE) return null;
  const prev = [0, 0, 0, 0, 0, 0];
  const d: number[] = new Array(parts.length);
  for (let i = 0; i < parts.length; i++) {
    if (!/^-?[0-9a-z]{1,8}$/.test(parts[i])) return null;
    const c = i % STRIDE;
    const n = parseInt(parts[i], 36);
    if (!Number.isFinite(n)) return null;
    prev[c] += n;
    d[i] = prev[c] / SCALE[c];
  }
  return { time, d };
}

/**
 * whether a run looks like skiing down a piste in `time` seconds. Samples come at most every SAMPLE_DT and thin out when
 * frames are slow, so the count only has to fit the time loosely; what must hold is no jump, no teleport and no
 * speed no skier reaches.
 */
export function plausibleRun(r: Run): boolean {
  const n = r.d.length / STRIDE;
  if (!(r.time >= GHOST_MIN_TIME && r.time <= MAX_S)) return false;
  if ((n - 2) * SAMPLE_DT > r.time + 0.01 || n < r.time) return false;
  let path = 0;
  for (let i = 1; i < n; i++) {
    const a = (i - 1) * STRIDE;
    const b = i * STRIDE;
    const step = Math.hypot(r.d[b] - r.d[a], r.d[b + 1] - r.d[a + 1]);
    if (step > GHOST_MAX_STEP) return false;
    path += step;
    if (r.d[b + 3] < r.d[a + 3] - 30) return false;
  }
  return path <= GHOST_MAX_SPEED * r.time && r.d[(n - 1) * STRIDE + 3] > 100;
}

/** one table row: rank, nick, seconds, opaque id of the run, 1 when it is the asking player's */
export type GhostRow = [number, string, number, string, number];
export interface GhostList {
  piste: string;
  /** the fastest few, the asking player's own row and the one just ahead of it */
  rows: GhostRow[];
}
/** every piste that holds ghosts: id -> [fastest nick, seconds, runs held] */
export interface GhostIndex {
  pistes: Record<string, [string, number, number]>;
}
export interface GhostRun {
  piste: string;
  id: string;
  nick: string;
  time: number;
  run: string;
}
export interface GhostPutReply {
  ok: boolean;
  /** the rank the run holds on its piste, 0 when it did not improve the player's stored one */
  rank: number;
}

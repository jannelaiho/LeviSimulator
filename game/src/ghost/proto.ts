import { MAX_S, SAMPLE_DT, STRIDE, type Run } from "./model";

export const GHOST_PISTE_RE = /^[A-Za-z0-9_.-]{1,40}$/;
export const GHOST_ID_RE = /^[0-9a-f]{24}$/;
export const GHOST_KEEP = 10;
export const GHOST_PISTES_MAX = 200;
export const GHOST_MAX_SAMPLES = Math.ceil(MAX_S / SAMPLE_DT) + 2;
export const GHOST_MAX_CHARS = 110_000;
export const GHOST_MIN_TIME = 6;
export const GHOST_MAX_SPEED = 75;
export const GHOST_MAX_STEP = 150;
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

export type GhostRow = [number, string, number, string, number];
export interface GhostList {
  piste: string;
  rows: GhostRow[];
}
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
  rank: number;
}

export interface LiveWx {
  tempC: number;
  windMs: number;
  windFromDeg: number;
  snowCm: number;
  cloud: number;
  code: number;
  at: number;
}

export interface LiveAmbient {
  snow: number;
  cloud: number;
  windX: number;
  windZ: number;
}

export const LIVE_MAX_AGE_MS = 90 * 60_000;
export const LIVE_REFRESH_MS = 15 * 60_000;

const SNOW_CODES = new Set([71, 73, 75, 77, 85, 86]);
const FOG_CODES = new Set([45, 48]);
const WIND_SCALE = 0.6;
const WIND_CAP = 8;

const num = (v: unknown, lo: number, hi: number): number | null => (typeof v === "number" && Number.isFinite(v) && v >= lo && v <= hi ? v : null);

export function parseLive(raw: unknown): LiveWx | null {
  if (!raw || typeof raw !== "object") return null;
  const r = raw as Record<string, unknown>;
  const tempC = num(r.tempC, -80, 50);
  const windMs = num(r.windMs, 0, 100);
  const windFromDeg = num(r.windFromDeg, 0, 360);
  const snowCm = num(r.snowCm, 0, 50);
  const cloud = num(r.cloud, 0, 100);
  const code = num(r.code, 0, 99);
  const at = num(r.at, 1e12, 1e14);
  if (tempC === null || windMs === null || windFromDeg === null || snowCm === null || cloud === null || code === null || at === null) return null;
  return { tempC, windMs, windFromDeg, snowCm, cloud, code, at };
}

export function liveFresh(l: LiveWx | null, now: number): l is LiveWx {
  return !!l && now - l.at >= -LIVE_REFRESH_MS && now - l.at <= LIVE_MAX_AGE_MS;
}

export function liveAmbient(l: LiveWx): LiveAmbient {
  let snow = Math.min(1, l.snowCm / 1.5);
  if (SNOW_CODES.has(l.code)) snow = Math.max(snow, 0.25);
  const smoke = snow > 0 ? 0.75 + 0.25 * snow : 0;
  let cloud = Math.max(l.cloud / 100, smoke);
  if (FOG_CODES.has(l.code)) cloud = 1;
  const speed = Math.min(l.windMs * WIND_SCALE, WIND_CAP);
  const from = (l.windFromDeg * Math.PI) / 180;
  return { snow, cloud, windX: -Math.sin(from) * speed, windZ: Math.cos(from) * speed };
}

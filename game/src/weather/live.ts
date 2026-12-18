import { liveAmbient, liveFresh, parseLive, type LiveAmbient, type LiveWx } from "./liveData";

export const liveWx: { data: LiveWx | null; ambient: LiveAmbient | null; blend: number } = { data: null, ambient: null, blend: 0 };

export function setLive(raw: unknown): void {
  const d = parseLive(raw);
  if (!d) return;
  liveWx.data = d;
  liveWx.ambient = liveAmbient(d);
}

export function liveNow(wallMs: number): LiveWx | null {
  return liveFresh(liveWx.data, wallMs) ? liveWx.data : null;
}

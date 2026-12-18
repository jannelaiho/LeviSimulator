import { liveFresh, type LiveWx } from "./liveData";

export const liveWx: { data: LiveWx | null; blend: number } = { data: null, blend: 0 };

export function liveNow(wallMs: number): LiveWx | null {
  return liveFresh(liveWx.data, wallMs) ? liveWx.data : null;
}

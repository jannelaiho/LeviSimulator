export interface MapView {
  cx: number;
  cz: number;
  mpp: number;
  w: number;
  h: number;
}

export const screenX = (v: MapView, x: number): number => (x - v.cx) / v.mpp + v.w / 2;
export const screenY = (v: MapView, z: number): number => (z - v.cz) / v.mpp + v.h / 2;
export const worldX = (v: MapView, sx: number): number => (sx - v.w / 2) * v.mpp + v.cx;
export const worldZ = (v: MapView, sy: number): number => (sy - v.h / 2) * v.mpp + v.cz;

export function zoomAt(v: MapView, factor: number, sx: number, sy: number, minMpp: number, maxMpp: number): void {
  const wx = worldX(v, sx);
  const wz = worldZ(v, sy);
  v.mpp = Math.min(maxMpp, Math.max(minMpp, v.mpp * factor));
  v.cx = wx - (sx - v.w / 2) * v.mpp;
  v.cz = wz - (sy - v.h / 2) * v.mpp;
}

export function panBy(v: MapView, dx: number, dy: number): void {
  v.cx -= dx * v.mpp;
  v.cz -= dy * v.mpp;
}

/** Takes `v` part of the way to `to` and says whether there is way left. One share for the scale and the centre keeps the point zoomed at in its place. */
export function glide(v: MapView, to: MapView, dt: number, settleS: number): boolean {
  const k = 1 - Math.exp(-dt / settleS);
  v.mpp += (to.mpp - v.mpp) * k;
  v.cx += (to.cx - v.cx) * k;
  v.cz += (to.cz - v.cz) * k;
  if (Math.abs(to.mpp / v.mpp - 1) > 0.002 || Math.hypot(to.cx - v.cx, to.cz - v.cz) > v.mpp / 2) return true;
  v.mpp = to.mpp;
  v.cx = to.cx;
  v.cz = to.cz;
  return false;
}

export const FLICK_WAIT_MS = 60;
const FLICK_MEMORY_MS = 30;

/** The speed of a drag in pixels per ms after a move of `d` pixels. A finger that rested has none, so its last twitch throws nothing. */
export function flickSpeed(was: number, d: number, ms: number): number {
  if (ms > FLICK_WAIT_MS) return 0;
  const t = Math.max(1, ms);
  return was + (d / t - was) * (1 - Math.exp(-t / FLICK_MEMORY_MS));
}

const OVERSHOOT = 0.15;

export function clampView(v: MapView, half: number): void {
  const hw = (v.w / 2) * v.mpp,
    hh = (v.h / 2) * v.mpp;
  const mx = half - hw * (1 - 2 * OVERSHOOT);
  const mz = half - hh * (1 - 2 * OVERSHOOT);
  v.cx = hw >= half || mx <= 0 ? 0 : Math.max(-mx, Math.min(mx, v.cx));
  v.cz = hh >= half || mz <= 0 ? 0 : Math.max(-mz, Math.min(mz, v.cz));
}

export const fitMpp = (size: number, w: number, h: number): number => size / Math.max(1, Math.min(w, h));

export interface EdgeOut {
  inside: boolean;
  x: number;
  y: number;
  angle: number;
}

export function edgeArrow(dx: number, dy: number, halfW: number, halfH: number, inset: number, out: EdgeOut): EdgeOut {
  const hw = Math.max(1, halfW - inset);
  const hh = Math.max(1, halfH - inset);
  out.angle = Math.atan2(dx, -dy);
  if (Math.abs(dx) <= hw && Math.abs(dy) <= hh) {
    out.inside = true;
    out.x = dx;
    out.y = dy;
    return out;
  }
  const k = Math.min(dx === 0 ? Infinity : hw / Math.abs(dx), dy === 0 ? Infinity : hh / Math.abs(dy));
  out.inside = false;
  out.x = dx * k;
  out.y = dy * k;
  return out;
}

export function distanceText(m: number): string {
  if (m < 995) return `${Math.max(10, Math.round(m / 10) * 10)} m`;
  const km = m / 1000;
  return km < 9.95 ? `${km.toFixed(1)} km` : `${Math.round(km)} km`;
}

export const distanceKey = (m: number): number => (m < 995 ? Math.max(10, Math.round(m / 10) * 10) : Math.round(m / 100) * 100);

export function uprightAngle(dx: number, dy: number): number {
  let a = Math.atan2(dy, dx);
  if (a > Math.PI / 2) a -= Math.PI;
  else if (a <= -Math.PI / 2) a += Math.PI;
  return a;
}

export class LabelBoxes {
  private box: Float32Array;
  private n = 0;
  constructor(readonly capacity: number) {
    this.box = new Float32Array(capacity * 4);
  }
  reset(): void {
    this.n = 0;
  }
  get count(): number {
    return this.n;
  }
  free(x0: number, y0: number, x1: number, y1: number): boolean {
    const b = this.box;
    for (let i = 0; i < this.n * 4; i += 4) if (x0 < b[i + 2] && x1 > b[i] && y0 < b[i + 3] && y1 > b[i + 1]) return false;
    return true;
  }
  place(x0: number, y0: number, x1: number, y1: number): boolean {
    if (this.n >= this.capacity || !this.free(x0, y0, x1, y1)) return false;
    const i = this.n++ * 4;
    this.box[i] = x0;
    this.box[i + 1] = y0;
    this.box[i + 2] = x1;
    this.box[i + 3] = y1;
    return true;
  }
  copyFrom(o: LabelBoxes): void {
    this.n = Math.min(this.capacity, o.n);
    for (let i = 0; i < this.n * 4; i++) this.box[i] = o.box[i];
  }
  block(x0: number, y0: number, x1: number, y1: number): void {
    if (this.n >= this.capacity) return;
    const i = this.n++ * 4;
    this.box[i] = x0;
    this.box[i + 1] = y0;
    this.box[i + 2] = x1;
    this.box[i + 3] = y1;
  }
}

export const NEWS_H = 20;
const NEWS_GAP = 14;

/** Where the name of a news mark goes: beside, under or over it where that is free, else beside it over whatever is there. */
export function newsSpot(boxes: LabelBoxes, sx: number, sy: number, w: number, viewW: number, out: { x: number; y: number }): { x: number; y: number } {
  const mid = Math.max(4, Math.min(viewW - w - 4, sx - w / 2));
  const top = sy - NEWS_H / 2;
  const right = sx + NEWS_GAP,
    left = sx - NEWS_GAP - w;
  for (let i = 0; i < 6; i++) {
    const gap = i < 4 ? NEWS_GAP : NEWS_GAP + NEWS_H + 2;
    out.x = i === 0 ? right : i === 1 ? left : mid;
    out.y = i < 2 ? top : i % 2 ? sy - gap - NEWS_H : sy + gap;
    if (out.x < 0 || out.x + w > viewW) continue;
    if (boxes.place(out.x, out.y, out.x + w, out.y + NEWS_H)) return out;
  }
  out.x = right + w > viewW ? Math.max(0, left) : right;
  out.y = top;
  return out;
}

export function pickBand(bands: readonly number[], devMpp: number): number {
  let best = 0;
  for (let i = 0; i < bands.length; i++) if (bands[i] <= devMpp * 1.3) best = i;
  return best;
}

export function mapNight(hour: number, sunHalf = 0, noon = 12): boolean {
  const h = ((hour % 24) + 24) % 24;
  const d = Math.abs(h - noon);
  return Math.min(d, 24 - d) > Math.max(3.25, sunHalf + 0.8);
}

export function waitText(sec: number): string {
  const t = Math.max(0, Math.ceil(sec));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

export const shortCredits = (attribution: string[]): string => attribution.flatMap((a) => a.match(/©[^,(]*[^,(\s]/) ?? []).join(" · ");

/**
 * Pure maths shared by the minimap and the big map: the view transform (north-up, metres per CSS pixel), zoom
 * about a point, keeping the view over the world, the edge arrow for an off-map target, label collision and
 * distance text. No DOM and no canvas here, so `tests/maps-unit.mjs` can run it in Node.
 */

/** A north-up view: world point (cx, cz) at the centre of a w × h CSS-pixel viewport, mpp metres per pixel. */
export interface MapView {
  cx: number;
  cz: number;
  /** metres per CSS pixel */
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

const OVERSHOOT = 0.15;

/**
 * Keep the view over the world (half = half the world's size in metres): it may show a strip beyond the edge,
 * never more; a view wider than the world is centred on it.
 */
export function clampView(v: MapView, half: number): void {
  const hw = (v.w / 2) * v.mpp,
    hh = (v.h / 2) * v.mpp;
  const mx = half - hw * (1 - 2 * OVERSHOOT);
  const mz = half - hh * (1 - 2 * OVERSHOOT);
  v.cx = hw >= half || mx <= 0 ? 0 : Math.max(-mx, Math.min(mx, v.cx));
  v.cz = hh >= half || mz <= 0 ? 0 : Math.max(-mz, Math.min(mz, v.cz));
}

/** The mpp that fits the whole world (size metres) into the viewport. */
export const fitMpp = (size: number, w: number, h: number): number => size / Math.max(1, Math.min(w, h));

export interface EdgeOut {
  inside: boolean;
  x: number;
  y: number;
  /** screen angle of the arrow, radians, 0 = pointing up (north), clockwise */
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

/** Index of the tile band to draw a view of `mpp` (metres per device pixel) from: the coarsest that is still sharp. */
export function pickBand(bands: readonly number[], devMpp: number): number {
  let best = 0;
  for (let i = 0; i < bands.length; i++) if (bands[i] <= devMpp * 1.3) best = i;
  return best;
}

/** Tile index range covering [a, b) metres with tiles of `span` metres starting at `origin`. */
export const tileFrom = (a: number, origin: number, span: number): number => Math.floor((a - origin) / span);

/**
 * Whether the maps wear the night palette at this game hour: when the sky is dark, as src/world/sky.ts draws it.
 * In midwinter that is outside about 8:45–15:15; sunHalf (half the real daylight, hours, src/render/weather.ts) widens
 * the light hours around solar noon as the days lengthen.
 */
export function mapNight(hour: number, sunHalf = 0, noon = 12): boolean {
  const h = ((hour % 24) + 24) % 24;
  const d = Math.abs(h - noon);
  return Math.min(d, 24 - d) > Math.max(3.25, sunHalf + 0.8);
}

/** A short wait as m:ss, rounded up (seconds, for the teleport's recharge on the map card). */
export function waitText(sec: number): string {
  const t = Math.max(0, Math.ceil(sec));
  return `${Math.floor(t / 60)}:${String(t % 60).padStart(2, "0")}`;
}

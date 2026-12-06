// Small helpers shared by the world module.
import type { Pt } from "../types";

export function loadImage(url: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error("Failed to load image " + url));
    img.src = url;
  });
}

/** Draw an image into a canvas of the given size and return its RGBA pixels (row 0 = image top). */
export function imagePixels(img: CanvasImageSource, w: number, h: number): Uint8ClampedArray {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const ctx = c.getContext("2d", { willReadFrequently: true })!;
  ctx.drawImage(img, 0, 0, w, h);
  return ctx.getImageData(0, 0, w, h).data;
}

/** Deterministic pseudo random generator (mulberry32). Returns floats in [0,1). */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Signed area in the x/z plane (positive = clockwise when seen from above with north up). */
export function signedArea(pts: Pt[]): number {
  let a = 0;
  for (let i = 0; i < pts.length; i++) {
    const p = pts[i];
    const q = pts[(i + 1) % pts.length];
    a += p[0] * q[1] - q[0] * p[1];
  }
  return a / 2;
}

export function pointInPolygon(x: number, z: number, pts: Pt[]): boolean {
  let inside = false;
  for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
    const xi = pts[i][0],
      zi = pts[i][1];
    const xj = pts[j][0],
      zj = pts[j][1];
    if (zi > z !== zj > z && x < ((xj - xi) * (z - zi)) / (zj - zi) + xi) inside = !inside;
  }
  return inside;
}

/** Squared distance from point to segment a-b. */
export function distSqToSegment(px: number, pz: number, ax: number, az: number, bx: number, bz: number): number {
  const dx = bx - ax,
    dz = bz - az;
  const len2 = dx * dx + dz * dz;
  let t = len2 > 0 ? ((px - ax) * dx + (pz - az) * dz) / len2 : 0;
  t = t < 0 ? 0 : t > 1 ? 1 : t;
  const ex = ax + dx * t - px,
    ez = az + dz * t - pz;
  return ex * ex + ez * ez;
}

export function polylineLength(pts: Pt[]): number {
  let l = 0;
  for (let i = 1; i < pts.length; i++) l += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  return l;
}

/**
 * Walk along a polyline and call fn every `spacing` metres (starting at `offset`).
 * fn receives position and the unit direction of the current segment.
 */
export function walkPolyline(pts: Pt[], spacing: number, offset: number, fn: (x: number, z: number, dx: number, dz: number, i: number) => void): void {
  let next = offset;
  let travelled = 0;
  let count = 0;
  for (let i = 1; i < pts.length; i++) {
    const ax = pts[i - 1][0],
      az = pts[i - 1][1];
    const bx = pts[i][0],
      bz = pts[i][1];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 1e-6) continue;
    const dx = (bx - ax) / len,
      dz = (bz - az) / len;
    while (next <= travelled + len) {
      const t = next - travelled;
      fn(ax + dx * t, az + dz * t, dx, dz, count++);
      next += spacing;
    }
    travelled += len;
  }
}

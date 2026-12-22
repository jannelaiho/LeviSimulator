import * as THREE from "three";

function rng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = Math.imul(s ^ (s >>> 15), 1 | s);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function tileNoise(size: number, cells: number, seed: number): Float32Array {
  const r = rng(seed);
  const g = Float32Array.from({ length: cells * cells }, () => r());
  const out = new Float32Array(size * size);
  const s = (t: number) => t * t * (3 - 2 * t);
  for (let y = 0; y < size; y++) {
    const fy = (y / size) * cells;
    const iy = Math.floor(fy);
    const ty = s(fy - iy);
    for (let x = 0; x < size; x++) {
      const fx = (x / size) * cells;
      const ix = Math.floor(fx);
      const tx = s(fx - ix);
      const a = g[iy * cells + ix],
        b = g[iy * cells + ((ix + 1) % cells)];
      const c = g[((iy + 1) % cells) * cells + ix],
        d = g[((iy + 1) % cells) * cells + ((ix + 1) % cells)];
      out[y * size + x] = (a + (b - a) * tx) * (1 - ty) + (c + (d - c) * tx) * ty;
    }
  }
  return out;
}

function octaves(size: number, list: [cells: number, weight: number][], seed: number): Float32Array {
  const out = new Float32Array(size * size);
  let sum = 0;
  list.forEach(([cells, w], k) => {
    const n = tileNoise(size, cells, seed + k * 17);
    for (let i = 0; i < out.length; i++) out[i] += n[i] * w;
    sum += w;
  });
  for (let i = 0; i < out.length; i++) out[i] /= sum;
  return out;
}

/** Isotropic grain: white noise box-blurred twice at each radius, normalised to mean 0.5. */
function speckle(size: number, list: [radius: number, weight: number][], seed: number): Float32Array {
  const out = new Float32Array(size * size).fill(0.5);
  let sum = 0;
  for (const [, w] of list) sum += w;
  list.forEach(([rad, w], k) => {
    const r = rng(seed + k * 101);
    let a = Float32Array.from({ length: size * size }, () => r() - 0.5);
    for (let pass = 0; pass < 4; pass++) {
      const b = new Float32Array(size * size);
      const sx = pass % 2 ? size : 1;
      for (let y = 0; y < size; y++)
        for (let x = 0; x < size; x++) {
          let t = 0;
          for (let o = -rad; o <= rad; o++) t += sx === 1 ? a[y * size + ((x + o + size) % size)] : a[((y + o + size) % size) * size + x];
          b[y * size + x] = t / (2 * rad + 1);
        }
      a = b;
    }
    let v = 0;
    for (const q of a) v += q * q;
    const g = (0.13 * w) / sum / Math.sqrt(v / a.length);
    for (let i = 0; i < a.length; i++) out[i] += a[i] * g;
  });
  return out;
}

function texture(data: Uint8Array, size: number): THREE.DataTexture {
  const t = new THREE.DataTexture(data, size, size);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.needsUpdate = true;
  return t;
}

/** Overlapping brush strokes. RG: one random offset per stroke, B: its tone with bristle streaks, A: pooled pigment. */
export function strokeTexture(): THREE.DataTexture {
  const S = 512;
  const px = new Uint8Array(S * S * 4).fill(128);
  const blot = octaves(
    S,
    [
      [5, 1],
      [11, 0.7],
      [23, 0.45],
      [61, 0.25],
    ],
    91,
  );
  const r = rng(5);
  for (let n = 0; n < 1500; n++) {
    const cx = r() * S,
      cy = r() * S;
    const L = 26 + r() * 46,
      W = 7 + r() * 11;
    const a = -0.32 + (r() - 0.5) * 0.95;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    const dx = r() * 255,
      dy = r() * 255,
      tone = 60 + r() * 135;
    const phase = r() * 9;
    const R = Math.ceil(L + W);
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const u = (x * ca + y * sa) / L,
          v = (-x * sa + y * ca) / W;
        const rag = 0.14 * Math.sin(v * 9 + phase) + 0.08 * Math.sin(v * 23 + phase * 3);
        if (Math.abs(v) > 1 - 0.18 * u * u || u > 0.9 + rag || u < -0.95 + rag * 0.4) continue;
        const i = (((cy + y) & (S - 1)) * S + ((cx + x) & (S - 1))) * 4;
        px[i] = dx;
        px[i + 1] = dy;
        px[i + 2] = Math.max(0, Math.min(255, tone + 26 * Math.sin(v * 17 + phase) + 16 * u - 22 * Math.pow(Math.abs(v), 6)));
      }
  }
  for (let i = 0; i < S * S; i++) px[i * 4 + 3] = Math.max(0, Math.min(255, (blot[i] - 0.5) * 420 + 128));
  return texture(px, S);
}

/** Cold-pressed paper. R: tooth height, G: fine grain for the pencil, B: soft clouding, A: unused. */
export function paperTexture(): THREE.DataTexture {
  const S = 512;
  const tooth = speckle(
    S,
    [
      [1, 0.5],
      [2, 1],
      [4, 0.9],
    ],
    7,
  );
  const grain = speckle(
    S,
    [
      [1, 1],
      [2, 0.7],
    ],
    33,
  );
  const cloud = octaves(
    S,
    [
      [4, 1],
      [9, 0.6],
      [21, 0.3],
    ],
    51,
  );
  const px = new Uint8Array(S * S * 4).fill(255);
  const enc = (v: number, k: number) => Math.max(0, Math.min(255, (v - 0.5) * k + 128));
  for (let i = 0; i < S * S; i++) {
    px[i * 4] = enc(tooth[i], 420);
    px[i * 4 + 1] = enc(grain[i], 380);
    px[i * 4 + 2] = enc(cloud[i], 420);
  }
  return texture(px, S);
}

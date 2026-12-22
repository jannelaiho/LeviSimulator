import * as THREE from "three";
import { rng } from "../world/util";

const S = 512;

function smoothNoise(rand: () => number, cells: number): (x: number, y: number) => number {
  const g = new Float32Array(cells * cells).map(() => rand());
  return (x, y) => {
    const fx = (((x / S) * cells) % cells) + cells,
      fy = (((y / S) * cells) % cells) + cells;
    const ix = Math.floor(fx),
      iy = Math.floor(fy);
    let tx = fx - ix,
      ty = fy - iy;
    tx = tx * tx * (3 - 2 * tx);
    ty = ty * ty * (3 - 2 * ty);
    const at = (a: number, b: number) => g[(b % cells) * cells + (a % cells)];
    const top = at(ix, iy) + (at(ix + 1, iy) - at(ix, iy)) * tx;
    const bot = at(ix, iy + 1) + (at(ix + 1, iy + 1) - at(ix, iy + 1)) * tx;
    return top + (bot - top) * ty;
  };
}

function slabHeight(rand: () => number): Float32Array {
  const h = new Float32Array(S * S);
  const dent = smoothNoise(rand, 6),
    lump = smoothNoise(rand, 15),
    grog = smoothNoise(rand, 128);
  const scrape = new Float32Array(S);
  for (let i = 0; i < 46; i++) {
    const y = Math.floor(rand() * S),
      w = 1 + rand() * 5,
      deep = 0.5 + rand() * 1.6;
    for (let k = -12; k <= 12; k++) scrape[(y + k + S) % S] -= deep * Math.exp(-((k / w) ** 2));
  }
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const g = grog(x, y);
      const wander = Math.round(y + dent(x, 40) * 22 + S) % S;
      h[y * S + x] = dent(x, y) * 11 + lump(x, y) * 5 + scrape[wander] * lump(y, x) + (g > 0.86 ? -(g - 0.86) * 11 : 0);
    }
  return h;
}

function pour(rand: () => number): Float32Array {
  const n = [5, 13, 34].map((c) => smoothNoise(rand, c));
  return new Float32Array(S * S).map((_, i) => {
    const x = i % S,
      y = Math.floor(i / S);
    return n[0](x, y) * 0.55 + n[1](x, y) * 0.3 + n[2](x, y) * 0.15;
  });
}

/** Distance to the nearest crack of a crazed glaze, 0 on the line. */
function crackle(rand: () => number): Float32Array {
  const pts = Array.from({ length: 84 }, () => [rand() * S, rand() * S]);
  const wx = smoothNoise(rand, 9),
    wy = smoothNoise(rand, 9);
  const out = new Float32Array(S * S);
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const px = x + wx(x, y) * 26,
        py = y + wy(x, y) * 26;
      let a = 1e9,
        b = 1e9;
      for (const p of pts) {
        let dx = Math.abs(px - p[0]) % S,
          dy = Math.abs(py - p[1]) % S;
        if (dx > S / 2) dx = S - dx;
        if (dy > S / 2) dy = S - dy;
        const d = dx * dx + dy * dy;
        if (d < a) {
          b = a;
          a = d;
        } else if (d < b) b = d;
      }
      out[y * S + x] = Math.min(1, (Math.sqrt(b) - Math.sqrt(a)) / 9);
    }
  return out;
}

/** RG: slab slope, B: crackle distance, A: how thick the glaze ran. */
function build(): THREE.DataTexture {
  const rand = rng(1912);
  const h = slabHeight(rand);
  const c = pour(rand);
  const k = crackle(rand);
  const d = new Uint8Array(S * S * 4);
  const at = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)];
  const q = (v: number) => Math.max(0, Math.min(255, Math.round(127.5 + v * 127.5)));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const o = (y * S + x) * 4;
      d[o] = q((at(x - 1, y) - at(x + 1, y)) * 0.62);
      d[o + 1] = q((at(x, y - 1) - at(x, y + 1)) * 0.62);
      d[o + 2] = Math.round(k[y * S + x] * 255);
      d[o + 3] = Math.round(c[y * S + x] * 255);
    }
  const t = new THREE.DataTexture(d, S, S);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = 4;
  t.needsUpdate = true;
  return t;
}

let tex: THREE.DataTexture | null = null;
export function clayTexture(): THREE.DataTexture {
  tex ??= build();
  return tex;
}

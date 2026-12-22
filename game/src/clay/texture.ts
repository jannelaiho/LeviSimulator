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

interface Print {
  x: number;
  y: number;
  a: number;
  rx: number;
  ry: number;
  ph: number;
  deep: number;
}

function clayHeight(rand: () => number): Float32Array {
  const h = new Float32Array(S * S);
  const n1 = smoothNoise(rand, 5),
    n2 = smoothNoise(rand, 11),
    n3 = smoothNoise(rand, 60);
  for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) h[y * S + x] = n1(x, y) * 13 + n2(x, y) * 5 + n3(x, y) * 0.45;
  const prints: Print[] = [];
  for (let i = 0; i < 13; i++)
    prints.push({
      x: rand() * S,
      y: rand() * S,
      a: rand() * Math.PI,
      rx: 34 + rand() * 12,
      ry: 48 + rand() * 18,
      ph: rand() * 6.28,
      deep: 2 + rand() * 3,
    });
  const warp = smoothNoise(rand, 14);
  for (const p of prints) {
    const c = Math.cos(p.a),
      s = Math.sin(p.a);
    const R = Math.ceil(p.ry * 1.15);
    for (let dy = -R; dy <= R; dy++)
      for (let dx = -R; dx <= R; dx++) {
        const u = (dx * c + dy * s) / p.rx,
          v = (-dx * s + dy * c) / p.ry;
        const r = Math.hypot(u, v);
        if (r > 1.12) continue;
        const X = (Math.round(p.x + dx) + S * 2) % S,
          Y = (Math.round(p.y + dy) + S * 2) % S;
        const dish = r < 1 ? -(1 - r * r) * p.deep : 0;
        const lip = Math.exp(-(((r - 1) / 0.07) ** 2)) * 0.7;
        const whorl = Math.hypot(u * p.rx * 1.12, v * p.ry * 0.72 + 9) + warp(X, Y) * 13;
        const ridge = Math.sin((whorl / 7.2) * Math.PI * 2 + p.ph) * 0.62 * Math.max(0, 1 - r ** 4);
        h[Y * S + X] += dish + lip + ridge;
      }
  }
  return h;
}

function cottonHeight(rand: () => number): Float32Array {
  const h = new Float32Array(S * S);
  const bill = [8, 17, 37].map((c) => smoothNoise(rand, c));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      let v = 0,
        a = 0.6;
      for (const b of bill) {
        v += a * b(x, y);
        a *= 0.5;
      }
      h[y * S + x] = v;
    }
  for (let i = 0; i < 3200; i++) {
    let x = rand() * S,
      y = rand() * S,
      a = rand() * 6.28;
    const bend = (rand() - 0.5) * 0.34,
      lift = (rand() < 0.5 ? -1 : 1) * (0.012 + rand() * 0.035);
    const len = 14 + rand() * 34;
    for (let k = 0; k < len; k++) {
      x += Math.cos(a);
      y += Math.sin(a);
      a += bend;
      const o = ((Math.round(y) + S * 4) % S) * S + ((Math.round(x) + S * 4) % S);
      h[o] += lift * Math.sin((k / len) * Math.PI);
    }
  }
  let lo = Infinity,
    hi = -Infinity;
  for (const v of h) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  return h.map((v) => (v - lo) / (hi - lo));
}

/** RG: clay slope, B: clay height, A: cotton height. */
function build(): THREE.DataTexture {
  const rand = rng(1912);
  const h = clayHeight(rand);
  const c = cottonHeight(rand);
  let lo = Infinity,
    hi = -Infinity;
  for (const v of h) {
    lo = Math.min(lo, v);
    hi = Math.max(hi, v);
  }
  const d = new Uint8Array(S * S * 4);
  const at = (x: number, y: number) => h[((y + S) % S) * S + ((x + S) % S)];
  const q = (v: number) => Math.max(0, Math.min(255, Math.round(127.5 + v * 127.5)));
  for (let y = 0; y < S; y++)
    for (let x = 0; x < S; x++) {
      const o = (y * S + x) * 4;
      d[o] = q((at(x - 1, y) - at(x + 1, y)) * 0.62);
      d[o + 1] = q((at(x, y - 1) - at(x, y + 1)) * 0.62);
      d[o + 2] = Math.round((255 * (at(x, y) - lo)) / (hi - lo));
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

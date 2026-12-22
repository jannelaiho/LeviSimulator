import * as THREE from "three";
import { rng } from "../../world/util";

const SIZE = 512;
export const REACH = 1 / 8;
const REACH_PX = SIZE * REACH;

let made: THREE.DataTexture | null = null;

/** Shared by both brushes: painting it takes a fifth of a second. */
export const dabTexture = (): THREE.DataTexture => (made ??= paintDabs());

/** Short loaded dabs of a round brush, laid over each other. RG: way to the dab's middle, B: bristle marks, A: which dab. */
function paintDabs(): THREE.DataTexture {
  const px = new Uint8Array(SIZE * SIZE * 4).fill(128);
  const r = rng(23);
  const enc = (v: number) => Math.round((v / REACH_PX) * 127.5 + 127.5);
  for (let n = 0; n < 2600; n++) {
    const cx = Math.floor(r() * SIZE),
      cy = Math.floor(r() * SIZE);
    const len = 15 + r() * 26,
      wid = 7 + r() * 7;
    const a = (r() - 0.5) * 0.9;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    const bend = (r() - 0.5) * 0.5;
    const id = r() * 255;
    const bristles = Array.from({ length: 12 }, () => r());
    const R = Math.ceil(len + wid);
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const u = (x * ca + y * sa) / len;
        const v = (-x * sa + y * ca) / wid + bend * u * u;
        const b = bristles[Math.min(11, Math.max(0, Math.floor((v * 0.5 + 0.5) * 12)))];
        if (Math.abs(v) > 1 || u < -1 || u > 0.7 + b * 0.3 || u * u * u * u + v * v > 1.1) continue;
        const i = (((cy + y) & (SIZE - 1)) * SIZE + ((cx + x) & (SIZE - 1))) * 4;
        px[i] = enc(-x);
        px[i + 1] = enc(-y);
        px[i + 2] = Math.round(255 * Math.min(1, Math.max(0, 0.5 + (b - 0.5) * 0.7 - u * 0.15)));
        px[i + 3] = id;
      }
  }
  const t = new THREE.DataTexture(px, SIZE, SIZE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

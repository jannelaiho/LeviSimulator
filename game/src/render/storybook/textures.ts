import * as THREE from "three";
import { rng } from "../../world/util";

const SIZE = 1024;
const REACH = SIZE / 8;

/** Strokes of one flat 50 mm brush. RG: offset from this texel to the stroke's middle, B: how much paint the bristles left, A: stroke id. */
export function strokeTexture(): THREE.DataTexture {
  const px = new Uint8Array(SIZE * SIZE * 4).fill(128);
  const r = rng(5);
  const enc = (v: number) => Math.round((v / REACH) * 127.5 + 127.5);
  for (let n = 0; n < 1900; n++) {
    const cx = Math.floor(r() * SIZE),
      cy = Math.floor(r() * SIZE);
    const len = 62 + r() * 44,
      wid = 17 + r() * 5;
    const a = (r() - 0.5) * 0.34;
    const ca = Math.cos(a),
      sa = Math.sin(a);
    const id = r() * 255;
    const bristles = Array.from({ length: 24 }, () => r());
    const R = Math.ceil(len + wid);
    for (let y = -R; y <= R; y++)
      for (let x = -R; x <= R; x++) {
        const u = (x * ca + y * sa) / len,
          v = (-x * sa + y * ca) / wid;
        if (Math.abs(v) > 1 || u < -1) continue;
        const b = bristles[Math.min(23, Math.floor((v * 0.5 + 0.5) * 24))];
        if (u > 0.74 + b * 0.26) continue;
        const i = (((cy + y) & (SIZE - 1)) * SIZE + ((cx + x) & (SIZE - 1))) * 4;
        const dry = Math.max(0, u * 0.55 + 0.1) * (0.4 + b);
        px[i] = enc(-x);
        px[i + 1] = enc(-y);
        px[i + 2] = Math.max(0, Math.min(255, (0.8 + 0.28 * b - dry - 0.12 * Math.pow(Math.abs(v), 8)) * 255));
        px[i + 3] = id;
      }
  }
  const t = new THREE.DataTexture(px, SIZE, SIZE);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.minFilter = t.magFilter = THREE.NearestFilter;
  t.needsUpdate = true;
  return t;
}

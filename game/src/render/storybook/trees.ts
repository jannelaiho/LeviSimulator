import * as THREE from "three";
import { rng } from "../../world/util";

const DARK = new THREE.Color("#101512");
const SNOW = new THREE.Color("#f7f7f4");

/** A Lapland candle spruce: a tall leaning post of short, ragged boughs with snow packed on one side. */
export function storybookSpruce(lod: 0 | 1 | 2): THREE.BufferGeometry {
  const r = rng(12);
  const pos: number[] = [],
    col: number[] = [];
  const tri = (a: number[], b: number[], c: number[], k: THREE.Color) => {
    pos.push(...a, ...b, ...c);
    for (let i = 0; i < 3; i++) col.push(k.r, k.g, k.b);
  };
  const H = 1.62;
  const tiers = lod === 0 ? 13 : lod === 2 ? 9 : 6;
  const seg = lod === 0 ? 7 : lod === 2 ? 5 : 4;
  for (let i = 0; i < tiers; i++) {
    const f = i / tiers;
    const y = 0.05 + f * (H - 0.2);
    const h = (H / tiers) * 1.9;
    const w = (0.125 - 0.085 * f) * (0.72 + r() * 0.62) * (i === 0 ? 0.6 : 1);
    const ox = (r() - 0.5) * 0.03,
      oz = (r() - 0.5) * 0.03;
    const top = [ox * 0.3, y + h, oz * 0.3];
    const ring = Array.from({ length: seg }, (_, s) => {
      const a = (s / seg) * Math.PI * 2 + i;
      const k = w * (0.65 + r() * 0.6);
      return [ox + Math.cos(a) * k, y - r() * 0.05, oz + Math.sin(a) * k];
    });
    for (let s = 0; s < seg; s++) {
      const a = ring[s],
        b = ring[(s + 1) % seg];
      tri(b, a, top, DARK);
      const side = Math.cos((s / seg) * Math.PI * 2 + i);
      if (side > -0.1 && r() < 0.8) {
        const lift = (p: number[], t: number) => [p[0] + (top[0] - p[0]) * t + 0.012, p[1] + (top[1] - p[1]) * t + 0.012, p[2] + (top[2] - p[2]) * t + 0.004];
        const lo = 0.08 + r() * 0.12;
        const a0 = lift(a, lo).map((v, n) => (n === 1 ? v : v * 1.12)),
          b0 = lift(b, lo).map((v, n) => (n === 1 ? v : v * 1.12));
        const a1 = lift(a, 0.55).map((v, n) => (n === 1 ? v : v * 1.12)),
          b1 = lift(b, 0.55).map((v, n) => (n === 1 ? v : v * 1.12));
        tri(b0, a0, a1, SNOW);
        tri(b0, a1, b1, SNOW);
      }
    }
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.computeVertexNormals();
  g.computeBoundingSphere();
  return g;
}

export const STORY_TREE_COLOR = `#include <color_vertex>
#ifdef USE_COLOR
vColor.rgb = color.rgb;
#endif`;

export const STORY_TREE_SHAPE = `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  float th = treeHash(instanceMatrix[3].xz);
  transformed.y *= 0.72 + 0.5 * fract(th * 5.3);
  transformed.x += (fract(th * 13.7) - 0.5) * 0.3 * position.y * position.y * 0.6;
  transformed.z += (fract(th * 7.1) - 0.5) * 0.12 * position.y;
}
#endif`;

export function paintSpruceCard(x: CanvasRenderingContext2D, W: number, H: number): void {
  const r = rng(77);
  x.clearRect(0, 0, W, H);
  for (let i = 0; i < 15; i++) {
    const f = i / 14;
    const w = W * (0.62 - 0.5 * f) * (0.7 + r() * 0.5),
      y = H - f * (H - 26);
    const cx = W / 2 + (r() - 0.5) * 10;
    x.fillStyle = "#101512";
    x.fillRect(cx - w / 2, y - 26, w, 27);
    if (i % 3 !== 1) {
      x.fillStyle = "#f7f7f4";
      x.fillRect(cx - w * 0.05, y - 24, w * 0.6, 9);
    }
  }
}

import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { rng } from "../../world/util";

const DEEP = new THREE.Color("#1d4a4c");
const LEAF = new THREE.Color("#3f7f6a");
const SNOW = new THREE.Color("#f7f4ee");
const SHADE = new THREE.Color("#a9bbdd");
const BARK = new THREE.Color("#6b4632");

const bend = (y: number) => 0.05 * y * y * y;

function skirt(y: number, h: number, r: number, seg: number, lobes: number, rot: number, rows: [t: number, k: number, c: THREE.Color][]): THREE.BufferGeometry {
  const pos: number[] = [],
    col: number[] = [],
    idx: number[] = [];
  for (const [t, k, c] of rows)
    for (let s = 0; s <= seg; s++) {
      const a = rot + (s / seg) * Math.PI * 2;
      const wave = Math.pow(Math.abs(Math.sin((a * lobes) / 2)), 0.7);
      const low = 1 - t;
      const rr = r * k * (0.86 + 0.16 * wave * low);
      const yy = y + h * t - low * low * (wave - 0.4) * h * 0.3;
      pos.push(Math.cos(a) * rr + bend(yy), yy, Math.sin(a) * rr);
      col.push(c.r, c.g, c.b);
    }
  const n = seg + 1;
  for (let i = 0; i < rows.length - 1; i++)
    for (let s = 0; s < seg; s++) {
      const a = i * n + s;
      idx.push(a, a + n, a + 1, a + 1, a + n, a + n + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export function storybookSpruce(lod: 0 | 1 | 2): THREE.BufferGeometry {
  const rr = rng(12);
  const tiers = lod === 0 ? 6 : lod === 2 ? 5 : 4;
  const seg = lod === 0 ? 28 : lod === 2 ? 14 : 8;
  const parts: THREE.BufferGeometry[] = [];
  for (let i = 0; i < tiers; i++) {
    const f = i / (tiers - 1);
    const y = 0.09 + 0.7 * Math.pow(f, 0.92);
    const h = 0.3 * (1 - f * 0.36);
    const r = 0.225 * (1 - f * 0.68) * (0.94 + rr() * 0.12);
    const lobes = 7 - Math.round(f * 2);
    const rot = rr() * 6.28;
    parts.push(
      skirt(y, h, r, seg, lobes, rot, [
        [0.1, 0.35, DEEP],
        [0, 1, DEEP],
        [0.13, 0.95, LEAF],
        [0.45, 0.62, LEAF],
        [1, 0.05, LEAF],
      ]),
      skirt(y + h * 0.17, h * 0.88, r * 0.93, seg, lobes, rot + 0.12, [
        [0, 0.8, SHADE],
        [0.07, 0.95, SNOW],
        [0.3, 0.83, SNOW],
        [0.62, 0.5, SNOW],
        [1, 0.03, SNOW],
      ]),
    );
  }
  if (lod === 0) {
    const t = new THREE.CylinderGeometry(0.014, 0.02, 0.18, 9).translate(0, 0.07, 0);
    t.deleteAttribute("uv");
    const n = t.getAttribute("position").count;
    t.setAttribute("color", new THREE.Float32BufferAttribute(Array.from({ length: n }, () => BARK.toArray()).flat(), 3));
    parts.push(t);
  }
  const g = mergeGeometries(parts);
  g.computeBoundingSphere();
  return g;
}

export const STORY_TREE_COLOR = `#include <color_vertex>
#if defined( USE_COLOR ) && defined( USE_INSTANCING_COLOR )
{
  float th = treeHash(instanceMatrix[3].xz);
  float snowy = smoothstep(0.32, 0.5, color.r);
  vec3 tintA = mix(vec3(0.85, 1.0, 1.25), vec3(1.35, 1.12, 0.62), smoothstep(0.35, 1.0, th));
  tintA = mix(tintA, vec3(0.7, 0.85, 1.35), step(th, 0.16));
  float plain = max(snowy, step(color.g * 1.15, color.r));
  vColor.rgb = color.rgb * mix(tintA * (0.8 + 0.45 * fract(th * 7.7)), vec3(1.0), plain);
}
#endif`;

export const STORY_TREE_SHAPE = `#include <begin_vertex>
#ifdef USE_INSTANCING
{
  float th = treeHash(instanceMatrix[3].xz);
  float y2 = position.y * position.y;
  transformed.xz *= 0.92 + 0.34 * fract(th * 5.3);
  transformed.x += (fract(th * 13.7) - 0.5) * 0.12 * y2 + sin(uWind * 1.1 + instanceMatrix[3].x * 0.07) * 0.014 * y2;
  transformed.z += (fract(th * 7.1) - 0.5) * 0.12 * y2;
}
#endif`;

export function paintSpruceCard(x: CanvasRenderingContext2D, W: number, H: number): void {
  const r = rng(77);
  const cx = W / 2;
  x.clearRect(0, 0, W, H);
  x.fillStyle = "#6b4632";
  x.fillRect(cx - 4, H - 30, 8, 30);
  const tier = (yb: number, w: number, h: number, colour: string, lobes: number, dip: number) => {
    x.fillStyle = colour;
    x.beginPath();
    x.moveTo(cx, yb - h);
    x.quadraticCurveTo(cx - w * 0.2, yb - h * 0.4, cx - w / 2, yb);
    for (let k = 0; k < lobes; k++)
      x.quadraticCurveTo(cx - w / 2 + (w * (k + 0.5)) / lobes, yb + dip * (0.8 + r() * 0.5), cx - w / 2 + (w * (k + 1)) / lobes, yb);
    x.quadraticCurveTo(cx + w * 0.2, yb - h * 0.4, cx, yb - h);
    x.fill();
  };
  for (let t = 0; t < 6; t++) {
    const f = t / 5;
    const yb = H - 24 - f * 172,
      w = W * 0.96 * (1 - f * 0.66),
      h = 76 - f * 20;
    tier(yb, w, h, "#2a5f5c", 5, 13);
    tier(yb - 9, w * 0.86, h * 0.9, "#f1efec", 4, 9);
    tier(yb - 26, w * 0.5, h * 0.66, "#fbf8f2", 3, 6);
  }
}

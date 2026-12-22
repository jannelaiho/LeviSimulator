import * as THREE from "three";

type V3 = [number, number, number];
const NEEDLE: V3 = [0.012, 0.02, 0.018];
const SNOW: V3 = [0.84, 0.86, 0.86];
const BARE: V3 = [0.03, 0.03, 0.03];

interface Slab {
  y: number;
  r: number;
  x?: number;
  z?: number;
}

class Mass {
  pos: number[] = [];
  col: number[] = [];
  private tri(a: V3, b: V3, c: V3, k: V3): void {
    this.pos.push(...a, ...b, ...c);
    this.col.push(...k, ...k, ...k);
  }
  /** One closed lump turned from a list of rings; `k` paints each ring gap. */
  turn(rings: Slab[], n: number, k: (i: number) => V3, wob = 0, seed = 0): void {
    const at = (s: Slab, i: number, j: number): V3 => {
      const a = (j / n) * Math.PI * 2;
      const q = s.r * (1 + wob * Math.sin(a * 2 + seed + i * 1.7) + wob * 0.6 * Math.sin(a * 3 - seed * 2 + i));
      return [(s.x ?? 0) + Math.cos(a) * q, s.y, (s.z ?? 0) + Math.sin(a) * q];
    };
    for (let i = 0; i < rings.length - 1; i++)
      for (let j = 0; j < n; j++) {
        const a = at(rings[i], i, j),
          b = at(rings[i], i, (j + 1) % n),
          c = at(rings[i + 1], i + 1, j),
          d = at(rings[i + 1], i + 1, (j + 1) % n);
        this.tri(a, c, b, k(i));
        this.tri(b, c, d, k(i));
      }
  }
  /** A bent rod through the points, thinning to its end. */
  rod(pts: V3[], r0: number, r1: number, k: V3, lift = 0): void {
    for (let i = 0; i < pts.length - 1; i++) {
      const [a, b] = [pts[i], pts[i + 1]];
      const ra = r0 + ((r1 - r0) * i) / (pts.length - 1),
        rb = r0 + ((r1 - r0) * (i + 1)) / (pts.length - 1);
      const d = new THREE.Vector3(b[0] - a[0], b[1] - a[1], b[2] - a[2]).normalize();
      const s = new THREE.Vector3(0, 0, 1).cross(d).normalize();
      const t = d.clone().cross(s);
      const p = (o: V3, r: number, j: number): V3 => {
        const h = (j / 4) * Math.PI * 2;
        const [c, q] = [Math.cos(h) * r, Math.sin(h) * r];
        return [o[0] + s.x * c + t.x * q, o[1] + lift + s.y * c + t.y * q, o[2] + s.z * c + t.z * q];
      };
      for (let j = 0; j < 4; j++) {
        this.tri(p(a, ra, j), p(a, ra, j + 1), p(b, rb, j), k);
        this.tri(p(a, ra, j + 1), p(b, rb, j + 1), p(b, rb, j), k);
      }
    }
  }
  build(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.computeVertexNormals();
    return g;
  }
}

const SHELVES = 7;
/** Candle spruce: Lapland spruces grow as narrow as a post so the snow slides off. */
const candle = (): Slab[] => {
  const out: Slab[] = [{ y: 0.05, r: 0.03 }];
  for (let i = 0; i < SHELVES; i++) {
    const f = i / SHELVES;
    const r = 0.098 * (1 - f ** 1.7 * 0.82) * (i % 2 ? 0.86 : 1.06);
    const y = 0.07 + f * 0.85;
    out.push({ y, r, x: 0.012 * Math.sin(i * 2.1) }, { y: y + 0.075, r: r * 0.5, x: 0.012 * Math.sin(i * 2.1) });
  }
  out.push({ y: 1, r: 0.001 });
  return out;
};
/** Crown-snow spruce of the upper fell: a hooded lump whose top has folded over. */
const hooded: Slab[] = [
  { y: 0, r: 0.1 },
  { y: 0.14, r: 0.17 },
  { y: 0.34, r: 0.15, x: 0.01 },
  { y: 0.44, r: 0.105, x: 0.02 },
  { y: 0.54, r: 0.135, x: 0.03 },
  { y: 0.7, r: 0.11, x: 0.045 },
  { y: 0.77, r: 0.08, x: 0.06 },
  { y: 0.86, r: 0.09, x: 0.1 },
  { y: 0.95, r: 0.06, x: 0.14 },
  { y: 0.98, r: 0.001, x: 0.16 },
];
const ARCHES: [number, number, number][] = [
  [0, 0.86, 0.34],
  [2.3, 0.6, 0.3],
  [4.4, 0.42, 0.24],
];
const arch = (a: number, h: number, w: number): V3[] => {
  const pts: V3[] = [];
  for (let i = 0; i <= 8; i++) {
    const t = i / 8;
    const x = w * (1 - Math.cos(t * Math.PI)) * 0.75;
    pts.push([Math.cos(a) * x, h * Math.sin(Math.min(1, t * 1.08) * Math.PI * 0.94) ** 0.8, Math.sin(a) * x]);
  }
  return pts;
};
const PADS: [number, number, number, number][] = [
  [0.05, 0.7, 0, 0.13],
  [-0.06, 0.82, 0.02, 0.15],
  [0.02, 0.93, -0.02, 0.1],
];

export function printTree(type: 0 | 1 | 2 | 3, far = false): THREE.BufferGeometry {
  const m = new Mass();
  const n = far ? 5 : 9;
  if (type === 0) m.turn(candle(), n, (i) => (i % 2 ? SNOW : NEEDLE), 0.14, 1);
  else if (type === 1) m.turn(hooded, n, (i) => (i === 0 || i === 3 || i === 6 ? NEEDLE : SNOW), 0.08, 2);
  else if (type === 2) {
    m.rod(
      [
        [0, 0, 0],
        [0.015, 0.4, 0],
        [-0.01, 0.7, 0],
        [0, 0.95, 0],
      ],
      0.02,
      0.01,
      BARE,
    );
    for (const [x, y, z, r] of PADS)
      m.turn(
        [
          { y: y - 0.02, r: r * 0.5, x, z },
          { y, r, x, z },
          { y: y + 0.045, r: r * 0.8, x, z },
          { y: y + 0.06, r: 0.001, x, z },
        ],
        n,
        (i) => (i === 2 ? SNOW : NEEDLE),
        0.15,
        y * 9,
      );
  } else for (const [a, h, w] of ARCHES) m.rod(arch(a, h, w), 0.014, 0.005, h > 0.8 ? SNOW : BARE);
  return m.build();
}

export function printCandleParts(): { snow: THREE.BufferGeometry; needle: THREE.BufferGeometry } {
  const part = (odd: number) => {
    const rings = candle();
    const m = new Mass();
    for (let i = 0; i < rings.length - 1; i++) if (i % 2 === odd) m.turn([rings[i], rings[i + 1]], 14, () => SNOW, 0.0, 0);
    const g = m.build();
    g.deleteAttribute("color");
    return g;
  };
  return { snow: part(1), needle: part(0) };
}

export function printImpostor(): THREE.CanvasTexture {
  const W = 128,
    H = 256;
  const cv = document.createElement("canvas");
  cv.width = W * 4;
  cv.height = H;
  const x = cv.getContext("2d")!;
  const K = 1 / 0.46;
  const css = (c: V3) => (c === SNOW ? "#eceeee" : "#1c1f1e");
  const side = (rings: Slab[], cx: number, k: (i: number) => V3) => {
    for (let i = 0; i < rings.length - 1; i++) {
      const [a, b] = [rings[i], rings[i + 1]];
      x.fillStyle = css(k(i));
      x.beginPath();
      x.moveTo(cx + ((a.x ?? 0) - a.r) * K * W, H * (1 - a.y) + 0.5);
      x.lineTo(cx + ((b.x ?? 0) - b.r) * K * W, H * (1 - b.y));
      x.lineTo(cx + ((b.x ?? 0) + b.r) * K * W, H * (1 - b.y));
      x.lineTo(cx + ((a.x ?? 0) + a.r) * K * W, H * (1 - a.y) + 0.5);
      x.fill();
    }
  };
  side(candle(), W / 2, (i) => (i % 2 ? SNOW : NEEDLE));
  side(hooded, W * 1.5, (i) => (i === 0 || i === 3 || i === 6 ? NEEDLE : SNOW));
  x.fillStyle = css(BARE);
  x.fillRect(W * 2.5 - 4, H * 0.05, 7, H);
  for (const [ox, y, , r] of PADS) {
    x.fillStyle = css(NEEDLE);
    x.fillRect(W * 2.5 + (ox - r) * K * W, H * (1 - y - 0.03), r * 2 * K * W, H * 0.045);
    x.fillStyle = css(SNOW);
    x.fillRect(W * 2.5 + (ox - r * 0.85) * K * W, H * (1 - y - 0.055), r * 1.7 * K * W, H * 0.03);
  }
  x.lineWidth = 5;
  ARCHES.forEach(([a, h, w], i) => {
    x.strokeStyle = css(h > 0.8 ? SNOW : BARE);
    x.beginPath();
    for (const [px, py] of arch(a, h, w * 0.7)) x.lineTo(W * (3.35 + i * 0.1) + px * W, H * (1 - py));
    x.stroke();
  });
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

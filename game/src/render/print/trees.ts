import * as THREE from "three";

const DARK = [0.012, 0.03, 0.028];
const SNOW = [0.86, 0.88, 0.9];
const TRUNK = [0.03, 0.03, 0.04];
const PINE = [0.42, 0.09, 0.03];

class Cut {
  pos: number[] = [];
  col: number[] = [];
  tri(a: number[], b: number[], c: number[], k: number[]): void {
    this.pos.push(...a, ...b, ...c);
    this.col.push(...k, ...k, ...k);
  }
  /** A saw-toothed skirt: the points alternate between long and short, like gouge cuts in a block. */
  skirt(r: number, y: number, h: number, teeth: number, rot: number, k: number[], bite = 0.62, ox = 0, oz = 0, under = true): void {
    const n = teeth * 2;
    const at = (i: number) => {
      const a = (i / n) * Math.PI * 2 + rot;
      const long = i % 2 === 0;
      const q = r * (long ? 1 : bite);
      return [ox + Math.cos(a) * q, y + (long ? 0 : h * 0.22), oz + Math.sin(a) * q];
    };
    for (let i = 0; i < n; i++) {
      this.tri([ox, y + h, oz], at(i + 1), at(i), k);
      if (under) this.tri([ox, y + h * 0.2, oz], at(i), at(i + 1), DARK);
    }
  }
  post(r: number, y0: number, y1: number, k: number[], ox = 0, oz = 0, tx = ox, tz = oz): void {
    const n = 5;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2,
        b = ((i + 1) / n) * Math.PI * 2;
      const p = (t: number, x: number, z: number, y: number, q: number) => [x + Math.cos(t) * q, y, z + Math.sin(t) * q];
      this.tri(p(a, ox, oz, y0, r), p(a, tx, tz, y1, r * 0.6), p(b, ox, oz, y0, r), k);
      this.tri(p(b, ox, oz, y0, r), p(a, tx, tz, y1, r * 0.6), p(b, tx, tz, y1, r * 0.6), k);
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

export function printTree(type: 0 | 1 | 2 | 3, far = false): THREE.BufferGeometry {
  const c = new Cut();
  if (type === 0 || type === 1) {
    const tiers = type === 0 ? 6 : 5;
    const R = type === 0 ? 0.23 : 0.2;
    c.post(0.018, 0, 0.16, TRUNK);
    for (let t = 0; t < tiers; t++) {
      const f = t / tiers;
      const r = R * (1 - f * 0.86);
      const h = 0.34 - f * 0.12;
      const y = 0.1 + f * 0.78;
      c.skirt(r, y, h, far ? 4 : 6, t * 0.9, DARK, 0.62, 0, 0, !far);
      const cap = type === 0 ? 0.55 : 0.78;
      c.skirt(r * cap, y + h * (type === 0 ? 0.4 : 0.17), h * (type === 0 ? 0.64 : 0.88), far ? 3 : 5, t * 0.9 + 0.5, SNOW, 0.45, r * 0.05, r * 0.05, false);
    }
  } else if (type === 2) {
    c.post(0.022, 0, 0.82, PINE);
    const pads = [
      [0.06, 0.55, 0.02, 0.13],
      [-0.07, 0.65, -0.03, 0.14],
      [0.05, 0.76, -0.04, 0.13],
      [-0.01, 0.86, 0.02, 0.11],
    ];
    pads.forEach(([x, y, z, r], i) => {
      c.skirt(r, y, 0.12, 5, i, DARK, 0.75, x, z);
      c.skirt(r * 0.8, y + 0.045, 0.09, 4, i + 0.4, SNOW, 0.6, x, z, false);
    });
  } else {
    c.post(0.016, 0, 0.95, SNOW);
    for (let i = 0; i < 9; i++) {
      const a = i * 2.4,
        y = 0.3 + i * 0.065,
        l = 0.2 - i * 0.013;
      c.post(0.007, y, y + l * 1.25, TRUNK, 0, 0, Math.cos(a) * l, Math.sin(a) * l);
      c.post(0.005, y + l * 0.5, y + l * 1.5, TRUNK, Math.cos(a) * l * 0.45, Math.sin(a) * l * 0.45, Math.cos(a + 0.7) * l * 0.8, Math.sin(a + 0.7) * l * 0.8);
    }
  }
  return c.build();
}

export function printImpostor(): THREE.CanvasTexture {
  const W = 128,
    H = 256;
  const cv = document.createElement("canvas");
  cv.width = W * 4;
  cv.height = H;
  const x = cv.getContext("2d")!;
  const zig = (cx: number, y: number, w: number, h: number, n: number, fill: string) => {
    x.fillStyle = fill;
    x.beginPath();
    x.moveTo(cx, y - h);
    for (let i = 0; i <= n * 2; i++) x.lineTo(cx + w / 2 - (w * i) / (n * 2), y - (i % 2 ? h * 0.2 : 0));
    x.fill();
  };
  for (const t of [0, 1]) {
    const cx = W * t + W / 2;
    for (let k = 0; k < 6; k++) {
      const f = k / 6,
        w = W * (t ? 0.78 : 0.84) * (1 - f * 0.86),
        h = H * (0.32 - f * 0.12),
        y = H * (0.92 - f * 0.78);
      zig(cx, y, w, h, 4, "#1c2f2d");
      zig(cx - w * 0.06, y - h * (t ? 0.17 : 0.42), w * (t ? 0.82 : 0.55), h * (t ? 0.8 : 0.56), 3, "#eef0f2");
    }
  }
  const px = W * 2.5;
  x.fillStyle = "#20242c";
  x.fillRect(px - 4, H * 0.2, 8, H * 0.8);
  for (const [ox, y, w] of [
    [12, 0.46, 66],
    [-14, 0.36, 72],
    [10, 0.25, 64],
    [0, 0.14, 52],
  ]) {
    zig(px + ox, H * y, w, 32, 3, "#1c2f2d");
    zig(px + ox, H * y - 12, w * 0.8, 22, 2, "#eef0f2");
  }
  const bx = W * 3.5;
  x.strokeStyle = "#20242c";
  x.lineWidth = 4;
  for (let i = 0; i < 12; i++) {
    const s = i % 2 ? 1 : -1,
      y = H * (0.75 - i * 0.05),
      l = 52 - i * 3;
    x.beginPath();
    x.moveTo(bx, y);
    x.lineTo(bx + s * l * 0.8, y - l);
    x.stroke();
  }
  x.fillStyle = "#eef0f2";
  x.fillRect(bx - 4, 12, 8, H - 12);
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

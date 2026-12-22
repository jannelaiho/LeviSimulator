import * as THREE from "three";
import { rng } from "../world/util";

const GREENS = ["#3b6b4a", "#4a7a55", "#325c46"].map((c) => new THREE.Color(c));
const COTTON = new THREE.Color("#f2f1ec");
const BROWN = new THREE.Color("#8a5232");
const ORANGE_BARK = new THREE.Color("#b9683a");
const BIRCH = new THREE.Color("#e9e2d2");
const BAND = new THREE.Color("#3a3230");
const BUD = new THREE.Color("#a8553f");

class Clay {
  pos: number[] = [];
  nor: number[] = [];
  col: number[] = [];
  idx: number[] = [];

  add(g: THREE.BufferGeometry, c: THREE.Color): void {
    const p = g.getAttribute("position"),
      n = g.getAttribute("normal"),
      base = this.pos.length / 3;
    for (let i = 0; i < p.count; i++) {
      this.pos.push(p.getX(i), p.getY(i), p.getZ(i));
      this.nor.push(n.getX(i), n.getY(i), n.getZ(i));
      this.col.push(c.r, c.g, c.b);
    }
    for (const k of g.index!.array) this.idx.push(base + k);
  }

  lathe(rows: [number, number][], segs: number, c: THREE.Color, squish: (a: number) => number, ox = 0, oz = 0): void {
    const g = new THREE.LatheGeometry(
      rows.map(([r, y]) => new THREE.Vector2(r, y)),
      segs,
    );
    const p = g.getAttribute("position");
    for (let i = 0; i < p.count; i++) {
      const x = p.getX(i),
        z = p.getZ(i),
        k = squish(Math.atan2(z, x));
      p.setXYZ(i, x * k + ox, p.getY(i), z * k + oz);
    }
    g.computeVertexNormals();
    const n = g.getAttribute("normal");
    for (let r = 0; r < rows.length; r++) {
      const b = segs * rows.length + r;
      n.setXYZ(b, n.getX(r), n.getY(r), n.getZ(r));
    }
    this.add(g, c);
  }

  ball(x: number, y: number, z: number, r: number, c: THREE.Color, flat = 0.75, w = 8, h = 5): void {
    this.add(new THREE.SphereGeometry(r, w, h).scale(1, flat, 1).translate(x, y, z), c);
  }

  stick(a: number[], b: number[], r0: number, r1: number, c: THREE.Color, segs = 5): void {
    const A = new THREE.Vector3(...a),
      B = new THREE.Vector3(...b),
      d = B.clone().sub(A);
    const g = new THREE.CylinderGeometry(r1, r0, d.length(), segs, 1).applyQuaternion(
      new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()),
    );
    this.add(g.translate((a[0] + b[0]) / 2, (a[1] + b[1]) / 2, (a[2] + b[2]) / 2), c);
  }

  geometry(): THREE.BufferGeometry {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("normal", new THREE.Float32BufferAttribute(this.nor, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(this.col, 3));
    g.setIndex(this.idx);
    g.computeBoundingSphere();
    return g;
  }
}

function spruce(g: Clay, lod: number): void {
  const rr = rng(77);
  const hero = lod === 3;
  const tiers = hero ? 7 : lod === 0 ? 5 : lod === 2 ? 4 : 3;
  const segs = hero ? 44 : lod === 0 ? 16 : lod === 2 ? 9 : 6;
  const lobes = hero ? 11 : 5;
  if (lod !== 1)
    g.lathe(
      [
        [0.036, 0],
        [0.03, 0.06],
        [0.03, 0.16],
      ],
      7,
      BROWN,
      () => 1,
    );
  for (let k = 0; k < tiers; k++) {
    const f = k / (tiers - 1);
    const R = 0.205 * (1 - f * 0.66),
      y = 0.1 + f * 0.62,
      h = (0.95 - y) * (k === tiers - 1 ? 1 : hero ? 0.46 : 0.62);
    const ph = rr() * 6.28;
    const wob = (a: number) => 1 + 0.05 * Math.sin(a * 3 + ph) + (lod === 1 ? 0 : 0.075) * Math.sin(a * lobes - ph);
    const rows: [number, number][] =
      lod === 1
        ? [
            [R * 0.6, y],
            [R, y + h * 0.1],
            [0.004, y + h],
          ]
        : [
            [R * 0.3, y + h * 0.1],
            [R * 0.86, y - h * 0.03],
            [R, y + h * 0.07],
            [R * 0.93, y + h * 0.18],
            [R * 0.55, y + h * 0.5],
            [R * 0.22, y + h * 0.84],
            [0.003, y + h * 0.93],
          ];
    g.lathe(rows, segs, GREENS[k % 3], wob);
    if (lod === 1) {
      g.lathe(
        [
          [R * 0.72, y + h * 0.42],
          [0.004, y + h * 1.04],
        ],
        segs,
        COTTON,
        wob,
      );
      continue;
    }
    const n = hero ? 9 - Math.floor(f * 5) : lod === 0 ? 6 - Math.floor(f * 3) : 3;
    for (let i = 0; i < n; i++) {
      const a = ph + (i / n) * 6.28 + rr() * 0.6,
        t = 0.24 + rr() * 0.16,
        r = R * (0.93 - t * 0.85) * wob(a);
      const fluffs = hero ? 5 : 1;
      for (let j = 0; j < fluffs; j++) {
        const b = a + (hero ? (j - 2) * 0.16 : 0),
          q = r * (hero ? 0.96 + 0.05 * (j % 2) : 1),
          size = R * (hero ? 0.13 + rr() * 0.07 : 0.3 + rr() * 0.14);
        g.ball(
          Math.cos(b) * q,
          y + h * (t + 0.04) + (hero ? (rr() - 0.4) * 0.02 : 0),
          Math.sin(b) * q,
          size,
          COTTON,
          hero ? 0.72 : 0.55,
          hero ? 12 : lod === 0 ? 7 : 5,
          hero ? 8 : lod === 0 ? 4 : 2,
        );
      }
    }
  }
  g.ball(0, 0.95, 0, 0.034, COTTON, 1.1, 7, 5);
}

function cottonSpruce(g: Clay, lod: number): void {
  const rr = rng(31);
  const n = lod === 0 ? 22 : lod === 2 ? 12 : 5;
  g.lathe(
    [
      [0.2, 0.02],
      [0.17, 0.4],
      [0.1, 0.78],
      [0.01, 0.98],
    ],
    lod === 0 ? 9 : 6,
    GREENS[2],
    () => 1,
  );
  for (let i = 0; i < n; i++) {
    const f = i / n,
      a = i * 2.4 + rr() * 0.5,
      R = 0.19 * (1 - f * 0.72) * (lod === 1 ? 0.5 : 1);
    g.ball(
      Math.cos(a) * R,
      0.09 + f * 0.8,
      Math.sin(a) * R,
      (0.13 - f * 0.06) * (lod === 0 ? 1 : lod === 2 ? 1.25 : 1.7),
      COTTON,
      0.8,
      lod === 0 ? 8 : 5,
      lod === 0 ? 5 : 3,
    );
  }
  if (lod !== 1) g.ball(0, 0.94, 0, 0.055, COTTON, 1.1, 7, 5);
}

function pine(g: Clay, lod: number): void {
  const rr = rng(12);
  const segs = lod === 0 ? 8 : 5;
  g.lathe(
    [
      [0.034, 0],
      [0.026, 0.3],
      [0.021, 0.6],
      [0.012, 0.9],
    ],
    segs,
    ORANGE_BARK,
    () => 1,
  );
  const n = lod === 0 ? 8 : lod === 2 ? 6 : 4;
  for (let i = 0; i < n; i++) {
    const f = i / (n - 1),
      a = i * 2.4 + rr(),
      off = (1 - f) * 0.1,
      r = 0.105 - f * 0.035 + rr() * 0.02,
      y = 0.5 + f * 0.4,
      x = Math.cos(a) * off,
      z = Math.sin(a) * off;
    if (lod === 0) g.stick([0, y - 0.09, 0], [x, y, z], 0.013, 0.009, ORANGE_BARK);
    g.ball(x, y, z, r, GREENS[i % 3], 0.62, lod === 0 ? 10 : 5, lod === 0 ? 6 : 3);
    g.ball(x, y + r * 0.42, z, r * 0.74, COTTON, 0.42, lod === 0 ? 8 : 4, lod === 0 ? 4 : 2);
  }
}

function birch(g: Clay, lod: number): void {
  const rr = rng(5);
  const segs = lod === 0 ? 8 : 4,
    parts = lod === 0 ? 7 : 1;
  for (let k = 0; k < parts; k++) {
    const y0 = (k / parts) * 0.86,
      y1 = ((k + 1) / parts) * 0.86,
      r = (y: number) => 0.026 - y * 0.017;
    g.stick([0, y0, 0], [0, y1, 0], r(y0), r(y1), BIRCH, segs);
    if (lod === 0) g.ball(r(y0) * 0.55, y0 + 0.05, 0, r(y0) * 0.72, BAND, 0.4, 6, 4);
  }
  const n = lod === 0 ? 11 : lod === 2 ? 8 : 5;
  for (let i = 0; i < n; i++) {
    const f = i / n,
      a = i * 2.4 + rr() * 0.4,
      y = 0.34 + f * 0.5,
      L = 0.19 * (1 - f * 0.55);
    const tip = [Math.cos(a) * L, y + L * (0.7 + rr() * 0.4), Math.sin(a) * L];
    g.stick([0, y, 0], tip, 0.0085, 0.005, BUD, lod === 0 ? 5 : 3);
    if (lod !== 1) g.ball(tip[0], tip[1], tip[2], 0.021 + rr() * 0.012, COTTON, 0.85, 6, 4);
  }
}

export function clayTree(type: number, lod: 0 | 1 | 2 | 3): THREE.BufferGeometry {
  const g = new Clay();
  [spruce, cottonSpruce, pine, birch][type](g, lod);
  return g.geometry();
}

export function clayTreeCard(x: CanvasRenderingContext2D, W: number, H: number): void {
  const fill = (c: THREE.Color) => (x.fillStyle = `#${c.getHexString()}`);
  const blob = (cx: number, cy: number, rx: number, ry: number) => {
    x.beginPath();
    x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    x.fill();
  };
  for (let k = 0; k < 4; k++) {
    const f = k / 3,
      w = W * 0.46 * (1 - f * 0.62),
      y = H - 26 - f * 150;
    fill(GREENS[k % 3]);
    x.beginPath();
    x.moveTo(W / 2, y - 82 + f * 20);
    x.quadraticCurveTo(W / 2 - w * 0.4, y - 30, W / 2 - w, y);
    x.quadraticCurveTo(W / 2, y + 16, W / 2 + w, y);
    x.quadraticCurveTo(W / 2 + w * 0.4, y - 30, W / 2, y - 82 + f * 20);
    x.fill();
    fill(COTTON);
    for (let i = -1; i <= 1; i++) blob(W / 2 + i * w * 0.5, y - 24 + Math.abs(i) * 7, w * 0.32, 9);
  }
  fill(GREENS[2]);
  blob(W * 1.5, H - 60, W * 0.38, 58);
  fill(COTTON);
  for (let k = 0; k < 9; k++) blob(W * 1.5 + (k % 2 ? 14 : -14) * (1 - k / 12), H - 26 - k * 25, W * 0.44 * (1 - k * 0.082), 25);
  fill(ORANGE_BARK);
  x.fillRect(W * 2.5 - 4, H - 190, 8, 190);
  for (let k = 0; k < 4; k++) {
    const cx = W * 2.5 + (k % 2 ? 14 : -14) * (1 - k / 4),
      cy = H - 120 - k * 32;
    fill(GREENS[k % 3]);
    blob(cx, cy, 40 - k * 5, 21);
    fill(COTTON);
    blob(cx, cy - 11, 31 - k * 4, 10);
  }
  fill(BIRCH);
  x.fillRect(W * 3.5 - 4, H - 215, 8, 215);
  x.strokeStyle = `#${BUD.getHexString()}`;
  x.lineWidth = 4;
  for (let k = 0; k < 8; k++) {
    const s = k % 2 ? 1 : -1,
      y = H - 95 - k * 15,
      L = 42 - k * 3;
    x.beginPath();
    x.moveTo(W * 3.5, y);
    x.lineTo(W * 3.5 + s * L, y - L);
    x.stroke();
    fill(COTTON);
    blob(W * 3.5 + s * L, y - L, 7, 6);
  }
}

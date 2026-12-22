import * as THREE from "three";
import { rng } from "../world/util";

const GREEN = new THREE.Color("#2c5a3e");
const TIN = new THREE.Color("#f2f1ec");
const RAW = new THREE.Color("#8a4a2c");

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

type Profile = (t: number) => number;

/** A pillar built up from coils: white glaze sits on each coil, dark clay shows in the seams. */
function coils(g: Clay, n: number, segs: number, fine: boolean, y0: number, y1: number, R: Profile, green: THREE.Color, seed: number): void {
  const rr = rng(seed);
  let y = y0;
  for (let i = 0; i < n; i++) {
    const h = ((y1 - y0) / n) * (0.8 + rr() * 0.4) * (i === n - 1 ? 1.3 : 1),
      r = R((i + 0.5) / n) * (0.9 + rr() * 0.2);
    const ph = rr() * 6.28,
      ox = (rr() - 0.5) * r * 0.3,
      oz = (rr() - 0.5) * r * 0.3;
    const wob = (a: number) => 1 + 0.07 * Math.sin(a * 2 + ph) + 0.04 * Math.sin(a * 3 - ph);
    g.lathe(
      fine
        ? [
            [r * 0.4, y - h * 0.3],
            [r * 0.94, y - h * 0.12],
            [r, y + h * 0.5],
          ]
        : [
            [r * 0.5, y - h * 0.3],
            [r, y + h * 0.4],
          ],
      segs,
      green,
      wob,
      ox,
      oz,
    );
    g.lathe(
      fine
        ? [
            [r, y + h * 0.5],
            [r * 0.88, y + h * 0.84],
            [r * 0.5, y + h * 1.0],
            [0.002, y + h * 1.04],
          ]
        : [
            [r, y + h * 0.4],
            [0.002, y + h * 1.1],
          ],
      segs,
      TIN,
      wob,
      ox,
      oz,
    );
    y += h * 0.93;
  }
}

const COILS = [15, 5, 9, 15];
const SEGS = [9, 5, 7, 30];

function spruce(g: Clay, lod: number): void {
  if (lod !== 1) g.stick([0, 0, 0], [0, 0.12, 0], 0.04, 0.036, RAW, 7);
  coils(g, COILS[lod], SEGS[lod], lod === 0 || lod === 3, 0.09, 0.97, (t) => 0.15 * (1 - t) ** 0.8 + 0.022, GREEN, 77);
}

function tykky(g: Clay, lod: number): void {
  coils(g, Math.ceil(COILS[lod] * 0.6), SEGS[lod], lod === 0, 0.0, 0.93, (t) => 0.15 - 0.07 * t + 0.035 * Math.sin(t * 9), GREEN, 31);
}

function pine(g: Clay, lod: number): void {
  const segs = SEGS[lod];
  g.stick([0, 0, 0], [0.05, 0.45, 0.02], 0.034, 0.027, RAW, segs);
  g.stick([0.05, 0.45, 0.02], [0.0, 0.9, 0], 0.027, 0.016, RAW, segs);
  const plates = [
    [0.13, 0.56, 0.05, 0.13],
    [-0.09, 0.68, -0.05, 0.15],
    [0.07, 0.8, -0.03, 0.12],
    [-0.01, 0.92, 0.01, 0.1],
  ];
  for (const [x, y, z, r] of lod === 1 ? plates.slice(1) : plates) {
    g.lathe(
      [
        [0.01, y - 0.05],
        [r * 0.7, y - 0.03],
        [r, y + 0.012],
      ],
      segs,
      GREEN,
      () => 1,
      x,
      z,
    );
    g.lathe(
      [
        [r, y + 0.012],
        [r * 0.8, y + 0.035],
        [0.002, y + 0.045],
      ],
      segs,
      TIN,
      () => 1,
      x,
      z,
    );
  }
}

function birch(g: Clay, lod: number): void {
  const segs = lod === 0 ? 6 : 3;
  const fork = (x: number, y: number, z: number, a: number, up: number, L: number, r: number, left: number): void => {
    const tip = [x + Math.cos(a) * L * (1 - up), y + L * up, z + Math.sin(a) * L * (1 - up)];
    g.stick([x, y, z], tip, r, r * 0.72, left > 1 ? TIN : RAW, segs);
    if (!left) return;
    fork(tip[0], tip[1], tip[2], a + 0.9, up * 0.88, L * 0.72, r * 0.68, left - 1);
    fork(tip[0], tip[1], tip[2], a - 2.1, up * 0.94, L * 0.66, r * 0.62, left - 1);
  };
  fork(0, 0, 0, 0.4, 0.97, 0.36, 0.028, lod === 0 ? 4 : 3);
}

const BEND = [0.11, 0.26, 0, 0.05];
export function clayTree(type: number, lod: 0 | 1 | 2 | 3): THREE.BufferGeometry {
  const g = new Clay();
  [spruce, tykky, pine, birch][type](g, lod);
  const bend = lod === 3 ? 0 : BEND[type];
  for (let i = 0; i < g.pos.length; i += 3) g.pos[i] += bend * g.pos[i + 1] ** 3;
  return g.geometry();
}

export function clayTreeCard(x: CanvasRenderingContext2D, W: number, H: number): void {
  const fill = (c: THREE.Color) => (x.fillStyle = `#${c.getHexString()}`);
  const coil = (cx: number, cy: number, rx: number, ry: number) => {
    fill(GREEN);
    x.beginPath();
    x.ellipse(cx, cy, rx, ry, 0, 0, Math.PI * 2);
    x.fill();
    fill(TIN);
    x.beginPath();
    x.ellipse(cx, cy, rx, ry, 0, Math.PI, Math.PI * 2);
    x.fill();
  };
  for (let k = 0; k < 14; k++) {
    const t = k / 13;
    coil(W * 0.5 + 10 * t ** 3, H - 14 - t * 212, W * (0.4 * (1 - t) ** 0.8 + 0.06), 12);
  }
  for (let k = 0; k < 9; k++) {
    const t = k / 8;
    coil(W * 1.4 + 24 * t ** 3, H - 16 - t * 200, W * (0.36 - 0.17 * t), 17);
  }
  fill(RAW);
  x.fillRect(W * 2.5 - 5, H - 215, 10, 215);
  for (const [dx, y, r] of [
    [16, 128, 26],
    [-14, 160, 30],
    [8, 190, 24],
    [0, 220, 20],
  ])
    coil(W * 2.5 + dx, H - y, r, 9);
  const fork = (px: number, py: number, a: number, L: number, w: number): void => {
    if (L < 9) return;
    const qx = px + Math.sin(a) * L,
      qy = py - Math.cos(a) * L;
    x.strokeStyle = `#${(L > 40 ? TIN : RAW).getHexString()}`;
    x.lineWidth = w;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(qx, qy);
    x.stroke();
    fork(qx, qy, a + 0.42, L * 0.68, w * 0.7);
    fork(qx, qy, a - 0.36, L * 0.68, w * 0.7);
  };
  fork(W * 3.5, H, 0.04, 82, 9);
}

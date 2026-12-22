import * as THREE from "three";

const INK = [0.006, 0.007, 0.008];
const SNOW = [0.88, 0.9, 0.92];
type V = [number, number, number];

/** Sideways droop of a snow-loaded stem at height t (0 to 1), in tree heights. */
export function droop(t: number): number {
  return 0.24 * t ** 3.2;
}
const drop = (t: number) => t - 0.09 * t ** 6;

class Lumps {
  pos: number[] = [];
  col: number[] = [];
  tri(a: V, b: V, c: V, k: number[]): void {
    this.pos.push(...a, ...b, ...c);
    this.col.push(...k, ...k, ...k);
  }
  tube(at: (t: number) => V, r: (t: number) => number, n: number, seg: number, k: number[]): void {
    const p = (i: number, j: number): V => {
      const [x, y, z] = at(i / n),
        a = (j / Math.max(2, seg)) * Math.PI * 2,
        q = r(i / n);
      return [x + Math.cos(a) * q, y, z + Math.sin(a) * q];
    };
    for (let i = 0; i < n; i++)
      for (let j = 0; j < seg; j++) {
        this.tri(p(i, j), p(i + 1, j), p(i, j + 1), k);
        this.tri(p(i, j + 1), p(i + 1, j), p(i + 1, j + 1), k);
      }
  }
  /** A ragged black skirt with an off-centre load of snow slumped over it. */
  bough(c: V, r: number, h: number, seg: number, turn: number, load: number, round: boolean): void {
    const [x, y, z] = c;
    const rim = (j: number, k: number, dy: number, jag: number): V => {
      const a = (j / seg) * Math.PI * 2 + turn;
      const lop = 1 + 0.28 * Math.cos(a - turn * 2.3);
      const q = r * k * lop * (j % 2 ? 1 - jag : 1);
      return [x + Math.cos(a) * q, y + dy - 0.35 * h * (lop - 0.72) + (j % 2 ? jag * h * 0.5 : 0), z + Math.sin(a) * q];
    };
    const top: V = [x, y + h * 0.8, z];
    const crown: V = [x + r * 0.08, y + h, z];
    for (let j = 0; j < seg; j++) {
      this.tri(top, rim(j + 1, 1, 0, 0.4), rim(j, 1, 0, 0.4), INK);
      const a = rim(j, load, h * 0.42, 0.12),
        b = rim(j + 1, load, h * 0.42, 0.12);
      if (!round) {
        this.tri(crown, b, a, SNOW);
        continue;
      }
      const A = rim(j, load * 0.66, h * 0.8, 0),
        B = rim(j + 1, load * 0.66, h * 0.8, 0);
      this.tri(crown, B, A, SNOW);
      this.tri(A, B, a, SNOW);
      this.tri(a, B, b, SNOW);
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

const stem = (t: number): V => [droop(t), drop(t), 0];

function lance(c: Lumps, tiers: number, r: number, seg: number, load: number, round: boolean): void {
  c.tube(stem, (t) => 0.014 * (1 - t * 0.8), round ? 4 : 1, 3, INK);
  for (let i = 0; i < tiers; i++) {
    const t = 0.1 + (0.84 * i) / (tiers - 1);
    const q = r * (1 - 0.68 * t) * (0.86 + 0.28 * ((i * 0.618) % 1));
    c.bough(stem(t), q, (2.3 / tiers) * (1 - 0.3 * t), seg, i * 1.9, load * (0.8 + 0.3 * ((i * 0.37) % 1)), round);
  }
}

/** The top fell's trees vanish inside their snow: hunched backs, with the tree showing only as black under each fold. */
function hunched(c: Lumps, folds: number, seg: number, round: boolean): void {
  for (let i = 0; i < folds; i++) {
    const t = i / folds;
    const x = 0.26 * t ** 2.2;
    c.bough([x, 0.02 + 0.8 * t, 0.03 * Math.sin(i * 2.4)], 0.2 * (1 - 0.62 * t), 1.55 / folds, seg, 0.7 + i * 2.1, round ? 0.97 : 0.75, round);
  }
}

function pine(c: Lumps, seg: number, round: boolean): void {
  const at = (t: number): V => [0.09 * Math.sin(t * 5), t * 0.86, 0.04 * Math.sin(t * 3)];
  c.tube(at, (t) => 0.024 * (1 - 0.5 * t), round ? 5 : 2, 3, INK);
  const pads = [
    [0.98, -0.02, 0.05, 0.17],
    [0.74, -0.12, -0.05, 0.16],
    [0.58, 0.12, 0.03, 0.13],
    [0.86, 0.11, -0.06, 0.14],
  ] as const;
  for (const [t, dx, dz, r] of round ? pads : pads.slice(0, 2)) {
    const [x, y, z] = at(t);
    c.bough([x + dx, y, z + dz], r, 0.12, seg, t * 9, 0.95, round);
    if (round) c.tri([x, y - 0.09, z], [x, y - 0.06, z], [x + dx, y + 0.03, z + dz], INK);
  }
}

/** A birch bowed until its crown touches the ground, as heavy rime does to them. */
function bowedBirch(c: Lumps, round: boolean): void {
  for (const [s, reach, high] of (
    [
      [1, 0.75, 0.62],
      [-1, 0.42, 0.44],
    ] as const
  ).slice(0, round ? 2 : 1)) {
    const at = (t: number): V => [s * reach * (1 - Math.cos(t * 2.75)) * 0.5, high * Math.sin(t * 2.75) ** 0.9 + 0.02, 0.06 * Math.sin(t * 3 + s)];
    c.tube(at, (t) => 0.015 * (1 - 0.7 * t), round ? 7 : 4, round ? 3 : 1, INK);
    const twigs = round ? 7 : 3;
    for (let i = 0; i < twigs; i++) {
      const [x, y, z] = at(0.3 + (0.62 * i) / (twigs - 1));
      c.tri([x - 0.018, y, z], [x + 0.018, y, z], [x + 0.02 * Math.sin(i * 3), y - 0.17, z + 0.03 * Math.sin(i * 2)], i % 2 ? INK : SNOW);
    }
  }
}

export function mangaTree(type: 0 | 1 | 2 | 3, far = false): THREE.BufferGeometry {
  const c = new Lumps();
  const seg = far ? 4 : 6;
  if (type === 0) lance(c, far ? 3 : 7, far ? 0.17 : 0.15, seg, far ? 0.55 : 0.74, !far);
  else if (type === 1) hunched(c, far ? 3 : 5, seg, !far);
  else if (type === 2) pine(c, seg, !far);
  else bowedBirch(c, !far);
  return c.build();
}

export function mangaSpruce(h: number): THREE.BufferGeometry {
  const c = new Lumps();
  lance(c, 11, 0.25, 12, 0.84, true);
  return c.build().scale(h, h, h);
}

export function mangaImpostor(): THREE.CanvasTexture {
  const W = 128,
    H = 256;
  const cv = document.createElement("canvas");
  cv.width = W * 4;
  cv.height = H;
  const x = cv.getContext("2d")!;
  const bough = (cx: number, y: number, w: number, h: number, load: number) => {
    x.fillStyle = "#101114";
    x.beginPath();
    x.moveTo(cx, y - h);
    for (let i = 0; i <= 6; i++) x.lineTo(cx + w / 2 - (w * i) / 6, y - (i % 2 ? h * 0.35 : 0));
    x.fill();
    if (!load) return;
    x.fillStyle = "#f2f4f6";
    x.beginPath();
    x.ellipse(cx + w * 0.05, y - h * 0.62, (w / 2) * load, h * 0.42, 0.08, 0, Math.PI * 2);
    x.fill();
  };
  for (let i = 0; i < 9; i++) {
    const t = 0.1 + (0.84 * i) / 8;
    bough(W * 0.42 + droop(t) * W * 1.4, H * (1 - drop(t)), W * 0.52 * (1 - 0.68 * t), 34 * (1 - 0.3 * t), 0.8);
  }
  x.lineCap = "round";
  for (const [w, k] of [
    [54, "#f2f4f6"],
    [0, ""],
  ] as const) {
    if (!w) continue;
    x.strokeStyle = k;
    x.lineWidth = w;
    x.beginPath();
    x.moveTo(W * 1.4, H + 10);
    x.quadraticCurveTo(W * 1.38, H * 0.3, W * 1.62, H * 0.2);
    x.stroke();
  }
  bough(W * 1.36, H * 0.72, 26, 18, 0);
  bough(W * 1.56, H * 0.46, 24, 16, 0);
  x.fillStyle = "#101114";
  x.fillRect(W * 2.5 - 3, H * 0.2, 7, H);
  bough(W * 2.62, H * 0.4, 60, 34, 0.9);
  bough(W * 2.38, H * 0.27, 62, 34, 0.9);
  bough(W * 2.52, H * 0.15, 66, 36, 0.9);
  x.strokeStyle = "#101114";
  x.lineWidth = 5;
  x.beginPath();
  x.moveTo(W * 3.2, H);
  x.bezierCurveTo(W * 3.2, H * 0.3, W * 3.7, H * 0.25, W * 3.85, H * 0.95);
  x.stroke();
  const tex = new THREE.CanvasTexture(cv);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.generateMipmaps = false;
  tex.minFilter = THREE.LinearFilter;
  return tex;
}

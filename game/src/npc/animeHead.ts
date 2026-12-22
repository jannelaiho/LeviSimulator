import * as THREE from "three";

type Geo = THREE.BufferGeometry;
type Colour = THREE.ColorRepresentation;

export interface HeadKit {
  skin(g: Geo, c?: Colour, feat?: number): Geo;
  hair(g: Geo, c?: Colour, feat?: number): Geo;
  fixed(g: Geo, c: Colour, feat?: number): Geo;
  eye(g: Geo, c: Colour): Geo;
  HAIR: number;
  SMILE: number;
  MOUTH_O: number;
  FLAT: number;
}

export const ANIME_HEAD_SCALE = 1.38;
export const EYE_SHUT_Y = 0.107;

const CY = 0.137;
const W = 0.086;
const H = 0.102;
const D = 0.094;

function headPoint(u: number, a: number, out: THREE.Vector3, grow = 0): THREE.Vector3 {
  const r = Math.sqrt(Math.max(0, 1 - u * u));
  const t = Math.max(0, -u);
  const w = (W + grow) * r * (1 - 0.34 * t ** 1.5);
  const d = (D + grow) * r * (1 - 0.3 * t ** 2);
  const s = Math.sin(a);
  const c = Math.cos(a);
  const front = c > 0 ? 0.95 : 1;
  return out.set(w * s, CY + u * (H + grow) * (1 + 0.1 * t), -d * c * front - 0.012 * t * t + 0.004);
}

const p0 = new THREE.Vector3();
function faceZ(x: number, y: number): number {
  let u = (y - CY) / H;
  if (u < 0) u /= 1 - 0.1 * u;
  let lo = 0;
  let hi = Math.PI / 2;
  const ax = Math.abs(x);
  for (let i = 0; i < 18; i++) {
    const m = (lo + hi) / 2;
    if (headPoint(u, m, p0).x < ax) lo = m;
    else hi = m;
  }
  return headPoint(u, lo, p0).z;
}

function skull(): Geo {
  const rows = 22;
  const cols = 28;
  const pos: number[] = [];
  const idx: number[] = [];
  const v = new THREE.Vector3();
  for (let i = 0; i <= rows; i++) {
    const u = Math.cos((i / rows) * Math.PI);
    for (let j = 0; j < cols; j++) {
      headPoint(u, (j / cols) * Math.PI * 2, v);
      pos.push(v.x, v.y, v.z);
    }
  }
  for (let i = 0; i < rows; i++)
    for (let j = 0; j < cols; j++) {
      const a = i * cols + j;
      const b = i * cols + ((j + 1) % cols);
      idx.push(a, b, a + cols, b, b + cols, a + cols);
    }
  return finish(pos, idx);
}

function finish(pos: number[], idx: number[]): Geo {
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

/** Wraps a flat outline onto the face, facing out. Fine rows keep it on the curved surface. */
function decal(pts: [number, number][], lift: number): Geo {
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  const rings = 3;
  const n = pts.length;
  const pos: number[] = [cx, cy, faceZ(cx, cy) - lift];
  const idx: number[] = [];
  for (let r = 1; r <= rings; r++)
    for (const [x, y] of pts) {
      const k = r / rings;
      const px = cx + (x - cx) * k;
      const py = cy + (y - cy) * k;
      pos.push(px, py, faceZ(px, py) - lift);
    }
  const area = pts.reduce((s, p, i) => s + p[0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * p[1], 0);
  const tri = (a: number, b: number, c: number) => (area > 0 ? idx.push(a, c, b) : idx.push(a, b, c));
  for (let j = 0; j < n; j++) {
    const k = (j + 1) % n;
    tri(0, 1 + j, 1 + k);
    for (let r = 0; r < rings - 1; r++) {
      const a = 1 + r * n;
      const b = a + n;
      tri(a + j, b + j, b + k);
      tri(a + j, b + k, a + k);
    }
  }
  const g = finish(pos, idx);
  const nor = g.getAttribute("normal") as THREE.BufferAttribute;
  for (let i = 0; i < nor.count; i++) {
    p0.set(pos[i * 3], (pos[i * 3 + 1] - CY) * 0.6, pos[i * 3 + 2]).normalize();
    nor.setXYZ(i, p0.x, p0.y, p0.z);
  }
  return g;
}

function ellipse(x: number, y: number, rx: number, ry: number, n = 18, tilt = 0): [number, number][] {
  const out: [number, number][] = [];
  for (let i = 0; i < n; i++) {
    const a = (i / n) * Math.PI * 2;
    const ex = Math.cos(a) * rx;
    const ey = Math.sin(a) * ry;
    out.push([x + ex * Math.cos(tilt) - ey * Math.sin(tilt), y + ex * Math.sin(tilt) + ey * Math.cos(tilt)]);
  }
  return out;
}

/** A brush stroke through the points: width swells from the first to the middle and tapers to the last. */
function stroke(pts: [number, number][], width: (t: number) => number, lift: number): Geo {
  const pos: number[] = [];
  const idx: number[] = [];
  const c = new THREE.CatmullRomCurve3(pts.map(([x, y]) => new THREE.Vector3(x, y, 0)));
  const n = 14;
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = c.getPoint(t);
    const d = c.getTangent(t);
    const w = width(t) / 2;
    for (const s of [-1, 1]) {
      const x = p.x - d.y * w * s;
      const y = p.y + d.x * w * s;
      pos.push(x, y, faceZ(x, y) - lift);
    }
    if (i) idx.push(i * 2 - 2, i * 2 - 1, i * 2, i * 2, i * 2 - 1, i * 2 + 1);
  }
  const both = [...idx];
  for (let i = 0; i < idx.length; i += 3) both.push(idx[i], idx[i + 2], idx[i + 1]);
  const g = finish(pos, both);
  const nor = g.getAttribute("normal") as THREE.BufferAttribute;
  for (let i = 0; i < nor.count; i++) nor.setXYZ(i, 0, 0.2, -0.98);
  return g;
}

function tint(g: Geo, f: (t: number) => THREE.Color): Geo {
  const p = g.getAttribute("position");
  const c = g.getAttribute("color") as THREE.BufferAttribute;
  let lo = Infinity;
  let hi = -Infinity;
  for (let i = 0; i < p.count; i++) {
    lo = Math.min(lo, p.getY(i));
    hi = Math.max(hi, p.getY(i));
  }
  for (let i = 0; i < p.count; i++) {
    const k = f((p.getY(i) - lo) / (hi - lo));
    c.setXYZ(i, k.r, k.g, k.b);
  }
  return g;
}

const EYE_Y = 0.122;
const EYE_TALL = 1.2;
function eye(kit: HeadKit, s: -1 | 1): Geo[] {
  const at = (x: number, y: number): [number, number] => [s * (0.0365 + (x - 0.0365) * 1.08), EYE_Y + (y - EYE_Y) * EYE_TALL];
  const white = [
    at(0.0165, 0.119),
    at(0.019, 0.132),
    at(0.027, 0.1405),
    at(0.039, 0.142),
    at(0.05, 0.136),
    at(0.0545, 0.125),
    at(0.051, 0.111),
    at(0.042, 0.1035),
    at(0.029, 0.1025),
    at(0.02, 0.1085),
  ];
  const top = new THREE.Color("#0c2f52");
  const low = new THREE.Color("#4fe0e6");
  const ix = s * 0.036;
  return [
    kit.eye(decal(white, 0.0016), "#fbfdff"),
    kit.eye(decal(ellipse(ix, 0.1222, 0.0158, 0.0232, 22), 0.0022), "#08192e"),
    tint(kit.eye(decal(ellipse(ix, 0.1214, 0.0138, 0.0208, 22), 0.0028), "#ffffff"), (t) => low.clone().lerp(top, THREE.MathUtils.smoothstep(t, 0.2, 0.85))),
    kit.eye(decal(ellipse(ix, 0.1238, 0.0062, 0.0105), 0.0034), "#050d1a"),
    kit.eye(decal(ellipse(ix - 0.0055, 0.1325, 0.0052, 0.0068, 14, 0.3), 0.004), "#ffffff"),
    kit.eye(decal(ellipse(ix + 0.0058, 0.1095, 0.0028, 0.0034, 12), 0.004), "#ffffff"),
    kit.eye(
      stroke(
        [at(0.0145, 0.1245), at(0.0195, 0.1365), at(0.03, 0.1435), at(0.043, 0.1425), at(0.0535, 0.1335), at(0.0605, 0.1285)],
        (t) => 0.0024 + 0.0062 * Math.sin(Math.PI * Math.min(1, t * 1.05)) ** 0.8 * (0.55 + 0.6 * t),
        0.0046,
      ),
      "#23141c",
    ),
    kit.eye(
      stroke([at(0.052, 0.1145), at(0.047, 0.1052), at(0.038, 0.1015)], (t) => 0.0026 * (1 - t) + 0.0006, 0.0044),
      "#3a222a",
    ),
    kit.skin(
      stroke([at(0.022, 0.148), at(0.034, 0.1515), at(0.047, 0.1475)], (t) => 0.0016 * Math.sin(Math.PI * t) + 0.0003, 0.002),
      "#a8685c",
    ),
    kit.hair(
      stroke([at(0.0155, 0.158), at(0.03, 0.1645), at(0.045, 0.1625), at(0.055, 0.1545)], (t) => 0.0052 * (1 - t) ** 0.6 + 0.0008, 0.004),
      "#a0a0a0",
    ),
  ];
}

const O = new THREE.Vector3(0, CY + 0.01, 0.004);
/** A lock of hair: a flattened tube along a curve, broad at the root and pointed at the tip. */
function lock(a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, width: number, thick: number): Geo {
  const curve = new THREE.QuadraticBezierCurve3(a, b, c);
  const seg = 9;
  const around = 6;
  const pos: number[] = [];
  const idx: number[] = [];
  const out = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    const t = i / seg;
    const p = curve.getPoint(t);
    const dir = curve.getTangent(t);
    out.copy(p).sub(O).normalize();
    side.crossVectors(dir, out).normalize();
    out.crossVectors(side, dir).normalize();
    const k = t < 0.35 ? 0.75 + 0.25 * (t / 0.35) : (1 - (t - 0.35) / 0.65) ** 0.75;
    for (let j = 0; j < around; j++) {
      const q = (j / around) * Math.PI * 2;
      const sx = Math.cos(q) * width * 0.5 * k;
      const oy = Math.sin(q) * thick * 0.5 * (0.35 + 0.65 * k);
      pos.push(p.x + side.x * sx + out.x * oy, p.y + side.y * sx + out.y * oy, p.z + side.z * sx + out.z * oy);
    }
    if (!i) continue;
    for (let j = 0; j < around; j++) {
      const m = (i - 1) * around + j;
      const n = (i - 1) * around + ((j + 1) % around);
      idx.push(m, m + around, n, n, m + around, n + around);
    }
  }
  return finish(pos, idx);
}

function around(deg: number, u: number, grow: number): THREE.Vector3 {
  return headPoint(u, (deg * Math.PI) / 180, new THREE.Vector3(), grow);
}

const SHINE = [0.92, 0.92, 1.0, 1.75, 1.55, 1.0, 0.94, 0.88, 0.82, 0.78];
function hairLock(kit: HeadKit, g: Geo, dim = 1): Geo {
  const h = kit.hair(g, "#ffffff", kit.HAIR);
  const c = h.getAttribute("color") as THREE.BufferAttribute;
  for (let i = 0; i < c.count; i++) {
    const k = SHINE[Math.floor(i / 6)] * dim;
    c.setXYZ(i, k, k, k);
  }
  return h;
}

function hair(kit: HeadKit): Geo[] {
  const out: Geo[] = [];
  const cap = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const p = cap.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), -p.getZ(i));
    const front = Math.max(0, Math.cos(a));
    const u = Math.max(p.getY(i), 0.52 * front ** 0.7 - 0.36 * (1 - front));
    headPoint(Math.min(1, u), a, v, 0.007);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  cap.computeVertexNormals();
  out.push(kit.hair(cap, "#e6e6e6", kit.HAIR));

  const bangs: [number, number, number, number][] = [
    [-68, -0.3, 0.046, -8],
    [-48, 0.02, 0.044, -7],
    [-29, -0.12, 0.042, -9],
    [-10, 0.14, 0.036, -8],
    [7, -0.14, 0.042, 11],
    [28, 0.06, 0.044, 9],
    [48, -0.08, 0.044, 8],
    [68, -0.32, 0.046, 8],
  ];
  for (const [deg, end, w, lean] of bangs) {
    const b = around(deg + lean * 0.3, 0.42, 0.027);
    out.push(hairLock(kit, lock(around(deg, 0.8, 0.003), b, around(deg + lean, end, 0.013), w, 0.016)));
  }
  for (const s of [-1, 1]) {
    const tip = around(s * 84, -0.86, 0.03);
    out.push(hairLock(kit, lock(around(s * 82, 0.6, 0.003), around(s * 90, -0.1, 0.03), tip, 0.042, 0.018)));
    out.push(hairLock(kit, lock(around(s * 98, 0.55, 0.003), around(s * 104, -0.05, 0.045), around(s * 100, -0.62, 0.075), 0.05, 0.022), 0.95));
  }
  const back: [number, number, number][] = [
    [118, -0.72, 0.075],
    [140, -0.95, 0.06],
    [160, -0.8, 0.085],
    [180, -1, 0.06],
    [200, -0.82, 0.085],
    [220, -0.95, 0.06],
    [242, -0.72, 0.075],
  ];
  for (const [deg, end, flare] of back) {
    const e = around(deg, Math.max(end, -0.8), flare);
    if (end < -0.8) e.y -= 0.02;
    out.push(hairLock(kit, lock(around(deg, 0.6, 0.002), around(deg, -0.1, 0.048), e, 0.062, 0.026), 0.9));
  }
  for (let i = 0; i < 9; i++) {
    const deg = 20 + i * 40;
    out.push(hairLock(kit, lock(around(deg, 0.99, 0.002), around(deg + 10, 0.86, 0.013), around(deg + 16, 0.5, 0.01), 0.04, 0.012), 1));
  }
  return out;
}

export function animeFace(kit: HeadKit): Geo[] {
  const parts: Geo[] = [kit.skin(skull()), kit.skin(new THREE.CylinderGeometry(0.031, 0.037, 0.11, 12).translate(0, 0.015, 0.012), "#e9c4bc")];
  for (const s of [-1, 1] as const) {
    parts.push(...eye(kit, s));
    parts.push(
      kit.skin(
        new THREE.SphereGeometry(1, 8, 6)
          .scale(0.01, 0.022, 0.015)
          .rotateX(0.18)
          .translate(s * 0.086, 0.116, 0.008),
        "#ffeae2",
      ),
    );
    parts.push(kit.skin(decal(ellipse(s * 0.05, 0.0905, 0.0125, 0.0062, 14), 0.0009), "#ffb0a8"));
    for (const k of [-1, 0, 1])
      parts.push(
        kit.skin(
          stroke(
            [
              [s * 0.05 + k * 0.0058 + 0.002, 0.0935],
              [s * 0.05 + k * 0.0058 - 0.002, 0.0875],
            ],
            () => 0.0013,
            0.0016,
          ),
          "#ee6f6a",
        ),
      );
  }
  parts.push(
    kit.skin(
      decal(
        [
          [0.0005, 0.103],
          [0.0048, 0.0955],
          [-0.0012, 0.0962],
        ],
        0.0014,
      ),
      "#d08a7c",
    ),
  );
  parts.push(
    kit.fixed(
      decal(
        [
          [-0.0155, 0.0795],
          [-0.006, 0.0772],
          [0.006, 0.0772],
          [0.0155, 0.0795],
          [0.0112, 0.0695],
          [0.004, 0.0648],
          [-0.004, 0.0648],
          [-0.0112, 0.0695],
        ],
        0.0014,
      ),
      "#7a1f2c",
      kit.SMILE,
    ),
    kit.fixed(
      decal(
        [
          [-0.0072, 0.0684],
          [0, 0.0705],
          [0.0072, 0.0684],
          [0.0035, 0.0655],
          [-0.0035, 0.0655],
        ],
        0.002,
      ),
      "#f07a80",
      kit.SMILE,
    ),
    kit.fixed(
      stroke(
        [
          [-0.0185, 0.0808],
          [-0.008, 0.0776],
          [0.008, 0.0776],
          [0.0185, 0.0808],
        ],
        (t) => 0.0021 * Math.sin(Math.PI * t) + 0.0006,
        0.0026,
      ),
      "#4a1a22",
      kit.SMILE,
    ),
    kit.fixed(decal(ellipse(0, 0.071, 0.0075, 0.0095, 16), 0.0014), "#6a1a28", kit.MOUTH_O),
    kit.fixed(
      stroke(
        [
          [-0.012, 0.0735],
          [0, 0.0748],
          [0.012, 0.0735],
        ],
        (t) => 0.002 * Math.sin(Math.PI * t) + 0.0007,
        0.0018,
      ),
      "#5a2a2c",
      kit.FLAT,
    ),
  );
  parts.push(...hair(kit));
  return parts;
}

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
  BEARD: number;
  STUBBLE: number;
  LONG: readonly number[];
  TIED: number;
}

export const ANIME_HEAD_SCALE = 1.5;
export const ANIME_TORSO = 0.9;
export const ANIME_HEIGHT = 1.09;
export const EYE_SHUT_Y = 0.116;

const CY = 0.137;
const W = 0.077;
const H = 0.108;
const D = 0.095;

function headPoint(u: number, a: number, out: THREE.Vector3, grow = 0): THREE.Vector3 {
  const r = Math.sqrt(Math.max(0, 1 - u * u));
  const t = Math.max(0, -u);
  const w = (W + grow) * r * (1 - 0.24 * t - 0.26 * t ** 4);
  const d = (D + grow) * r * (1 - 0.16 * t ** 2);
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

function eye(kit: HeadKit, s: -1 | 1): Geo[] {
  const at = (x: number, y: number): [number, number] => [s * x, y];
  const lid = 0.1335;
  const iris = ellipse(s * 0.034, 0.1265, 0.0098, 0.0145, 22).map(([x, y]): [number, number] => [x, Math.min(y, lid)]);
  return [
    kit.eye(
      decal(
        [
          at(0.0125, 0.1205),
          at(0.0175, 0.1325),
          at(0.032, 0.1358),
          at(0.049, 0.1345),
          at(0.0565, 0.13),
          at(0.05, 0.1165),
          at(0.036, 0.1125),
          at(0.021, 0.1145),
        ],
        0.0012,
      ),
      "#f4f1e6",
    ),
    kit.eye(decal(iris, 0.002), "#6f8f86"),
    kit.eye(
      decal(
        ellipse(s * 0.034, 0.1275, 0.0045, 0.0078, 14).map(([x, y]): [number, number] => [x, Math.min(y, lid)]),
        0.0026,
      ),
      "#0b0d0e",
    ),
    kit.eye(decal(ellipse(s * 0.034 - 0.0048, 0.1305, 0.0025, 0.0027, 8), 0.0034), "#f4f1e6"),
    kit.eye(
      stroke(
        [at(0.0095, 0.122), at(0.0175, 0.1345), at(0.032, 0.1382), at(0.05, 0.1372), at(0.0665, 0.133)],
        (t) => 0.002 + 0.0072 * Math.sin(Math.PI * t) ** 0.7,
        0.0038,
      ),
      "#0b0d0e",
    ),
    kit.eye(
      stroke([at(0.03, 0.1118), at(0.046, 0.1138), at(0.058, 0.1265)], (t) => 0.0006 + 0.0022 * t, 0.003),
      "#0b0d0e",
    ),
    kit.hair(
      stroke([at(0.0075, 0.1455), at(0.028, 0.1575), at(0.048, 0.1665), at(0.0675, 0.156)], (t) => 0.0115 * (1 - t) ** 0.5 + 0.0008, 0.004),
      "#707070",
    ),
  ];
}

/** A nose with flat sides, so one of them always drops into shadow. */
function nose(): Geo {
  const top = [0, 0.122, faceZ(0, 0.122) + 0.002];
  const tip = [0, 0.0985, faceZ(0, 0.0985) - 0.016];
  const base = [0, 0.0905, faceZ(0, 0.0905) + 0.001];
  const l = [-0.0085, 0.093, faceZ(0.0085, 0.093) + 0.002];
  const r = [0.0085, 0.093, l[2]];
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute([top, tip, l, top, r, tip, l, tip, base, tip, r, base].flat(), 3));
  g.computeVertexNormals();
  return g;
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

function hair(kit: HeadKit): Geo[] {
  const out: Geo[] = [];
  const cap = new THREE.SphereGeometry(1, 24, 12, 0, Math.PI * 2, 0, Math.PI * 0.62);
  const p = cap.getAttribute("position");
  const v = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    const a = Math.atan2(p.getX(i), -p.getZ(i));
    const front = Math.max(0, Math.cos(a));
    const u = Math.max(p.getY(i), 0.56 * front ** 0.5 - 0.5 * (1 - front));
    headPoint(Math.min(1, u), a, v, 0.007);
    p.setXYZ(i, v.x, v.y, v.z);
  }
  cap.computeVertexNormals();
  out.push(kit.hair(cap, "#ffffff", kit.HAIR));

  const add = (a: THREE.Vector3, b: THREE.Vector3, c: THREE.Vector3, w: number, t: number, feat = kit.HAIR) =>
    out.push(kit.hair(lock(a, b, c, w, t), "#ffffff", feat));
  // combed back off the forehead in blades that overshoot the back of the head
  for (const [deg, rise, reach, w] of [
    [-64, 0.012, 0.17, 0.07],
    [-36, 0.034, 0.215, 0.078],
    [-8, 0.05, 0.18, 0.08],
    [22, 0.04, 0.23, 0.078],
    [52, 0.022, 0.185, 0.074],
  ]) {
    const a = around(deg, 0.5, -0.002);
    add(a, new THREE.Vector3(a.x * 1.3, 0.25 + rise, -0.085), new THREE.Vector3(a.x * 1.7, 0.185 + rise * 1.6, reach), w, 0.06);
  }
  for (const s of [-1, 1]) {
    add(around(s * 74, 0.42, 0.002), around(s * 96, 0.3, 0.03), around(s * 140, -0.05, 0.085), 0.075, 0.035);
    add(around(s * 82, 0.3, 0.002), around(s * 84, 0, 0.004), around(s * 79, -0.3, 0.002), 0.026, 0.01);
  }
  for (const [deg, end, flare] of [
    [120, -0.5, 0.07],
    [152, -0.8, 0.085],
    [184, -0.66, 0.11],
    [214, -0.82, 0.085],
    [242, -0.5, 0.07],
  ])
    add(around(deg, 0.5, 0.002), around(deg, -0.1, 0.03), around(deg, end, flare), 0.084, 0.034);
  add(around(-14, 0.7, 0.002), around(-26, 0.6, 0.05), around(-40, -0.02, 0.022), 0.032, 0.014);
  add(around(-4, 0.7, 0.002), around(-10, 0.6, 0.045), around(-19, 0.14, 0.02), 0.022, 0.01);

  // hair twisted up off the neck, with the ends bursting out of the knot
  const tight = cap.clone();
  out.push(kit.hair(tight, "#ffffff", kit.TIED));
  for (let i = 0; i < 9; i++) {
    const a = (i / 9) * Math.PI * 2 + 0.3;
    const r = 0.085 + 0.035 * ((i * 5) % 3);
    add(
      new THREE.Vector3(0, 0.235, 0.05),
      new THREE.Vector3(Math.cos(a) * r * 0.7, 0.285 + 0.03 * Math.sin(a), 0.085),
      new THREE.Vector3(Math.cos(a) * r * 1.35, 0.3 + r * 0.9 * Math.sin(a), 0.12 + 0.02 * (i % 2)),
      0.055,
      0.035,
      kit.TIED,
    );
  }

  for (const feat of kit.LONG) {
    for (const [deg, end] of [
      [-58, -0.3],
      [-34, 0.02],
      [-12, 0.14],
      [14, 0.06],
      [38, 0.0],
      [60, -0.34],
    ])
      add(around(deg * 0.6, 0.86, 0.004), around(deg, 0.46, 0.03), around(deg * 1.12, end, 0.012), 0.044, 0.014, feat);
    for (const s of [-1, 1]) add(around(s * 80, 0.5, 0.003), around(s * 88, -0.2, 0.03), around(s * 80, -0.98, 0.03), 0.034, 0.014, feat);
  }
  for (const [deg, w] of [
    [-72, 0.03],
    [-48, 0.036],
    [-24, 0.036],
    [0, 0.04],
    [24, 0.036],
    [48, 0.036],
    [72, 0.03],
  ]) {
    const tip = around(deg * 0.75, -1, 0.012);
    tip.y -= 0.035 - Math.abs(deg) * 0.0004;
    tip.z -= 0.012;
    add(around(deg, Math.abs(deg) > 60 ? -0.15 : -0.5, 0.002), around(deg, -0.72, 0.022), tip, w, 0.02, kit.BEARD);
  }
  for (const s of [-1, 1])
    add(
      new THREE.Vector3(0, 0.0905, faceZ(0, 0.09) - 0.004),
      new THREE.Vector3(s * 0.018, 0.089, faceZ(0.018, 0.089) - 0.012),
      new THREE.Vector3(s * 0.036, 0.073, faceZ(0.036, 0.073) - 0.004),
      0.013,
      0.008,
      kit.BEARD,
    );
  return out;
}

export function animeFace(kit: HeadKit): Geo[] {
  const line = "#6f4f45";
  const parts: Geo[] = [
    kit.skin(skull()),
    kit.skin(nose()),
    kit.skin(new THREE.CylinderGeometry(0.04, 0.046, 0.12, 12).translate(0, 0.005, 0.016)),
    kit.skin(
      decal(
        [
          [-0.066, 0.098],
          [-0.046, 0.086],
          [-0.024, 0.09],
          [0, 0.0885],
          [0.024, 0.09],
          [0.046, 0.086],
          [0.066, 0.098],
          [0.061, 0.072],
          [0.042, 0.05],
          [0.018, 0.038],
          [-0.018, 0.038],
          [-0.042, 0.05],
          [-0.061, 0.072],
        ],
        0.0006,
      ),
      "#8f8a84",
      kit.STUBBLE,
    ),
    // mouth set to one side: a flat line, a smirk and an open one
    kit.fixed(
      stroke(
        [
          [-0.0165, 0.0705],
          [-0.002, 0.0722],
          [0.0145, 0.0695],
        ],
        (t) => 0.0024 * Math.sin(Math.PI * t) ** 0.6 + 0.0005,
        0.0018,
      ),
      "#1c1212",
      kit.FLAT,
    ),
    kit.fixed(
      stroke(
        [
          [-0.0175, 0.0695],
          [-0.002, 0.0688],
          [0.013, 0.0715],
          [0.0225, 0.0775],
        ],
        (t) => 0.0026 * Math.sin(Math.PI * t) ** 0.6 + 0.0005,
        0.0018,
      ),
      "#1c1212",
      kit.SMILE,
    ),
    kit.fixed(
      decal(
        [
          [-0.014, 0.0745],
          [0.013, 0.0755],
          [0.0095, 0.0625],
          [-0.0085, 0.0605],
        ],
        0.0014,
      ),
      "#2a0f10",
      kit.MOUTH_O,
    ),
    kit.skin(
      stroke(
        [
          [-0.0085, 0.0605],
          [0.008, 0.0602],
        ],
        (t) => 0.002 * Math.sin(Math.PI * t) + 0.0004,
        0.0016,
      ),
      line,
    ),
  ];
  for (const s of [-1, 1] as const) {
    parts.push(...eye(kit, s));
    parts.push(
      kit.skin(
        new THREE.SphereGeometry(1, 8, 6)
          .scale(0.009, 0.027, 0.017)
          .rotateX(0.22)
          .rotateZ(-s * 0.16)
          .translate(s * 0.08, 0.116, 0.012),
      ),
    );
  }
  parts.push(...hair(kit));
  return parts;
}

/** A stiff collar turned up around the jaw, open at the throat. */
export function animeCollar(): Geo {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = 18;
  for (let i = 0; i <= n; i++) {
    const a = 0.42 + (i / n) * (Math.PI * 2 - 0.84);
    const front = Math.max(0, Math.cos(a));
    const top = 0.655 - 0.02 * front + (i === 0 || i === n ? -0.045 : 0);
    for (const [r, y] of [
      [0.088, 0.53],
      [0.102, 0.59],
      [0.122 + 0.02 * front, top],
      [0.112 + 0.02 * front, top - 0.004],
      [0.082, 0.56],
    ])
      pos.push(Math.sin(a) * r * 1.06, y, -Math.cos(a) * r);
    if (!i) continue;
    for (let j = 0; j < 4; j++) {
      const p = (i - 1) * 5 + j;
      idx.push(p, p + 5, p + 1, p + 1, p + 5, p + 6);
    }
  }
  const both = [...idx];
  for (let i = 0; i < idx.length; i += 3) both.push(idx[i], idx[i + 2], idx[i + 1]);
  const collar = finish(pos, idx);
  const nor = collar.getAttribute("normal").clone();
  collar.setIndex(both);
  collar.setAttribute("normal", nor);
  return collar;
}

/** A heavy coat worn over the shoulders like a cape: open in front, empty sleeves hanging, hem kicked out to one side. */
export function animeCape(): Geo[] {
  const pos: number[] = [];
  const idx: number[] = [];
  const n = 26;
  const rows: [number, number, number][] = [
    [0.575, 0.105, 0.1],
    [0.555, 0.175, 0.125],
    [0.515, 0.262, 0.15],
    [0.44, 0.292, 0.17],
    [0.2, 0.3, 0.195],
    [-0.1, 0.325, 0.23],
    [-0.42, 0.365, 0.28],
  ];
  for (let i = 0; i <= n; i++) {
    const a = 0.95 + (i / n) * (Math.PI * 2 - 1.9);
    for (let j = 0; j < rows.length; j++) {
      const [y, w, d] = rows[j];
      const low = Math.max(0, (0.3 - y) / 0.72);
      const pleat = 1 + 0.07 * low * Math.cos(a * 9);
      const kick = 0.13 * low * low;
      pos.push(Math.sin(a) * w * pleat + kick, y + 0.05 * low * Math.sin(a * 2 + 0.6), -Math.cos(a) * d * pleat + 0.02 + kick * 0.7);
      if (i && j) {
        const p = i * rows.length + j;
        idx.push(p - rows.length - 1, p - rows.length, p - 1, p - 1, p - rows.length, p);
      }
    }
  }
  const shell = finish(pos, idx);
  const nor = shell.getAttribute("normal");
  const mid = Math.floor(n / 2) * rows.length + 4;
  if (nor.getZ(mid) < 0) {
    for (let i = 0; i < idx.length; i += 3) [idx[i + 1], idx[i + 2]] = [idx[i + 2], idx[i + 1]];
    shell.setIndex(idx);
    shell.computeVertexNormals();
  }
  const lining = finish(
    pos,
    idx.flatMap((_, i) => (i % 3 ? [] : [idx[i], idx[i + 2], idx[i + 1]])),
  );
  const sleeves = [-1, 1].map((s) =>
    new THREE.CylinderGeometry(0.05, 0.066, 0.62, 9, 3)
      .scale(1, 1, 0.55)
      .rotateZ(s * 0.1)
      .translate(s * 0.29, 0.19, -0.04),
  );
  return [shell, lining, ...sleeves];
}

/** A bib apron tied at the waist. */
export function animeApron(): Geo[] {
  const panel = (rows: [number, number, number, number][]) => {
    const pos: number[] = [];
    const idx: number[] = [];
    const n = 10;
    rows.forEach(([y, w, d, arc], j) => {
      for (let i = 0; i <= n; i++) {
        const a = (i / n - 0.5) * 2 * arc;
        pos.push(Math.sin(a) * w, y, -Math.cos(a) * d);
        if (i && j) {
          const p = j * (n + 1) + i;
          idx.push(p - n - 2, p - 1, p - n - 1, p - n - 1, p - 1, p);
        }
      }
    });
    const g = finish(pos, idx);
    const front = g.clone();
    front.setIndex([...idx, ...idx.flatMap((_, i) => (i % 3 ? [] : [idx[i], idx[i + 2], idx[i + 1]]))]);
    if (g.getAttribute("normal").getZ(5) > 0) {
      const f = front.getAttribute("normal");
      for (let i = 0; i < f.count; i++) f.setXYZ(i, -f.getX(i), -f.getY(i), -f.getZ(i));
    }
    return front;
  };
  return [
    panel([
      [0.42, 0.2, 0.168, 0.5],
      [0.3, 0.19, 0.166, 0.6],
      [0.07, 0.165, 0.138, 1.2],
    ]),
    panel([
      [0.07, 0.165, 0.138, 1.45],
      [-0.05, 0.19, 0.155, 1.4],
      [-0.25, 0.215, 0.185, 1.35],
      [-0.5, 0.235, 0.21, 1.3],
    ]),
    new THREE.TorusGeometry(0.152, 0.012, 5, 20)
      .rotateX(Math.PI / 2)
      .scale(1.09, 1.6, 0.9)
      .translate(0, 0.07, 0),
  ];
}

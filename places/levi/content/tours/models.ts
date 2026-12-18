import * as THREE from "three";
import { REKI, SLED, SLEIGH } from "./dims";
import { box, C, cyl, deform, sphere, type Part } from "../../../../game/src/world/mesh";
import { protoGeo } from "../../../../game/src/events/props";

const WOOD = C("#7a5a3c"),
  WOOD_D = C("#55402c"),
  WOOD_L = C("#9a7a54"),
  SNOW = C("#eef3fa"),
  IRON = C("#2a2c30");
const RED = C("#7c2a22"),
  TRIM = C("#e6e2d6"),
  ROPE = C("#b8a888");
const part = (geo: THREE.BufferGeometry, color: THREE.Color): Part => ({ geo, color });
const ell = (rx: number, ry: number, rz: number, c: THREE.Color, x: number, y: number, z: number, seg = 8): Part =>
  part(deform(sphere(1, seg, Math.max(4, Math.round(seg * 0.7))), (v) => v.set(v.x * rx, v.y * ry, v.z * rz)).translate(x, y, z), c);
function pole(ax: number, ay: number, az: number, bx: number, by: number, bz: number, r: number, c: THREE.Color, seg = 5): Part {
  const a = new THREE.Vector3(ax, ay, az),
    b = new THREE.Vector3(bx, by, bz);
  const d = b.clone().sub(a);
  const g = new THREE.CylinderGeometry(r, r, d.length(), seg);
  g.applyQuaternion(new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), d.clone().normalize()));
  g.translate((ax + bx) / 2, (ay + by) / 2, (az + bz) / 2);
  return part(g, c);
}

export const DOG_LEG = { x: 0.075, y: 0.4, zf: -0.2, zh: 0.22, len: 0.4, r: 0.034 };

type Ring = readonly [z: number, y: number, rx: number, ry: number];

export function loft(rings: readonly Ring[], seg: number, a0: number, a1: number, grow = 0): THREE.BufferGeometry {
  const pos: number[] = [];
  const idx: number[] = [];
  const cols = seg + 1;
  for (const [z, y, rx, ry] of rings)
    for (let j = 0; j <= seg; j++) {
      const t = a0 + ((a1 - a0) * j) / seg;
      pos.push(Math.sin(t) * (rx + grow), y + Math.cos(t) * (ry + grow), z);
    }
  for (let i = 0; i + 1 < rings.length; i++)
    for (let j = 0; j < seg; j++) {
      const a = i * cols + j,
        b = a + 1,
        c = a + cols,
        d = c + 1;
      idx.push(a, b, c, b, d, c);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  g.setIndex(idx);
  g.computeVertexNormals();
  return g;
}

export const HUSKY_TORSO: readonly Ring[] = [
  [0.35, 0.54, 0.012, 0.012],
  [0.31, 0.52, 0.07, 0.105],
  [0.2, 0.53, 0.1, 0.13],
  [0.05, 0.535, 0.098, 0.1],
  [-0.1, 0.53, 0.108, 0.135],
  [-0.22, 0.535, 0.106, 0.15],
  [-0.3, 0.57, 0.088, 0.115],
  [-0.34, 0.615, 0.07, 0.09],
];
const HUSKY_HEAD: readonly Ring[] = [
  [-0.29, 0.64, 0.068, 0.082],
  [-0.35, 0.69, 0.074, 0.08],
  [-0.41, 0.7, 0.072, 0.072],
  [-0.46, 0.68, 0.048, 0.048],
  [-0.52, 0.67, 0.036, 0.036],
  [-0.555, 0.665, 0.02, 0.02],
];

function ringAt(rings: readonly Ring[], z: number): Ring {
  for (let i = 0; i + 1 < rings.length; i++) {
    const a = rings[i],
      b = rings[i + 1];
    if (z <= a[0] && z >= b[0]) {
      const k = (a[0] - z) / (a[0] - b[0]);
      return [z, a[1] + (b[1] - a[1]) * k, a[2] + (b[2] - a[2]) * k, a[3] + (b[3] - a[3]) * k];
    }
  }
  return rings[0];
}

function strap([z, y, rx, ry]: Ring, tube: number, c: THREE.Color): Part {
  const g = new THREE.TorusGeometry(1, tube, 3, 10);
  return part(deform(g, (v) => v.set(v.x * (rx + 0.008), v.y * (ry + 0.008), v.z)).translate(0, y, z), c);
}

export function huskyGeo(): THREE.BufferGeometry {
  const G = C("#6f7278"),
    D = C("#3c3e44"),
    W = C("#e9e6df"),
    K = C("#141212"),
    HAR = C("#b3262b");
  const saddle = C("#4b4e55"),
    inner = C("#c6a39b");
  const parts: Part[] = [
    part(loft(HUSKY_TORSO, 10, -2.05, 2.05), G),
    part(loft(HUSKY_TORSO.slice(1, 5), 4, -0.8, 0.8, 0.004), saddle),
    part(loft(HUSKY_TORSO, 6, 2.05, Math.PI * 2 - 2.05), W),
    part(loft(HUSKY_HEAD, 8, -2.3, 2.3), D),
    part(loft(HUSKY_HEAD.slice(1), 6, 1.5, Math.PI * 2 - 1.5, 0.004), W),
    part(loft(HUSKY_HEAD.slice(2, 5), 4, 2.6, Math.PI * 2 - 2.6, 0.003), W),
    part(new THREE.TorusGeometry(0.075, 0.034, 5, 8, Math.PI * 1.35).rotateY(Math.PI / 2).translate(0, 0.62, 0.32), G),
    ell(0.03, 0.03, 0.03, W, 0, 0.69, 0.27, 5),
    ell(0.02, 0.016, 0.02, K, 0, 0.665, -0.555, 5),
    strap([-0.315, 0.625, 0.074, 0.092], 0.013, HAR),
    strap(ringAt(HUSKY_TORSO, -0.2), 0.012, HAR),
  ];
  for (const s of [-1, 1]) {
    parts.push(part(new THREE.ConeGeometry(0.036, 0.1, 4).rotateZ(-s * 0.1).translate(s * 0.05, 0.79, -0.37), D));
    parts.push(part(new THREE.ConeGeometry(0.02, 0.07, 4).rotateZ(-s * 0.1).translate(s * 0.05, 0.785, -0.395), inner));
    parts.push(ell(0.014, 0.014, 0.012, C("#9fc4dc"), s * 0.06, 0.71, -0.435, 5));
    parts.push(ell(0.007, 0.007, 0.006, K, s * 0.06, 0.71, -0.446, 4));
  }
  return protoGeo(parts);
}
export function legGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(new THREE.CylinderGeometry(1, 0.72, 1, 5).translate(0, -0.5, 0), C("#ffffff")),
    part(new THREE.SphereGeometry(0.9, 5, 3).scale(1, 0.55, 1.4).translate(0, -1, -0.3), C("#ffffff")),
  ]);
}

export function dogSledGeo(): THREE.BufferGeometry {
  const parts: Part[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.25;
    parts.push(part(box(0.045, 0.035, 2.3, x, 0.02, 0.0), WOOD_L));
    parts.push(pole(x, 0.03, -1.15, x, 0.3, -1.42, 0.022, WOOD_L));
    parts.push(part(box(0.11, 0.02, 0.42, x, 0.05, 0.95), IRON));
    for (const z of [-0.85, -0.3, 0.3]) parts.push(pole(x, 0.04, z, x * 0.92, 0.27, z, 0.016, WOOD));
    parts.push(pole(x * 0.92, 0.27, -0.95, x * 0.92, 0.27, 0.4, 0.016, WOOD));
    parts.push(pole(x * 0.92, 0.5, -0.8, x * 0.92, 0.62, 0.42, 0.014, WOOD));
    parts.push(pole(x * 0.92, 0.27, -0.8, x * 0.92, 0.5, -0.8, 0.014, WOOD));
    parts.push(pole(x * 0.92, 0.04, 0.4, x * 0.8, 1.02, 0.52, 0.02, WOOD));
    parts.push(pole(x * 0.92, 0.27, -0.95, x * 0.5, 0.3, -1.4, 0.014, WOOD));
  }
  parts.push(pole(-0.125, 0.3, -1.4, 0.125, 0.3, -1.4, 0.02, WOOD));
  parts.push(pole(-0.22, 1.02, 0.52, 0.22, 1.02, 0.52, 0.022, WOOD));
  for (let i = 0; i < 6; i++) parts.push(part(box(0.44, 0.012, 0.16, 0, 0.285, -0.86 + i * 0.25), WOOD_L));
  parts.push(part(box(0.38, 0.02, 0.3, 0, 0.06, 0.62), IRON));
  parts.push(
    part(
      deform(box(0.4, 0.26, 1.0, 0, 0.43, -0.3), (v) => (v.y > 0.45 ? v.set(v.x * 0.86, v.y, v.z * 0.94) : v)),
      C("#5a2326"),
    ),
  );
  parts.push(part(box(0.41, 0.03, 1.0, 0, 0.5, -0.3), C("#2b2f38")));
  for (const s of [-1, 1]) {
    parts.push(pole(s * 0.2, 0.5, -0.8, s * 0.2, 0.5, 0.2, 0.01, C("#d9d2c0")));
    parts.push(part(box(0.05, 0.03, 0.22, s * 0.22, 1.04, 0.52), IRON));
  }
  parts.push(part(box(0.3, 0.14, 0.26, 0, 0.58, 0.2), C("#3f5f3a")));
  parts.push(part(box(0.1, 0.1, 0.06, 0, 0.12, 1.1), IRON));
  parts.push(pole(0, 0.18, 1.1, 0, 0.12, 1.4, 0.014, C("#d9d2c0")));
  return protoGeo(parts);
}

export function sleighGeo(): THREE.BufferGeometry {
  const HIDE = C("#8d8478"),
    HIDE_L = C("#c9c2b4");
  const parts: Part[] = [];
  for (const s of [-1, 1]) {
    const x = s * 0.36;
    parts.push(part(box(0.05, 0.05, 2.1, x, 0.025, 0.05), WOOD_D));
    parts.push(pole(x, 0.04, -1.0, x, 0.42, -1.32, 0.03, WOOD_D));
    for (const z of [-0.6, 0.1, 0.8]) parts.push(part(box(0.05, 0.2, 0.05, x, 0.13, z), WOOD_D));
    parts.push(part(box(0.035, 0.3, 1.9, s * 0.42, 0.37, 0.08), WOOD));
    parts.push(part(box(0.035, 0.12, 1.9, s * 0.42, 0.58, 0.08), WOOD_L));
    parts.push(pole(s * 0.4, 0.42, -0.9, s * 0.34, 0.8, -3.0, 0.022, WOOD_L));
    parts.push(pole(s * 0.42, 0.64, -0.87, s * 0.42, 0.8, -0.95, 0.012, IRON));
  }
  parts.push(part(box(0.84, 0.035, 1.9, 0, 0.22, 0.08), WOOD));
  parts.push(part(box(0.84, 0.62, 0.04, 0, 0.53, 1.03), WOOD));
  parts.push(part(box(0.84, 0.16, 0.04, 0, 0.92, 1.06), WOOD_L));
  parts.push(part(box(0.84, 0.4, 0.04, 0, 0.42, -0.87), WOOD));
  parts.push(part(box(0.8, 0.3, 0.42, 0, 0.39, 0.66), WOOD_D));
  parts.push(part(box(0.8, 0.34, 0.3, 0, 0.41, -0.45), WOOD_D));
  parts.push(
    part(
      deform(box(0.82, 0.06, 0.62, 0, 0.575, 0.66), (v) => v.set(v.x, v.y + Math.sin(v.x * 7) * 0.012, v.z)),
      HIDE,
    ),
  );
  parts.push(part(box(0.5, 0.04, 0.3, 0.08, 0.6, 0.76), HIDE_L));
  parts.push(part(box(0.78, 0.3, 0.05, 0, 0.78, 0.99), HIDE));
  return protoGeo(parts);
}

export function lanternGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(cyl(0.05, 0.06, 0.03, 6, 0, 0.0, 0), IRON),
    part(cyl(0.02, 0.055, 0.05, 6, 0, 0.19, 0), IRON),
    part(new THREE.TorusGeometry(0.035, 0.006, 3, 8).translate(0, 0.25, 0), IRON),
  ]);
}
export function lanternGlassGeo(): THREE.BufferGeometry {
  return new THREE.CylinderGeometry(0.04, 0.045, 0.14, 6).translate(0, 0.095, 0);
}

export function cargoSledGeo(): THREE.BufferGeometry {
  const TUB = C("#2c3440"),
    SEAT = C("#1c1d20"),
    SCREEN = C("#9fb2c0");
  const parts: Part[] = [];
  for (const s of [-1, 1]) {
    parts.push(part(box(0.06, 0.04, 2.5, s * 0.48, 0.02, 0.1), IRON));
    parts.push(pole(s * 0.48, 0.03, -1.15, s * 0.44, 0.3, -1.42, 0.025, IRON));
    for (const z of [-0.8, 0.1, 1.0]) parts.push(part(box(0.04, 0.2, 0.04, s * 0.48, 0.13, z), IRON));
    parts.push(part(box(0.04, 0.42, 2.2, s * 0.53, 0.45, 0.15), TUB));
    parts.push(pole(s * 0.4, 0.2, -1.1, 0, 0.42, -2.9, 0.022, IRON));
  }
  parts.push(part(box(1.06, 0.04, 2.2, 0, 0.25, 0.15), TUB));
  parts.push(part(box(1.06, 0.55, 0.04, 0, 0.52, 1.25), TUB));
  parts.push(part(box(1.06, 0.42, 0.04, 0, 0.45, -0.95), TUB));
  parts.push(part(box(1.0, 0.3, 0.03, 0, 0.8, -0.98).rotateX(0.0), SCREEN));
  parts.push(part(box(0.96, 0.12, 0.42, 0, 0.36, 0.3), SEAT));
  parts.push(part(box(0.96, 0.4, 0.1, 0, 0.6, 0.56), SEAT));
  parts.push(part(box(0.9, 0.06, 0.5, 0, 0.3, -0.5), C("#8d8478")));
  return protoGeo(parts);
}

export function kennelGeo(): THREE.BufferGeometry {
  const parts: Part[] = [
    part(box(0.9, 0.62, 1.1, 0, 0.39, 0), WOOD),
    part(box(0.96, 0.08, 1.16, 0, 0.05, 0), WOOD_D),
    part(box(1.06, 0.05, 1.26, 0, 0.74, 0).rotateZ(0.0), WOOD_D),
    part(
      deform(box(1.08, 0.2, 1.28, 0, 0.86, 0), (v) => (v.y > 0.86 ? v.set(v.x * 0.82, v.y, v.z * 0.86) : v)),
      SNOW,
    ),
    part(new THREE.CircleGeometry(0.19, 10).rotateY(Math.PI).translate(0, 0.36, -0.552), C("#17120e")),
    part(box(0.6, 0.03, 0.5, 0, 0.02, -0.8), C("#c7a964")),
  ];
  return protoGeo(parts);
}

export function stakeGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(cyl(0.035, 0.04, 0.5, 5, 0, 0.25, 0), WOOD_D),
    part(new THREE.TorusGeometry(0.05, 0.008, 3, 8).rotateX(Math.PI / 2).translate(0, 0.42, 0), IRON),
  ]);
}

export function kotaGeo(): THREE.BufferGeometry {
  const R = 2.5,
    H = 1.7;
  const parts: Part[] = [];
  for (let i = 0; i < 7; i++)
    parts.push(
      part(new THREE.CylinderGeometry(R, R, H / 7 - 0.01, 6, 1).rotateY(Math.PI / 6).translate(0, 0.12 + (i + 0.5) * (H / 7), 0), i % 2 ? WOOD : WOOD_D),
    );
  parts.push(part(new THREE.CylinderGeometry(R + 0.12, R + 0.12, 0.14, 6).rotateY(Math.PI / 6).translate(0, 0.07, 0), C("#4a4744")));
  parts.push(part(new THREE.ConeGeometry(R + 0.55, 2.5, 6, 1).rotateY(Math.PI / 6).translate(0, H + 0.1 + 1.25, 0), C("#2e2a28")));
  parts.push(
    part(
      deform(new THREE.ConeGeometry(R + 0.62, 2.5, 6, 3).rotateY(Math.PI / 6).translate(0, H + 0.17 + 1.25, 0), (v) =>
        v.y > H + 1.75 ? v.set(v.x * 0.9, Math.min(v.y, H + 1.82), v.z * 0.9) : v,
      ),
      SNOW,
    ),
  );
  parts.push(part(cyl(0.3, 0.34, 0.5, 6, 0, H + 2.6, 0), IRON));
  parts.push(part(new THREE.ConeGeometry(0.5, 0.25, 6).translate(0, H + 3.0, 0), IRON));
  const zw = -R * Math.cos(Math.PI / 6);
  parts.push(part(box(1.05, 1.7, 0.1, 0, 0.95, zw - 0.03), TRIM));
  parts.push(part(box(0.85, 1.55, 0.1, 0, 0.9, zw - 0.07), RED));
  parts.push(part(box(0.05, 0.14, 0.06, 0.3, 0.95, zw - 0.14), IRON));
  parts.push(part(box(1.5, 0.1, 0.9, 0, 0.05, zw - 0.5), WOOD_D));
  for (const s of [-1, 1]) {
    const a = s * (Math.PI / 3);
    const g = box(0.78, 0.68, 0.08)
      .rotateY(-a)
      .translate(Math.sin(a) * -zw * 1.0, 1.05, Math.cos(a) * zw * 1.0);
    parts.push(part(g, TRIM));
  }
  return protoGeo(parts);
}
export function kotaGlowGeo(): THREE.BufferGeometry {
  const R = 2.5,
    zw = -R * Math.cos(Math.PI / 6);
  const gs: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    const a = s * (Math.PI / 3);
    gs.push(new THREE.PlaneGeometry(0.62, 0.52).rotateY(Math.PI - a).translate(Math.sin(a) * -(zw - 0.05), 1.05, Math.cos(a) * (zw - 0.05)));
  }
  const parts = gs.map((g) => part(g, C("#ffffff")));
  return protoGeo(parts);
}

export function shedGeo(): THREE.BufferGeometry {
  const W = 6.4,
    D = 3.2,
    H = 2.5;
  const parts: Part[] = [
    part(box(W, H, 0.12, 0, H / 2, D / 2), RED),
    part(box(0.12, H, D, -W / 2, H / 2, 0), RED),
    part(box(0.12, H, D, W / 2, H / 2, 0), RED),
    part(box(W + 0.5, 0.12, D + 0.9, 0, H + 0.18, -0.15).rotateX(0.1), C("#2e2a28")),
    part(
      deform(box(W + 0.56, 0.28, D + 0.96, 0, H + 0.38, -0.15).rotateX(0.1), (v) => v),
      SNOW,
    ),
    part(box(W, 0.2, 0.14, 0, H - 0.1, -D / 2), TRIM),
    part(box(W - 0.3, 0.05, 0.45, 0, 1.5, D / 2 - 0.3), WOOD),
    part(box(1.2, 0.8, 0.5, -W / 2 + 0.9, 0.4, D / 2 - 0.4), WOOD_D),
    part(cyl(0.29, 0.29, 0.88, 10, W / 2 - 0.6, 0.44, D / 2 - 0.55), C("#2f5b3a")),
    part(box(0.34, 0.46, 0.16, W / 2 - 1.3, 0.23, D / 2 - 0.3), C("#b3262b")),
  ];
  for (const x of [-W / 2, 0, W / 2]) parts.push(part(box(0.16, H, 0.16, x, H / 2, -D / 2), TRIM));
  const HELM = ["#d9a400", "#1f5fae", "#b3262b", "#e8e8e8", "#2b2b2f", "#3f8f5a", "#e8701a"];
  HELM.forEach((h, i) => parts.push(ell(0.14, 0.13, 0.16, C(h), -2.2 + i * 0.72, 1.66, D / 2 - 0.3, 8)));
  return protoGeo(parts);
}

export function kioskGeo(): THREE.BufferGeometry {
  const W = 2.6,
    D = 2.0,
    H = 2.3,
    BLUE = C("#27425e");
  const parts: Part[] = [
    part(box(W, 1.0, 0.1, 0, 0.5, -D / 2), BLUE),
    part(box(W, 0.45, 0.1, 0, H - 0.22, -D / 2), BLUE),
    part(box(0.5, H, 0.1, -W / 2 + 0.25, H / 2, -D / 2), BLUE),
    part(box(0.5, H, 0.1, W / 2 - 0.25, H / 2, -D / 2), BLUE),
    part(box(W, H, 0.1, 0, H / 2, D / 2), BLUE),
    part(box(0.1, H, D, -W / 2, H / 2, 0), BLUE),
    part(box(0.1, H, D, W / 2, H / 2, 0), BLUE),
    part(box(W + 0.1, 0.07, 0.5, 0, 1.03, -D / 2 - 0.12), WOOD_L),
    part(box(W - 0.2, 0.06, D - 0.2, 0, 0.08, 0), WOOD_D),
    part(box(0.5, 0.36, 0.04, -0.7, 1.26, -D / 2 - 0.2).rotateX(0), TRIM),
    part(box(0.12, 0.3, 0.02, -0.82, 1.26, -D / 2 - 0.23), C("#3f8f5a")),
    part(box(0.12, 0.3, 0.02, -0.68, 1.26, -D / 2 - 0.23), C("#d9a400")),
    part(box(0.12, 0.3, 0.02, -0.54, 1.26, -D / 2 - 0.23), C("#b3262b")),
  ];
  for (const s of [-1, 1]) {
    parts.push(part(box(0.1, H, 0.1, s * (W / 2), H / 2, -D / 2), TRIM));
    parts.push(
      part(
        box(W / 2 + 0.5, 0.08, D + 0.6, s * (W / 4 + 0.1), H + 0.33, 0)
          .rotateZ(-s * 0.42)
          .translate(s * 0.0, 0.0, 0),
        C("#2e2a28"),
      ),
    );
    parts.push(part(box(W / 2 + 0.52, 0.2, D + 0.64, s * (W / 4 + 0.1), H + 0.47, 0).rotateZ(-s * 0.42), SNOW));
  }
  parts.push(
    part(
      new THREE.CylinderGeometry(0.01, W / 2 + 0.02, 0.62, 4, 1)
        .rotateY(Math.PI / 4)
        .scale(1, 1, 0.08 / (W / 2))
        .translate(0, H + 0.3, -D / 2),
      BLUE,
    ),
  );
  parts.push(
    part(
      new THREE.CylinderGeometry(0.01, W / 2 + 0.02, 0.62, 4, 1)
        .rotateY(Math.PI / 4)
        .scale(1, 1, 0.08 / (W / 2))
        .translate(0, H + 0.3, D / 2),
      BLUE,
    ),
  );
  return protoGeo(parts);
}
export function kioskGlowGeo(): THREE.BufferGeometry {
  return new THREE.PlaneGeometry(1.5, 0.85).rotateY(Math.PI).translate(0, 1.5, 0.9);
}

export function troughGeo(): THREE.BufferGeometry {
  const L = C("#c9d2b0");
  const parts: Part[] = [
    part(box(1.3, 0.08, 0.5, 0, 0.55, 0), WOOD),
    part(box(1.3, 0.2, 0.05, 0, 0.66, -0.25), WOOD_L),
    part(box(1.3, 0.2, 0.05, 0, 0.66, 0.25), WOOD_L),
    part(box(0.05, 0.2, 0.5, -0.65, 0.66, 0), WOOD_L),
    part(box(0.05, 0.2, 0.5, 0.65, 0.66, 0), WOOD_L),
    ell(0.5, 0.14, 0.2, L, 0, 0.7, 0, 7),
    ell(0.2, 0.1, 0.16, C("#dbe2c6"), 0.25, 0.76, 0.03, 6),
  ];
  for (const sx of [-0.55, 0.55]) for (const sz of [-0.2, 0.2]) parts.push(part(box(0.07, 0.55, 0.07, sx, 0.275, sz), WOOD_D));
  return protoGeo(parts);
}

export function benchLogGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(new THREE.CylinderGeometry(0.2, 0.2, 2.4, 7).rotateZ(Math.PI / 2).translate(0, 0.2, 0), WOOD),
    part(box(2.3, 0.07, 0.3, 0, 0.42, 0), C("#8d8478")),
  ]);
}

export function lampPostGeo(): THREE.BufferGeometry {
  return protoGeo([
    part(cyl(0.05, 0.065, 2.9, 6, 0, 1.45, 0), WOOD_D),
    pole(0, 2.82, 0, 0.38, 2.82, 0, 0.025, WOOD_D),
    part(box(0.14, 0.05, 0.14, 0, 2.93, 0), SNOW),
  ]);
}

export function trailStakeGeo(top: string, cross: boolean): THREE.BufferGeometry {
  const parts: Part[] = [part(cyl(0.018, 0.022, 1.5, 5, 0, 0.75, 0), C("#c8c2b4")), part(cyl(0.024, 0.024, 0.2, 5, 0, 1.38, 0), C(top))];
  if (cross) {
    parts.push(part(box(0.34, 0.05, 0.015, 0, 1.56, 0).rotateZ(Math.PI / 4), C(top)));
    parts.push(part(box(0.34, 0.05, 0.015, 0, 1.56, 0).rotateZ(-Math.PI / 4), C(top)));
  }
  return protoGeo(parts);
}

export function fenceGeo(pts: [number, number, number][], closed: boolean, skip: Set<number> = new Set()): THREE.BufferGeometry {
  const parts: Part[] = [];
  const n = pts.length;
  for (let i = 0; i < n; i++) {
    const [x, y, z] = pts[i];
    parts.push(part(cyl(0.055, 0.065, 1.35, 5, x, y + 0.6, z), WOOD_D));
    parts.push(ell(0.08, 0.04, 0.08, SNOW, x, y + 1.29, z, 5));
    const j = i + 1;
    if ((j >= n && !closed) || skip.has(i)) continue;
    const [bx, by, bz] = pts[j % n];
    for (const h of [0.45, 0.95]) parts.push(pole(x, y + h, z, bx, by + h, bz, 0.04, h > 0.6 ? WOOD : WOOD_L, 5));
  }
  return protoGeo(parts);
}

export function signPostGeo(w: number, h: number, lift: number): THREE.BufferGeometry {
  const parts: Part[] = [part(box(w + 0.1, h + 0.1, 0.05, 0, lift + h / 2, 0), WOOD_D), part(box(w + 0.24, 0.07, 0.14, 0, lift + h + 0.1, 0), SNOW)];
  for (const s of [-1, 1]) parts.push(part(cyl(0.05, 0.06, lift + h + 0.05, 5, s * (w / 2 - 0.08), (lift + h) / 2, 0.06), WOOD_D));
  return protoGeo(parts);
}

export function signTexture(title: string, lines: string[], w: number, h: number, bg = "#20382c", fg = "#f1ead6"): THREE.CanvasTexture {
  const cv = document.createElement("canvas");
  const pxm = 220;
  cv.width = Math.min(1024, Math.round(w * pxm));
  cv.height = Math.min(512, Math.round(h * pxm));
  const g = cv.getContext("2d")!;
  g.fillStyle = bg;
  g.fillRect(0, 0, cv.width, cv.height);
  g.strokeStyle = fg;
  g.lineWidth = Math.max(3, cv.height * 0.02);
  g.strokeRect(g.lineWidth * 1.5, g.lineWidth * 1.5, cv.width - g.lineWidth * 3, cv.height - g.lineWidth * 3);
  g.fillStyle = fg;
  g.textAlign = "center";
  g.textBaseline = "middle";
  const rows = 1.5 + lines.length;
  let size = (cv.height * 0.8) / rows;
  const fit = (text: string, px: number, weight: string): number => {
    g.font = `${weight} ${px}px "Helvetica Neue", Arial, sans-serif`;
    const tw = g.measureText(text).width;
    return tw > cv.width * 0.88 ? (px * cv.width * 0.88) / tw : px;
  };
  const ts = fit(title, size * 1.35, "800");
  g.font = `800 ${ts}px "Helvetica Neue", Arial, sans-serif`;
  const top = cv.height * 0.1 + (size * 1.5) / 2;
  g.fillText(title, cv.width / 2, lines.length ? top : cv.height / 2);
  size *= 0.78;
  lines.forEach((l, i) => {
    const ls = fit(l, size, "600");
    g.font = `600 ${ls}px "Helvetica Neue", Arial, sans-serif`;
    g.fillText(l, cv.width / 2, cv.height * 0.1 + (cv.height * 0.8 * (1.5 + i + 0.5)) / rows);
  });
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

export function glowTexture(): THREE.Texture {
  const cv = document.createElement("canvas");
  cv.width = cv.height = 64;
  const g = cv.getContext("2d")!;
  const gr = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  gr.addColorStop(0, "rgba(255,255,255,1)");
  gr.addColorStop(0.4, "rgba(255,255,255,0.45)");
  gr.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = gr;
  g.fillRect(0, 0, 64, 64);
  const t = new THREE.CanvasTexture(cv);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export { ROPE };
export { REKI, SLED, SLEIGH };

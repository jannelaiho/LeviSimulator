import { MeshoptSimplifier } from "../../game/node_modules/meshoptimizer/index.js";

await MeshoptSimplifier.ready;
export const add = (a, b) => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
export const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
export const mul = (a, k) => [a[0] * k, a[1] * k, a[2] * k];
export const mix = (a, b, t) => a + (b - a) * t;
export const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
export const ss = (a, b, v) => {
  const t = clamp((v - a) / (b - a));
  return t * t * (3 - 2 * t);
};
export const smin = (a, b, k) => {
  const h = Math.max(k - Math.abs(a - b), 0) / k;
  return Math.min(a, b) - h * h * k * 0.25;
};
export const smax = (a, b, k) => -smin(-a, -b, k);
export const cone = (a, b, ra, rb) => {
  const ax = a[0],
    ay = a[1],
    az = a[2],
    bx = b[0] - ax,
    by = b[1] - ay,
    bz = b[2] - az,
    l2 = bx * bx + by * by + bz * bz;
  return (x, y, z) => {
    const px = x - ax,
      py = y - ay,
      pz = z - az;
    const t = clamp((px * bx + py * by + pz * bz) / l2);
    return Math.hypot(px - bx * t, py - by * t, pz - bz * t) - (ra + (rb - ra) * t);
  };
};
export const ell = (c, r, rx = 0, rz = 0, ry = 0) => {
  const cx = Math.cos(rx),
    sx = Math.sin(rx),
    cz = Math.cos(rz),
    sz = Math.sin(rz),
    cy = Math.cos(ry),
    sy = Math.sin(ry);
  return (x, y, z) => {
    let px = x - c[0],
      py = y - c[1],
      pz = z - c[2],
      t;
    if (ry) {
      t = cy * px - sy * pz;
      pz = sy * px + cy * pz;
      px = t;
    }
    if (rx) {
      t = cx * py + sx * pz;
      pz = -sx * py + cx * pz;
      py = t;
    }
    if (rz) {
      t = cz * px + sz * py;
      py = -sz * px + cz * py;
      px = t;
    }
    const k0 = Math.hypot(px / r[0], py / r[1], pz / r[2]);
    const k1 = Math.hypot(px / (r[0] * r[0]), py / (r[1] * r[1]), pz / (r[2] * r[2]));
    return k1 < 1e-9 ? -Math.min(...r) : (k0 * (k0 - 1)) / k1;
  };
};
export const rbox = (c, h, r, rx = 0) => {
  const cx = Math.cos(rx),
    sx = Math.sin(rx);
  return (x, y, z) => {
    let px = x - c[0],
      py = y - c[1],
      pz = z - c[2];
    if (rx) {
      const t = cx * py + sx * pz;
      pz = -sx * py + cx * pz;
      py = t;
    }
    const qx = Math.abs(px) - h[0] + r,
      qy = Math.abs(py) - h[1] + r,
      qz = Math.abs(pz) - h[2] + r;
    return Math.hypot(Math.max(qx, 0), Math.max(qy, 0), Math.max(qz, 0)) + Math.min(Math.max(qx, qy, qz), 0) - r;
  };
};
/** rows: [y, halfWidth, halfDepth, power, cz] */
export const loft = (rows, cx = 0, cz0 = 0, round = 0.02) => {
  const y0 = rows[0][0],
    y1 = rows[rows.length - 1][0];
  const at = (y) => {
    let i = 0;
    while (i < rows.length - 2 && y > rows[i + 1][0]) i++;
    const a = rows[Math.max(0, i - 1)],
      b = rows[i],
      c = rows[i + 1],
      d = rows[Math.min(rows.length - 1, i + 2)];
    const t = clamp((y - b[0]) / (c[0] - b[0]));
    const f = (k) => {
      const m0 = ((c[k] - a[k]) / Math.max(1e-6, c[0] - a[0])) * (c[0] - b[0]),
        m1 = ((d[k] - b[k]) / Math.max(1e-6, d[0] - b[0])) * (c[0] - b[0]);
      const t2 = t * t,
        t3 = t2 * t;
      return (2 * t3 - 3 * t2 + 1) * b[k] + (t3 - 2 * t2 + t) * m0 + (-2 * t3 + 3 * t2) * c[k] + (t3 - t2) * m1;
    };
    return [f(1), f(2), b[3] + (c[3] - b[3]) * t, f(4)];
  };
  return (x, y, z) => {
    const [w, d, p, cz] = at(clamp(y, y0, y1));
    const px = Math.abs(x - cx) / w,
      pz = Math.abs(z - cz - cz0) / d;
    const k = Math.pow(Math.pow(px, p) + Math.pow(pz, p), 1 / p);
    const gx = Math.pow(px / Math.max(k, 1e-6), p - 1) / w,
      gz = Math.pow(pz / Math.max(k, 1e-6), p - 1) / d;
    const side = k < 1e-6 ? -Math.min(w, d) : (k - 1) / Math.max(1e-6, Math.hypot(gx, gz));
    const cap = Math.max(y0 - y, y - y1);
    return smax(side, cap, round);
  };
};
const h3 = (x, y, z) => {
  const s = Math.sin(x * 12.9898 + y * 78.233 + z * 37.719) * 43758.5453;
  return s - Math.floor(s);
};
export const noise = (x, y, z) => {
  const ix = Math.floor(x),
    iy = Math.floor(y),
    iz = Math.floor(z);
  let fx = x - ix,
    fy = y - iy,
    fz = z - iz;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  fz = fz * fz * (3 - 2 * fz);
  const l = mix;
  return (
    l(
      l(l(h3(ix, iy, iz), h3(ix + 1, iy, iz), fx), l(h3(ix, iy + 1, iz), h3(ix + 1, iy + 1, iz), fx), fy),
      l(l(h3(ix, iy, iz + 1), h3(ix + 1, iy, iz + 1), fx), l(h3(ix, iy + 1, iz + 1), h3(ix + 1, iy + 1, iz + 1), fx), fy),
      fz,
    ) *
      2 -
    1
  );
};
export function surface(f, lo, hi, h) {
  const n = [0, 1, 2].map((i) => Math.ceil((hi[i] - lo[i]) / h) + 1);
  const [nx, ny, nz] = n;
  const v = new Float32Array(nx * ny * nz);
  for (let k = 0, o = 0; k < nz; k++) for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) v[o++] = f(lo[0] + i * h, lo[1] + j * h, lo[2] + k * h);
  const id = new Int32Array(nx * ny * nz).fill(-1);
  const pos = [];
  const at = (i, j, k) => i + nx * (j + ny * k);
  for (let k = 0; k < nz - 1; k++)
    for (let j = 0; j < ny - 1; j++)
      for (let i = 0; i < nx - 1; i++) {
        let sx = 0,
          sy = 0,
          sz = 0,
          c = 0;
        const e = (i0, j0, k0, i1, j1, k1) => {
          const a = v[at(i + i0, j + j0, k + k0)],
            b = v[at(i + i1, j + j1, k + k1)];
          if (a < 0 === b < 0) return;
          const t = a / (a - b);
          sx += i0 + (i1 - i0) * t;
          sy += j0 + (j1 - j0) * t;
          sz += k0 + (k1 - k0) * t;
          c++;
        };
        const s = v[at(i, j, k)] < 0;
        if (
          s === v[at(i + 1, j, k)] < 0 &&
          s === v[at(i, j + 1, k)] < 0 &&
          s === v[at(i, j, k + 1)] < 0 &&
          s === v[at(i + 1, j + 1, k)] < 0 &&
          s === v[at(i + 1, j, k + 1)] < 0 &&
          s === v[at(i, j + 1, k + 1)] < 0 &&
          s === v[at(i + 1, j + 1, k + 1)] < 0
        )
          continue;
        e(0, 0, 0, 1, 0, 0);
        e(0, 1, 0, 1, 1, 0);
        e(0, 0, 1, 1, 0, 1);
        e(0, 1, 1, 1, 1, 1);
        e(0, 0, 0, 0, 1, 0);
        e(1, 0, 0, 1, 1, 0);
        e(0, 0, 1, 0, 1, 1);
        e(1, 0, 1, 1, 1, 1);
        e(0, 0, 0, 0, 0, 1);
        e(1, 0, 0, 1, 0, 1);
        e(0, 1, 0, 0, 1, 1);
        e(1, 1, 0, 1, 1, 1);
        id[at(i, j, k)] = pos.length / 3;
        pos.push(lo[0] + (i + sx / c) * h, lo[1] + (j + sy / c) * h, lo[2] + (k + sz / c) * h);
      }
  const idx = [];
  const q = (a, b, c, d, flip) => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    flip ? idx.push(a, c, b, b, c, d) : idx.push(a, b, c, b, d, c);
  };
  for (let k = 1; k < nz - 1; k++)
    for (let j = 1; j < ny - 1; j++)
      for (let i = 1; i < nx - 1; i++) {
        const s = v[at(i, j, k)] < 0;
        if (s !== v[at(i + 1, j, k)] < 0) q(id[at(i, j - 1, k - 1)], id[at(i, j, k - 1)], id[at(i, j - 1, k)], id[at(i, j, k)], !s);
        if (s !== v[at(i, j + 1, k)] < 0) q(id[at(i - 1, j, k - 1)], id[at(i, j, k - 1)], id[at(i - 1, j, k)], id[at(i, j, k)], s);
        if (s !== v[at(i, j, k + 1)] < 0) q(id[at(i - 1, j - 1, k)], id[at(i, j - 1, k)], id[at(i - 1, j, k)], id[at(i, j, k)], !s);
      }
  const P = new Float32Array(pos),
    I = new Uint32Array(idx);
  const g = (x, y, z, e = 0.0015) => {
    const gx = f(x + e, y, z) - f(x - e, y, z),
      gy = f(x, y + e, z) - f(x, y - e, z),
      gz = f(x, y, z + e) - f(x, y, z - e);
    const l = Math.hypot(gx, gy, gz) || 1;
    return [gx / l, gy / l, gz / l, l / (2 * e)];
  };
  for (let it = 0; it < 2; it++)
    for (let i = 0; i < P.length; i += 3) {
      const d = f(P[i], P[i + 1], P[i + 2]);
      const G = g(P[i], P[i + 1], P[i + 2]);
      const s = clamp(d / Math.max(0.3, G[3]), -h * 0.7, h * 0.7);
      P[i] -= G[0] * s;
      P[i + 1] -= G[1] * s;
      P[i + 2] -= G[2] * s;
    }
  const N = new Float32Array(P.length);
  for (let i = 0; i < P.length; i += 3) {
    const G = g(P[i], P[i + 1], P[i + 2], 0.003);
    N[i] = G[0];
    N[i + 1] = G[1];
    N[i + 2] = G[2];
  }
  return { P, N, I };
}
export function simplify({ P, N, I }, tris, err) {
  if (I.length / 3 > tris) {
    const [r] = MeshoptSimplifier.simplifyWithAttributes(I, P, 3, N, 3, [0.35, 0.35, 0.35], null, Math.floor(tris) * 3, err, []);
    I = new Uint32Array(r);
  }
  const map = new Map(),
    oP = [],
    oN = [],
    oI = [];
  for (const a of I) {
    let m = map.get(a);
    if (m === undefined) {
      m = oP.length / 3;
      map.set(a, m);
      oP.push(P[a * 3], P[a * 3 + 1], P[a * 3 + 2]);
      oN.push(N[a * 3], N[a * 3 + 1], N[a * 3 + 2]);
    }
    oI.push(m);
  }
  return { pos: oP, nor: oN, idx: oI };
}

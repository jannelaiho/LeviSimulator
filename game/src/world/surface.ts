// World-space surface masks for terrain shading:
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import type { Heightfield } from "./terrain";

const RES = 4096;

export function buildSurfaceMask(f: WorldFeatures, half: number): THREE.DataTexture {
  const s = RES / (half * 2);
  const X = (v: number) => (v + half) * s;
  const mk = () => {
    const c = document.createElement("canvas");
    c.width = c.height = RES;
    const x = c.getContext("2d", { willReadFrequently: true })!;
    x.fillStyle = "#000";
    x.fillRect(0, 0, RES, RES);
    x.lineCap = x.lineJoin = "round";
    return x;
  };
  const pc = mk();
  pc.fillStyle = "rgb(128,128,0)";
  pc.fillRect(0, 0, RES, RES);
  const enc = (dx: number, dz: number, cov = 1) => {
    const a = Math.atan2(dz, dx) * 2;
    const r = Math.round(128 + 127 * Math.cos(a) * cov),
      g = Math.round(128 + 127 * Math.sin(a) * cov);
    return `rgb(${r},${g},0)`;
  };
  for (const p of f.pistes) {
    if (p.type !== "downhill" && p.type !== "snow_park") continue;
    if (p.area) {
      let best = 0,
        ux = 1,
        uz = 0;
      for (let i = 0; i < p.points.length; i++) {
        const a = p.points[i],
          b = p.points[(i + 1) % p.points.length];
        const l = Math.hypot(b[0] - a[0], b[1] - a[1]);
        if (l > best) {
          best = l;
          ux = (b[0] - a[0]) / l;
          uz = (b[1] - a[1]) / l;
        }
      }
      pc.fillStyle = enc(ux, uz);
      pc.beginPath();
      p.points.forEach(([x, z], i) => (i ? pc.lineTo(X(x), X(z)) : pc.moveTo(X(x), X(z))));
      pc.closePath();
      pc.fill();
      continue;
    }
    for (let i = 1; i < p.points.length; i++) {
      const [ax, az] = p.points[i - 1],
        [bx, bz] = p.points[i];
      const l = Math.hypot(bx - ax, bz - az);
      if (l < 0.5) continue;
      pc.strokeStyle = enc((bx - ax) / l, (bz - az) / l);
      pc.lineWidth = 34 * s;
      pc.beginPath();
      pc.moveTo(X(ax), X(az));
      pc.lineTo(X(bx), X(bz));
      pc.stroke();
    }
  }
  const rc = mk();
  rc.globalCompositeOperation = "lighten";
  for (const r of f.roads) {
    if (r.points.length < 2) continue;
    const path = r.kind === "path" || r.kind === "track";
    const hw = r.width / 2 + (path ? 0.3 : 0.5);
    const steps = path ? 4 : 8;
    for (let k = 0; k < steps; k++) {
      const w = hw * (1 - k / steps);
      const v = Math.round((255 * (k + 1)) / steps);
      rc.strokeStyle = path ? `rgb(0,${v},0)` : `rgb(${v},0,0)`;
      rc.lineWidth = Math.max(1, 2 * w * s);
      rc.beginPath();
      r.points.forEach(([x, z], i) => (i ? rc.lineTo(X(x), X(z)) : rc.moveTo(X(x), X(z))));
      rc.stroke();
    }
  }
  // One pixel a 32-bit word (browsers are little-endian, so byte 0 is the low byte): the piste canvas's red and
  // green, then the road canvas's red and green, written over the piste pixels instead of a third 64 MB buffer.
  const pd = pc.getImageData(0, 0, RES, RES).data;
  const pw = new Uint32Array(pd.buffer, pd.byteOffset, RES * RES);
  const rd = rc.getImageData(0, 0, RES, RES).data;
  const rw = new Uint32Array(rd.buffer, rd.byteOffset, RES * RES);
  for (let i = 0; i < RES * RES; i++) pw[i] = (pw[i] & 0xffff) | (rw[i] << 16);
  const out = new Uint8Array(pd.buffer, pd.byteOffset, RES * RES * 4);
  pc.canvas.width = rc.canvas.width = 1;
  const t = new THREE.DataTexture(out, RES, RES, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

export function buildLakeMask(hf: Heightfield): THREE.DataTexture {
  const n = hf.n;
  const h = hf.h;
  const counts = new Map<number, number>();
  for (let i = 0; i < h.length; i++) counts.set(h[i], (counts.get(h[i]) ?? 0) + 1);
  const levels = new Set<number>();
  for (const [v, c] of counts) if (c > 250) levels.add(v);
  const data = new Uint8Array(n * n);
  for (let z = 1; z < n - 1; z++)
    for (let x = 1; x < n - 1; x++) {
      const i = z * n + x;
      const v = h[i];
      if (!levels.has(v)) continue;
      let flat = true;
      for (let dz = -1; dz <= 1 && flat; dz++)
        for (let dx = -1; dx <= 1; dx++)
          if (h[i + dz * n + dx] !== v) {
            flat = false;
            break;
          }
      if (flat) data[i] = 255;
    }
  const t = new THREE.DataTexture(data, n, n, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearFilter;
  t.needsUpdate = true;
  return t;
}

export function buildYardMask(f: WorldFeatures, half: number, res = 2048): THREE.DataTexture {
  const s = res / (half * 2);
  const X = (v: number) => (v + half) * s;
  const c = document.createElement("canvas");
  c.width = c.height = res;
  const x = c.getContext("2d", { willReadFrequently: true })!;
  x.fillStyle = "#000";
  x.fillRect(0, 0, res, res);
  x.lineJoin = "round";
  x.globalCompositeOperation = "lighten";
  const STEPS = 6;
  for (const b of f.buildings) {
    const reach = b.kind === "house" || b.kind === "cabin" ? 4.5 : 7;
    for (let k = 0; k < STEPS; k++) {
      const w = reach * (1 - k / STEPS);
      const v = Math.round((255 * (k + 1)) / STEPS);
      x.strokeStyle = x.fillStyle = `rgb(${v},${v},${v})`;
      x.lineWidth = Math.max(1, 2 * w * s);
      x.beginPath();
      b.points.forEach(([px, pz], i) => (i ? x.lineTo(X(px), X(pz)) : x.moveTo(X(px), X(pz))));
      x.closePath();
      x.stroke();
      if (k === STEPS - 1) x.fill();
    }
  }
  const d = x.getImageData(0, 0, res, res).data;
  const out = new Uint8Array(res * res);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4];
  c.width = 1;
  const t = new THREE.DataTexture(out, res, res, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

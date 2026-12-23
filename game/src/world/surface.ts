import { freeAfterUpload } from "../render/freeAfterUpload";
import { quality, smallMaps } from "../render/quality";
// World-space surface masks for terrain shading:
import * as THREE from "three";
import type { WorldFeatures } from "../types";
import { halved } from "./halved";
import { paintBands } from "./paintBands";
import type { Heightfield } from "./terrain";
import { TiledMask } from "./tiledMask";

const RES = 4096;

export function buildSurfaceMask(f: WorldFeatures, half: number): { map: THREE.DataTexture; mask: TiledMask } {
  const s = RES / (half * 2);
  const X = (v: number) => (v + half) * s;
  const enc = (dx: number, dz: number, cov = 1) => {
    const a = Math.atan2(dz, dx) * 2;
    const r = Math.round(128 + 127 * Math.cos(a) * cov),
      g = Math.round(128 + 127 * Math.sin(a) * cov);
    return `rgb(${r},${g},0)`;
  };
  const paintPistes = (pc: CanvasRenderingContext2D) => {
    pc.lineCap = pc.lineJoin = "round";
    pc.fillStyle = "rgb(128,128,0)";
    pc.fillRect(0, 0, RES, RES);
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
  };
  const spans = f.roads.map((r) => {
    const z = r.points.map((p) => X(p[1]));
    const beside = (r.width / 2 + 0.5) * s + 2;
    return [Math.min(...z) - beside, Math.max(...z) + beside];
  });
  const paintRoads = (rc: CanvasRenderingContext2D, top: number, bottom: number) => {
    rc.lineCap = rc.lineJoin = "round";
    rc.globalCompositeOperation = "lighten";
    for (const [i, r] of f.roads.entries()) {
      if (r.points.length < 2 || spans[i][1] < top || spans[i][0] > bottom) continue;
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
  };
  const out = new Uint8Array(RES * RES * 4);
  const px = new Uint32Array(out.buffer);
  paintBands(RES, paintPistes, (d, first) => px.set(d, first));
  paintBands(RES, paintRoads, (d, first) => {
    for (let i = 0; i < d.length; i++) px[first + i] = (px[first + i] & 0xffff) | (d[i] << 16);
  });
  const small = smallMaps();
  const size = small ? RES / 2 : RES;
  const t = new THREE.DataTexture(small ? new Uint8Array(halved(px, RES).buffer) : out, size, size, THREE.RGBAFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = quality.spec.aniso;
  t.flipY = false;
  t.needsUpdate = true;
  freeAfterUpload(t);
  return { map: t, mask: new TiledMask(out, RES) };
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
  const paint = (x: CanvasRenderingContext2D) => {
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
  };
  const out = new Uint8Array(res * res);
  paintBands(res, paint, (d, first) => {
    for (let i = 0; i < d.length; i++) out[first + i] = d[i];
  });
  const t = new THREE.DataTexture(out, res, res, THREE.RedFormat, THREE.UnsignedByteType);
  t.magFilter = THREE.LinearFilter;
  t.minFilter = THREE.LinearMipmapLinearFilter;
  t.generateMipmaps = true;
  t.anisotropy = quality.spec.aniso;
  t.flipY = false;
  t.needsUpdate = true;
  return t;
}

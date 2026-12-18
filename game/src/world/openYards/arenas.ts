// Keep-clear zones for things that pick their spot after the world has loaded by looking for open snow:
import * as THREE from "three";
import type { Pt, WorldFeatures } from "../../types";
import type { WorldQueries } from "../queries";
import { squareSpots } from "../squareSpots";
import { featureAnchor } from "../../place/anchors.ts";

interface W {
  f: WorldFeatures;
  q: WorldQueries;
  heightAt(x: number, z: number): number;
  square: Pt;
}

const v = new THREE.Vector3();

export function reservedSpots(w: W): { circles: number[]; arenas: { x: number; z: number; ax: number; az: number }[] } {
  const { f, q } = w;
  const collide = (x: number, z: number, r: number) => (v.set(x, 0, z), q.collide(v, r));
  const sq = w.square;
  const { santa, sculptures } = squareSpots(
    sq,
    (x, z) => collide(x, z, 2.6) || q.isOnRoad(x, z),
    (x, z) => q.isOnRoad(x, z),
  );
  const village = f.spawns.find((s) => s.id === "village") ?? { x: sq[0], z: sq[1] };
  const anchors: Pt[] = [sq];
  const hv = f.venues.find((h) => h.kind === "hotel" && Math.hypot(h.door[0] - village.x, h.door[1] - village.z) < 500);
  if (hv) {
    const ox = hv.door[0] - hv.x,
      oz = hv.door[1] - hv.z,
      l = Math.hypot(ox, oz) || 1;
    anchors.push([hv.door[0] + (ox / l) * 1.5, hv.door[1] + (oz / l) * 1.5]);
  }
  const tp = f.pistes.find((p) => p.id === featureAnchor("piste.front") && !p.area);
  if (tp) {
    const a = tp.points[0],
      b = tp.points[tp.points.length - 1];
    anchors.push(w.heightAt(a[0], a[1]) >= w.heightAt(b[0], b[1]) ? b : a);
  }
  const avoid: Pt[] = [...sculptures, santa];
  const ok = (cx: number, cz: number, ax: number, az: number): number => {
    const g0 = w.heightAt(cx, cz);
    let road = 0,
      n = 0;
    for (let u = -16; u <= 16; u += 2)
      for (let s = -7; s <= 7; s += 3.5) {
        const x = cx + ax * u - az * s,
          z = cz + az * u + ax * s;
        if (collide(x, z, 0.9)) return -1;
        if (Math.abs(w.heightAt(x, z) - g0) > 2.2) return -1;
        for (const a of avoid) if (Math.hypot(a[0] - x, a[1] - z) < 7) return -1;
        if (q.isOnRoad(x, z)) road++;
        n++;
      }
    return road / n > 0.15 ? -1 : road / n;
  };
  const arenas: { x: number; z: number; ax: number; az: number }[] = [];
  const used: Pt[] = [];
  for (const [ax0, az0] of anchors) {
    let best: { x: number; z: number; ax: number; az: number } | null = null,
      bs = Infinity;
    for (let r = 0; r <= 90 && !best; r += 9) {
      const n = r === 0 ? 1 : Math.round((r * Math.PI * 2) / 9);
      for (let i = 0; i < n; i++) {
        const a = (i / n) * Math.PI * 2;
        const cx = ax0 + Math.cos(a) * r,
          cz = az0 + Math.sin(a) * r;
        if (used.some((p) => Math.hypot(p[0] - cx, p[1] - cz) < 60)) continue;
        for (let k = 0; k < 4; k++) {
          const yaw = (k / 4) * Math.PI;
          const ax = Math.cos(yaw),
            az = Math.sin(yaw);
          const sc = ok(cx, cz, ax, az);
          if (sc < 0) continue;
          const score = sc + r * 0.002;
          if (score < bs) {
            bs = score;
            best = { x: cx, z: cz, ax, az };
          }
        }
      }
    }
    if (best) {
      arenas.push(best);
      used.push([best.x, best.z]);
    }
  }
  const circles: number[] = [];
  for (const a of arenas) for (let u = -18; u <= 18; u += 6) circles.push(a.x + a.ax * u, a.z + a.az * u, 13);
  for (const p of [santa, ...sculptures]) circles.push(p[0], p[1], 7);
  return { circles, arenas };
}

/**
 * Real-place sign content, from the map data: OSM street names, direction boards pointing at real targets
 * with straight-line distances, OSM piste numbers for the runs a lift serves, official lift refs ("N · North").
 * Pure functions of WorldFeatures (no three.js); src/world/props.ts places the boards, src/world/signs.ts draws them.
 */
import { DIFFICULTY_COLOR, type LiftData, type PisteData, type WorldFeatures } from "../types";
import type { SignLabels } from "./signs";

export interface DirTarget {
  text: string;
  x: number;
  z: number;
  brown: boolean;
}
export const NEAR_TARGETS: DirTarget[] = [
  { text: "Eturinteet · Front Slopes", x: -1361.7, z: -1602.8, brown: true },
  { text: "Keskusta · Centre", x: -1420, z: -1800, brown: false },
  { text: "Hullu Porsas", x: -1270, z: -2101, brown: true },
];
export const FAR_TARGETS: DirTarget[] = [
  { text: "Gondoli", x: -926.3, z: 302.2, brown: true },
  { text: "Huippu · Summit 531 m", x: 540.9, z: 604.5, brown: true },
  { text: "Etelärinteet · South", x: 631.9, z: 2592.1, brown: true },
];

export function distText(d: number): string {
  if (d < 975) return `${Math.max(50, Math.round(d / 50) * 50)} m`;
  return `${(Math.round(d / 100) / 10).toFixed(1).replace(".", ",")} km`;
}

export function dirBoards(x: number, z: number, k: number): { label: string; brown: boolean; tx: number; tz: number }[] {
  const out: { label: string; brown: boolean; tx: number; tz: number }[] = [];
  const near = NEAR_TARGETS.map((t) => ({ t, d: Math.hypot(t.x - x, t.z - z) }))
    .filter((q) => q.d > 120)
    .sort((a, b) => a.d - b.d)[0];
  if (near) out.push({ label: `${near.t.text} ${distText(near.d)}`, brown: near.t.brown, tx: near.t.x, tz: near.t.z });
  const far = FAR_TARGETS[k % FAR_TARGETS.length];
  out.push({ label: `${far.text} ${distText(Math.hypot(far.x - x, far.z - z))}`, brown: far.brown, tx: far.x, tz: far.z });
  return out;
}

export function signRoad(f: WorldFeatures, i: number, village: [number, number]): boolean {
  const r = f.roads[i];
  if (r.kind !== "street" && r.kind !== "main") return false;
  const [x0, z0] = r.points[0];
  return Math.hypot(x0 - village[0], z0 - village[1]) <= 1100;
}

export function servedPistes(lift: LiftData, pistes: PisteData[], n = 3): { p: PisteData; end: [number, number] }[] {
  const [tx, tz] = lift.points[lift.points.length - 1];
  const out: { p: PisteData; end: [number, number] }[] = [];
  const refs = new Set<string>();
  const cands = pistes
    .filter((p) => p.type === "downhill" && !p.area && p.ref && p.points.length >= 2)
    .map((p) => {
      const a = p.points[0],
        b = p.points[p.points.length - 1];
      const da = Math.hypot(a[0] - tx, a[1] - tz),
        db = Math.hypot(b[0] - tx, b[1] - tz);
      return { p, end: (da <= db ? a : b) as [number, number], d: Math.min(da, db) };
    })
    .filter((q) => q.d < 120)
    .sort((a, b) => a.d - b.d);
  for (const q of cands) {
    const ref = q.p.ref!.split(";")[0];
    if (refs.has(ref)) continue;
    refs.add(ref);
    out.push({ p: q.p, end: q.end });
    if (out.length >= n) break;
  }
  return out;
}

export const pisteRef = (p: PisteData): string => (p.ref ?? "").split(";")[0];
/** The text the big map prints on a piste ("13", "7B"); the ghost list uses it too so both name a run alike. */
export const pisteMapLabel = (p: PisteData): string => pisteRef(p).trim();
/** Map label if the piste has a ref, else its OSM name, else "Piste". */
export const pisteTitle = (p: PisteData): string => pisteMapLabel(p) || p.name || "Piste";
export const pisteColor = (p: PisteData): string => DIFFICULTY_COLOR[p.difficulty];
export const liftText = (l: LiftData): string | null => (l.ref ? `${l.ref} · ${l.label ?? l.name}` : null);

export function realSignLabels(f: WorldFeatures, village: [number, number]): SignLabels {
  const streets = new Set<string>();
  const dirs: SignLabels["dirs"] = [];
  f.roads.forEach((r, i) => {
    if (!signRoad(f, i, village)) return;
    if (r.kind === "street") {
      if (r.name) streets.add(r.name);
      return;
    }
    const [x0, z0] = r.points[0];
    for (const b of dirBoards(x0, z0, i)) dirs.push({ text: b.label, brown: b.brown });
  });
  const pistes: SignLabels["pistes"] = [];
  const lifts: string[] = [];
  for (const l of f.lifts) {
    const t = liftText(l);
    if (t) lifts.push(t);
    for (const { p } of servedPistes(l, f.pistes)) pistes.push({ ref: pisteRef(p), color: pisteColor(p) });
  }
  return { streets: [...streets], dirs, pistes, lifts };
}

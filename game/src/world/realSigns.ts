/**
 * (audit) Real-place sign content, from the map data: OSM street names, direction boards pointing at real targets
 * with straight-line distances, OSM piste numbers for the runs a lift serves, official lift refs ("N · North").
 * Pure functions of WorldFeatures (no three.js); src/world/props.ts places the boards, src/world/signs.ts draws them.
 */
import { DIFFICULTY_COLOR, type LiftData, type PisteData, type WorldFeatures } from "../types";
import type { SignLabels } from "./signs";

/** Direction-board targets (game x / z). Brown = tourist service sign, blue = place / route sign (Finnish practice). */
export interface DirTarget { text: string; x: number; z: number; brown: boolean }
/** near targets: one of these is the upper board */
export const NEAR_TARGETS: DirTarget[] = [
  { text: "Eturinteet · Front Slopes", x: -1361.7, z: -1602.8, brown: true }, // Zero Point lift base (Express / North bottom)
  { text: "Keskusta · Centre", x: -1420, z: -1800, brown: false },            // Levin tori, the pedestrian square
  { text: "Hullu Porsas", x: -1270, z: -2101, brown: true },                  // the parody hotel / club (venue v2)
];
/** far targets: the lower board cycles through these */
export const FAR_TARGETS: DirTarget[] = [
  { text: "Gondoli", x: -926.3, z: 302.2, brown: true },                       // Gondoli2000 bottom station
  { text: "Huippu · Summit 531 m", x: 540.9, z: 604.5, brown: true },          // OSM peak node 67.7844, 24.8557
  { text: "Etelärinteet · South", x: 631.9, z: 2592.1, brown: true },          // South Point (South chair bottom)
];

/** Finnish-style distance: "350 m" (to 50 m) under 1 km, else "2,4 km" */
export function distText(d: number): string {
  if (d < 975) return `${Math.max(50, Math.round(d / 50) * 50)} m`;
  return `${(Math.round(d / 100) / 10).toFixed(1).replace(".", ",")} km`;
}

/** The two boards of the direction post at road start (x, z); k = road index (picks the far target): [label, target] (nearest near-target over 120 m, then a far one). */
export function dirBoards(x: number, z: number, k: number): { label: string; brown: boolean; tx: number; tz: number }[] {
  const out: { label: string; brown: boolean; tx: number; tz: number }[] = [];
  const near = NEAR_TARGETS
    .map((t) => ({ t, d: Math.hypot(t.x - x, t.z - z) }))
    .filter((q) => q.d > 120)
    .sort((a, b) => a.d - b.d)[0];
  if (near) out.push({ label: `${near.t.text} ${distText(near.d)}`, brown: near.t.brown, tx: near.t.x, tz: near.t.z });
  const far = FAR_TARGETS[k % FAR_TARGETS.length];
  out.push({ label: `${far.text} ${distText(Math.hypot(far.x - x, far.z - z))}`, brown: far.brown, tx: far.x, tz: far.z });
  return out;
}

/** Is this road one that gets a street-name / direction post (same rule as props.placeStreetFurniture)? */
export function signRoad(f: WorldFeatures, i: number, village: [number, number]): boolean {
  const r = f.roads[i];
  if (r.kind !== "street" && r.kind !== "main") return false;
  const [x0, z0] = r.points[0];
  return Math.hypot(x0 - village[0], z0 - village[1]) <= 1100;
}

/** Downhill pistes with a ref that start near a lift's top station (the runs it serves), up to n, unique refs. */
export function servedPistes(lift: LiftData, pistes: PisteData[], n = 3): { p: PisteData; end: [number, number] }[] {
  const [tx, tz] = lift.points[lift.points.length - 1];
  const out: { p: PisteData; end: [number, number] }[] = [];
  const refs = new Set<string>();
  const cands = pistes
    .filter((p) => p.type === "downhill" && !p.area && p.ref && p.points.length >= 2)
    .map((p) => {
      const a = p.points[0], b = p.points[p.points.length - 1];
      const da = Math.hypot(a[0] - tx, a[1] - tz), db = Math.hypot(b[0] - tx, b[1] - tz);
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
export const pisteColor = (p: PisteData): string => DIFFICULTY_COLOR[p.difficulty];
/** "N · North", "6 · Levi Six" */
export const liftText = (l: LiftData): string | null => (l.ref ? `${l.ref} · ${l.label ?? l.name}` : null);

/** Every label the props may use (a superset of what gets placed), for the sign atlas. */
export function realSignLabels(f: WorldFeatures, village: [number, number]): SignLabels {
  const streets = new Set<string>();
  const dirs: SignLabels["dirs"] = [];
  f.roads.forEach((r, i) => {
    if (!signRoad(f, i, village)) return;
    if (r.kind === "street") { if (r.name) streets.add(r.name); return; }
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

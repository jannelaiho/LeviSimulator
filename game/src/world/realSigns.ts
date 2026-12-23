import type { LiftData, PisteData, WorldFeatures } from "../types";
import signs from "../../../places/levi/signs.json" with { type: "json" };
import { runLabel } from "./runLabels";
import type { SignLabels } from "./signs";
import { WALKWAY_SIGN, walkways } from "./walkways";

export interface DirTarget {
  text: string;
  x: number;
  z: number;
  brown: boolean;
}
export const NEAR_TARGETS: DirTarget[] = signs.nearTargets;
export const FAR_TARGETS: DirTarget[] = signs.farTargets;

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
  return Math.hypot(x0 - village[0], z0 - village[1]) <= signs.signRoadRadius;
}

export function servedPistes(lift: LiftData, f: WorldFeatures, n = 3): { p: PisteData; end: [number, number] }[] {
  const [tx, tz] = lift.points[lift.points.length - 1];
  const out: { p: PisteData; end: [number, number] }[] = [];
  const refs = new Set<string>();
  const cands = f.pistes
    .filter((p) => p.type === "downhill" && !p.area && p.points.length >= 2 && runLabel(f, p))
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
    const ref = runLabel(f, q.p)!.ref;
    if (refs.has(ref)) continue;
    refs.add(ref);
    out.push({ p: q.p, end: q.end });
    if (out.length >= n) break;
  }
  return out;
}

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
  if (walkways(f).length) dirs.push({ text: WALKWAY_SIGN, brown: false });
  const pistes: SignLabels["pistes"] = [];
  const lifts: string[] = [];
  for (const l of f.lifts) {
    const t = liftText(l);
    if (t) lifts.push(t);
    for (const { p } of servedPistes(l, f)) {
      const r = runLabel(f, p)!;
      pistes.push({ ref: r.ref, color: r.color });
    }
  }
  return { streets: [...streets], dirs, pistes, lifts };
}

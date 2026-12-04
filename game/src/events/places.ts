/**
 * Where happenings take place: resolved once from world features (venues, pistes, roads, square).
 * Deterministic: the same world gives the same places on every client.
 */
import * as THREE from "three";
import type { Pt, VenueData, World } from "../types";

export class Path {
  readonly cum: number[] = [0];
  readonly total: number;
  constructor(readonly pts: Pt[]) {
    for (let i = 1; i < pts.length; i++) this.cum.push(this.cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    this.total = this.cum[this.cum.length - 1] || 1;
  }
  /** Point at distance s (clamped); writes [x, z, dirX, dirZ]. */
  at(s: number, out: number[] = [0, 0, 0, 0]): number[] {
    s = Math.max(0, Math.min(this.total, s));
    let i = 1;
    while (i < this.pts.length - 1 && this.cum[i] < s) i++;
    const a = this.pts[i - 1], b = this.pts[Math.min(i, this.pts.length - 1)];
    const L = this.cum[i] - this.cum[i - 1] || 1;
    const t = (s - this.cum[i - 1]) / L;
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    const dx = b[0] - a[0], dz = b[1] - a[1], dl = Math.hypot(dx, dz) || 1;
    out[2] = dx / dl;
    out[3] = dz / dl;
    return out;
  }
}

export interface Gate {
  x: number;
  z: number;
  /** pole offset direction (unit, across the course) */
  ox: number;
  oz: number;
  red: boolean;
}

export interface Places {
  square: Pt;
  torch: { path: Path; name: string; base: Pt };
  slalom: { path: Path; name: string; start: Pt; finish: Pt; office: Pt; gates: Gate[] };
  /** reindeer race: straight track a -> b, betting stand near a */
  field: { a: Pt; b: Pt; stand: Pt };
  foam: VenueData | null;
  arena: VenueData | null;
  sauna: VenueData | null;
  /** bar doors in a walkable chain (polttarit / celebrity routes) */
  barRoute: Pt[];
  bus: { path: Path; stop: number };
  hotels: Pt[];
  santa: Pt;
  sculptures: Pt[];
}

const v3 = new THREE.Vector3();
/** Straight line clear of buildings? */
function clearLine(w: World, a: Pt, b: Pt, step = 3): boolean {
  const L = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(L / step));
  for (let i = 1; i < n; i++) {
    v3.set(a[0] + ((b[0] - a[0]) * i) / n, 0, a[1] + ((b[1] - a[1]) * i) / n);
    if (w.collide(v3, 0.6)) return false;
  }
  return true;
}
function free(w: World, x: number, z: number, r: number): boolean {
  v3.set(x, 0, z);
  return !w.collide(v3, r) && !w.isOnRoad(x, z);
}
/** Step out from a door along the venue's outward normal. */
function outside(v: VenueData, d: number): Pt {
  const ox = v.door[0] - v.x, oz = v.door[1] - v.z;
  const l = Math.hypot(ox, oz) || 1;
  return [v.door[0] + (ox / l) * d, v.door[1] + (oz / l) * d];
}
export { outside as doorFront };

function downhill(w: World, pts: Pt[]): Pt[] {
  const a = pts[0], b = pts[pts.length - 1];
  return w.heightAt(a[0], a[1]) >= w.heightAt(b[0], b[1]) ? pts.slice() : pts.slice().reverse();
}

function nearPiste(w: World, id: string, x: number, z: number, minLen: number): { pts: Pt[]; name: string } {
  const f = w.features;
  const byId = f.pistes.find((p) => p.id === id && !p.area);
  if (byId) return { pts: downhill(w, byId.points), name: byId.name };
  // fallback: the downhill centreline that ends nearest (x, z) and is long enough
  let best = f.pistes[0], bd = Infinity;
  for (const p of f.pistes) {
    if (p.area || p.type !== "downhill") continue;
    const path = new Path(p.points);
    if (path.total < minLen) continue;
    for (const e of [p.points[0], p.points[p.points.length - 1]]) {
      const d = Math.hypot(e[0] - x, e[1] - z);
      if (d < bd) {
        bd = d;
        best = p;
      }
    }
  }
  return { pts: downhill(w, best.points), name: best.name };
}

export function buildPlaces(w: World): Places {
  const f = w.features;
  const sq = ((w as unknown as { stats?: { square?: Pt } }).stats?.square ?? [-1440, -1780]) as Pt;
  const village = f.spawns.find((s) => s.id === "village") ?? { x: sq[0], z: sq[1] };
  const front = f.spawns.find((s) => s.id === "frontslope") ?? { x: -1415, z: -1593 };
  const venue = (re: RegExp, kind?: string) => f.venues.find((v) => re.test(v.name) && (!kind || v.kind === kind)) ?? null;

  // ---- torchlight descent: the long front-slope run down to the North chair
  const tp = nearPiste(w, "piste33513164", front.x, front.z, 400);
  const torchPath = new Path(tp.pts);
  const tb = tp.pts[tp.pts.length - 1];

  // ---- slalom: the short steep front-slope run
  const sp = nearPiste(w, "piste1378406777", front.x, front.z, 200);
  const sPath = new Path(sp.pts);
  const gates: Gate[] = [];
  const o = [0, 0, 0, 0];
  const n = Math.max(6, Math.floor((sPath.total - 40) / 24));
  for (let i = 0; i < n; i++) {
    const s = 25 + ((sPath.total - 45) * i) / (n - 1);
    sPath.at(s, o);
    const side = i % 2 ? 1 : -1;
    const ox = -o[3], oz = o[2];
    gates.push({ x: o[0] + ox * side * 3.2, z: o[1] + oz * side * 3.2, ox, oz, red: i % 2 === 0 });
  }
  const sFin = sp.pts[sp.pts.length - 1];
  sPath.at(sPath.total - 1, o);
  const office: Pt = [sFin[0] + o[2] * 10 - o[3] * 8, sFin[1] + o[3] * 10 + o[2] * 8];

  // ---- reindeer field: flattest clear 150 m straight within ~700 m of the village
  let field = { a: [village.x + 120, village.z] as Pt, b: [village.x + 270, village.z] as Pt, stand: [village.x + 115, village.z + 12] as Pt };
  let bestScore = Infinity;
  for (let r = 160; r <= 700; r += 40)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const ax = village.x + Math.cos(a) * r, az = village.z + Math.sin(a) * r;
      for (let dk = 0; dk < 4; dk++) {
        const d = (dk / 4) * Math.PI;
        const bx = ax + Math.cos(d) * 150, bz = az + Math.sin(d) * 150;
        let ok = true, hmin = Infinity, hmax = -Infinity;
        for (let i = 0; i <= 10 && ok; i++) {
          const x = ax + ((bx - ax) * i) / 10, z = az + ((bz - az) * i) / 10;
          for (const lat of [-9, 0, 9]) {
            const px = x - Math.sin(d) * lat, pz = z + Math.cos(d) * lat;
            if (!free(w, px, pz, 2) || w.pisteAt(px, pz)) ok = false;
          }
          const h = w.heightAt(x, z);
          hmin = Math.min(hmin, h);
          hmax = Math.max(hmax, h);
        }
        if (!ok) continue;
        const score = (hmax - hmin) * 10 + r * 0.01;
        if (score < bestScore) {
          bestScore = score;
          field = { a: [ax, az], b: [bx, bz], stand: [ax - Math.sin(d) * 16 - Math.cos(d) * 6, az + Math.cos(d) * 16 - Math.sin(d) * 6] };
        }
      }
    }

  // ---- bars in a walkable chain from the square
  const bars = f.venues.filter((v) => (v.kind === "bar" || v.kind === "club") && Math.hypot(v.door[0] - sq[0], v.door[1] - sq[1]) < 450).map((v) => outside(v, 3));
  const route: Pt[] = [];
  if (bars.length) {
    let cur = bars.reduce((b, p) => (Math.hypot(p[0] - sq[0], p[1] - sq[1]) < Math.hypot(b[0] - sq[0], b[1] - sq[1]) ? p : b));
    const left = bars.filter((b) => b !== cur);
    route.push(cur);
    while (left.length && route.length < 8) {
      left.sort((p, q) => Math.hypot(p[0] - cur[0], p[1] - cur[1]) - Math.hypot(q[0] - cur[0], q[1] - cur[1]));
      const i = left.findIndex((p) => clearLine(w, cur, p));
      const next = left.splice(i >= 0 ? i : 0, 1)[0];
      route.push(next);
      cur = next;
    }
  }

  // ---- tour bus: in along the main road, stop nearest the hotel
  const road = (id: string) => f.roads.find((r) => r.id === id)?.points ?? [];
  let busPts: Pt[] = [...road("r1015672969"), ...road("r50918622").slice(1)];
  if (busPts.length < 2) busPts = [[village.x, village.z + 300], [village.x, village.z + 20]];
  const bus = new Path(busPts);
  let stop = bus.total * 0.6, sd = Infinity;
  for (let s = 0; s < bus.total; s += 4) {
    bus.at(s, o);
    const d = Math.hypot(o[0] - village.x, o[1] - village.z);
    if (d < sd) {
      sd = d;
      stop = s;
    }
  }
  const hotels = f.venues.filter((v) => v.kind === "hotel" && Math.hypot(v.door[0] - village.x, v.door[1] - village.z) < 500).map((v) => outside(v, 1.5));

  // ---- square: Santa's sleigh and the sculpture plots
  const ring = (r0: number, count: number, spacing: number): Pt[] => {
    const out: Pt[] = [];
    for (let r = r0; r < r0 + 30 && out.length < count; r += 3)
      for (let k = 0; k < 36 && out.length < count; k++) {
        const a = (k / 36) * Math.PI * 2 + r * 0.1;
        const x = sq[0] + Math.cos(a) * r, z = sq[1] + Math.sin(a) * r;
        if (!free(w, x, z, 2.6)) continue;
        if (out.some((p) => Math.hypot(p[0] - x, p[1] - z) < spacing)) continue;
        out.push([x, z]);
      }
    return out;
  };
  const santa = ring(10, 1, 1)[0] ?? [sq[0] + 10, sq[1]];
  const sculptures = ring(19, 4, 9).filter((p) => Math.hypot(p[0] - santa[0], p[1] - santa[1]) > 8);

  return {
    square: sq,
    torch: { path: torchPath, name: tp.name || "Front Slope", base: tb },
    slalom: { path: sPath, name: sp.name || "Front Slope", start: sp.pts[0], finish: sFin, office, gates },
    field,
    foam: venue(/Hissi Apr/i) ?? f.venues.find((v) => v.kind === "club") ?? null,
    arena: venue(/Areena/i) ?? null,
    sauna: f.venues.find((v) => v.kind === "sauna") ?? null,
    barRoute: route.length ? route : [sq],
    bus: { path: bus, stop },
    hotels: hotels.length ? hotels : [[village.x, village.z]],
    santa,
    sculptures,
  };
}

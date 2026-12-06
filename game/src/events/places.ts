/**
 * Where happenings take place: resolved once from world features (venues, pistes, roads, square).
 * Deterministic: the same world gives the same places on every client.
 */
import * as THREE from "three";
import type { Pt, VenueData, World } from "../types";
import { iceField, pointInPoly, shoreDist, thicknessAt } from "../sim/iceField";
import { busDrive } from "./busRoute"; // (busfix)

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
    const a = this.pts[i - 1],
      b = this.pts[Math.min(i, this.pts.length - 1)];
    const L = this.cum[i] - this.cum[i - 1] || 1;
    const t = (s - this.cum[i - 1]) / L;
    out[0] = a[0] + (b[0] - a[0]) * t;
    out[1] = a[1] + (b[1] - a[1]) * t;
    const dx = b[0] - a[0],
      dz = b[1] - a[1],
      dl = Math.hypot(dx, dz) || 1;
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
  /** tour bus: the whole drive (way in, stop at path distance `stop`, way out); wid = road width per path point (busfix) */
  bus: { path: Path; stop: number; wid: number[] };
  hotels: Pt[];
  santa: Pt;
  sculptures: Pt[];
  /** big air: kicker on the Fun Park run (lip at path distance s, riders come from `start`) */
  kicker: { path: Path; name: string; s: number; lip: Pt; dir: Pt; start: Pt; table: Pt; land: Pt };
  /** reindeer sled derby: closed loop on a frozen lake (or a field), herders' tent by the start line */
  derby: { name: string; loop: Path; tent: Pt; start: Pt; dir: Pt; lake: boolean };
  /** karaoke night: a bar near the square (interior id = venue id) */
  karaoke: { id: string; name: string; door: Pt; venue: VenueData } | null;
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
  const ox = v.door[0] - v.x,
    oz = v.door[1] - v.z;
  const l = Math.hypot(ox, oz) || 1;
  return [v.door[0] + (ox / l) * d, v.door[1] + (oz / l) * d];
}
export { outside as doorFront };

function downhill(w: World, pts: Pt[]): Pt[] {
  const a = pts[0],
    b = pts[pts.length - 1];
  return w.heightAt(a[0], a[1]) >= w.heightAt(b[0], b[1]) ? pts.slice() : pts.slice().reverse();
}

function nearPiste(w: World, id: string, x: number, z: number, minLen: number): { pts: Pt[]; name: string } {
  const f = w.features;
  const byId = f.pistes.find((p) => p.id === id && !p.area);
  if (byId) return { pts: downhill(w, byId.points), name: byId.name };
  // fallback: the downhill centreline that ends nearest (x, z) and is long enough
  let best = f.pistes[0],
    bd = Infinity;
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
    const ox = -o[3],
      oz = o[2];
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
      const ax = village.x + Math.cos(a) * r,
        az = village.z + Math.sin(a) * r;
      for (let dk = 0; dk < 4; dk++) {
        const d = (dk / 4) * Math.PI;
        const bx = ax + Math.cos(d) * 150,
          bz = az + Math.sin(d) * 150;
        let ok = true,
          hmin = Infinity,
          hmax = -Infinity;
        for (let i = 0; i <= 10 && ok; i++) {
          const x = ax + ((bx - ax) * i) / 10,
            z = az + ((bz - az) * i) / 10;
          for (const lat of [-9, 0, 9]) {
            const px = x - Math.sin(d) * lat,
              pz = z + Math.cos(d) * lat;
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
  const bars = f.venues
    .filter((v) => (v.kind === "bar" || v.kind === "club") && Math.hypot(v.door[0] - sq[0], v.door[1] - sq[1]) < 450)
    .map((v) => outside(v, 3));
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

  // ---- tour bus: in along the main road, stop nearest the village centre
  // (busfix) the drive now starts far down the Kittilä road and carries on out of the village (src/events/busRoute.ts);
  // the stop itself is where it always was
  const drive = busDrive(f.roads, village);
  const bus = new Path(drive.pts);
  let stop = bus.total * 0.6,
    sd = Infinity;
  for (let s = 0; s < bus.total; s += 1) {
    bus.at(s, o);
    const d = Math.hypot(o[0] - drive.stop[0], o[1] - drive.stop[1]);
    if (d < sd) {
      sd = d;
      stop = s;
    }
  }
  const hotels = f.venues.filter((v) => v.kind === "hotel" && Math.hypot(v.door[0] - village.x, v.door[1] - village.z) < 500).map((v) => outside(v, 1.5));

  // ---- square: Santa's sleigh and the sculpture plots
  const ring = (r0: number, count: number, spacing: number, ok?: (x: number, z: number) => boolean): Pt[] => {
    const out: Pt[] = [];
    for (let r = r0; r < r0 + 30 && out.length < count; r += 3)
      for (let k = 0; k < 36 && out.length < count; k++) {
        const a = (k / 36) * Math.PI * 2 + r * 0.1;
        const x = sq[0] + Math.cos(a) * r,
          z = sq[1] + Math.sin(a) * r;
        if (!free(w, x, z, 2.6) || (ok && !ok(x, z))) continue;
        if (out.some((p) => Math.hypot(p[0] - x, p[1] - z) < spacing)) continue;
        out.push([x, z]);
      }
    return out;
  };
  const santa = ring(10, 1, 1)[0] ?? [sq[0] + 10, sq[1]];
  // (solid2) the sculptures and their snow blocks (x + 2.4, z + 1.2) are solid while built and NPC traffic does not dodge: off the roads
  const offRoad = (x: number, z: number) =>
    [
      [0, 0],
      [2.2, 0],
      [-2.2, 0],
      [0, 2.2],
      [0, -2.2],
      [2.4, 1.2],
      [3.2, 1.2],
      [2.4, 2],
      [3.2, 2],
    ].every(([dx, dz]) => !w.isOnRoad(x + dx, z + dz));
  const sculptures = ring(19, 4, 9, offRoad).filter((p) => Math.hypot(p[0] - santa[0], p[1] - santa[1]) > 8);

  // ---- big air kicker: on the Fun Park run where a ~70 m in-run meets a steeper landing
  const kp = nearPiste(w, "piste1378406771", front.x, front.z, 250);
  const kPath = new Path(kp.pts);
  const grade = (s0: number, s1: number) => {
    const a = kPath.at(s0),
      b = kPath.at(s1);
    return (w.heightAt(a[0], a[1]) - w.heightAt(b[0], b[1])) / Math.max(1, s1 - s0);
  };
  // straight approach line from 50 m up the run to the lip
  const approach = (s: number): [number, number] => {
    const a = kPath.at(s - 50),
      b = kPath.at(s);
    const l = Math.hypot(b[0] - a[0], b[1] - a[1]) || 1;
    return [(b[0] - a[0]) / l, (b[1] - a[1]) / l];
  };
  let kS = Math.min(kPath.total - 45, 90),
    kBest = -Infinity;
  for (let s = 60; s < kPath.total - 45; s += 5) {
    const inrun = grade(s - 50, s),
      landing = grade(s + 6, s + 34);
    const a = kPath.at(s),
      [ux, uz] = approach(s);
    const out = kPath.at(s + 25);
    const bend = 1 - (ux * out[2] + uz * out[3]); // 0 = the run keeps going straight after the lip
    // in-run steep enough to get going, landing steeper than the take-off, straight, nothing in the way
    const sc = Math.min(inrun, 0.3) * 3 + Math.min(landing - inrun * 0.5, 0.25) * 4 - bend * 6 - (free(w, a[0], a[1], 3) ? 0 : 9);
    if (sc > kBest) {
      kBest = sc;
      kS = s;
    }
  }
  const kl = kPath.at(kS);
  const [kux, kuz] = approach(kS);
  const kLand = kPath.at(Math.min(kPath.total, kS + 30));
  const kicker = {
    path: kPath,
    name: kp.name || "the Fun Park",
    s: kS,
    lip: [kl[0], kl[1]] as Pt,
    dir: [kux, kuz] as Pt,
    start: [kl[0] - kux * 50, kl[1] - kuz * 50] as Pt,
    // judges' table beside the landing (on the side away from the run)
    table: [kLand[0] - kLand[3] * 16, kLand[1] + kLand[2] * 16] as Pt,
    land: [kLand[0], kLand[1]] as Pt,
  };

  // ---- reindeer sled derby: an oval on the nearest frozen lake with solid ice, else around the field
  let derby: Places["derby"] | null = null;
  const lakes = iceField(f)
    .lakes.filter((L) => L.lake.kind !== "river" && L.lake.area > 4000)
    .sort(
      (a, b) =>
        Math.hypot((a.minX + a.maxX) / 2 - village.x, (a.minZ + a.maxZ) / 2 - village.z) -
        Math.hypot((b.minX + b.maxX) / 2 - village.x, (b.minZ + b.maxZ) / 2 - village.z),
    );
  for (const L of lakes.slice(0, 4)) {
    if (derby) break;
    const cx = (L.minX + L.maxX) / 2,
      cz = (L.minZ + L.maxZ) / 2;
    const wide = L.maxX - L.minX >= L.maxZ - L.minZ;
    for (let k = 0; k < 8 && !derby; k++) {
      const shrink = 1 - k * 0.07;
      let ra = ((wide ? L.maxX - L.minX : L.maxZ - L.minZ) / 2 - 16) * shrink,
        rb = ((wide ? L.maxZ - L.minZ : L.maxX - L.minX) / 2 - 12) * shrink;
      ra = Math.min(ra, 70);
      rb = Math.min(rb, 35);
      if (ra < 20 || rb < 9) break;
      const pts: Pt[] = [];
      let ok = true;
      const N = 28;
      for (let i = 0; i <= N && ok; i++) {
        const a = (i / N) * Math.PI * 2;
        const u = Math.cos(a) * ra,
          v = Math.sin(a) * rb;
        const x = cx + (wide ? u : v),
          z = cz + (wide ? v : u);
        for (const lat of [-6, 0, 6]) {
          const nx = Math.cos(a) / ra,
            nz = Math.sin(a) / rb,
            nl = Math.hypot(nx, nz) || 1;
          const qx = x + ((wide ? nx : nz) / nl) * lat,
            qz = z + ((wide ? nz : nx) / nl) * lat;
          if (!pointInPoly(qx, qz, L.lake.outline) || shoreDist(qx, qz, L.lake.outline).d < 4 || thicknessAt(L, qx, qz).t < 20) ok = false;
        }
        pts.push([x, z]);
      }
      if (!ok) continue;
      const loop = new Path(pts);
      const st = loop.at(0);
      // tent on the shore side of the start line
      const ox = st[0] - cx,
        oz = st[1] - cz,
        ol = Math.hypot(ox, oz) || 1;
      const tent: Pt = [st[0] + (ox / ol) * 9, st[1] + (oz / ol) * 9];
      derby = {
        name: L.lake.name && L.lake.name !== "Lake" ? L.lake.name : "the village lake",
        loop,
        tent,
        start: [st[0], st[1]],
        dir: [st[2], st[3]],
        lake: true,
      };
    }
  }
  if (!derby) {
    const [ax, az] = field.a,
      [bx, bz] = field.b;
    const mx = (ax + bx) / 2,
      mz = (az + bz) / 2,
      ux = (bx - ax) / 150,
      uz = (bz - az) / 150;
    const pts: Pt[] = [];
    for (let i = 0; i <= 28; i++) {
      const a = (i / 28) * Math.PI * 2;
      pts.push([mx + ux * Math.cos(a) * 60 - uz * Math.sin(a) * 14, mz + uz * Math.cos(a) * 60 + ux * Math.sin(a) * 14]);
    }
    const loop = new Path(pts);
    const st = loop.at(0);
    derby = { name: "the reindeer field", loop, tent: [st[0] + ux * 9, st[1] + uz * 9], start: [st[0], st[1]], dir: [st[2], st[3]], lake: false };
  }

  // ---- karaoke: the bar nearest the square
  const kBar = f.venues
    .filter((v) => v.kind === "bar")
    .sort((a, b) => Math.hypot(a.door[0] - sq[0], a.door[1] - sq[1]) - Math.hypot(b.door[0] - sq[0], b.door[1] - sq[1]))[0];

  return {
    square: sq,
    torch: { path: torchPath, name: tp.name || "Front Slope", base: tb },
    slalom: { path: sPath, name: sp.name || "Front Slope", start: sp.pts[0], finish: sFin, office, gates },
    field,
    foam: venue(/Hissi Apr/i) ?? f.venues.find((v) => v.kind === "club") ?? null,
    arena: venue(/Areena/i) ?? null,
    sauna: f.venues.find((v) => v.kind === "sauna") ?? null,
    barRoute: route.length ? route : [sq],
    bus: { path: bus, stop, wid: drive.wid },
    hotels: hotels.length ? hotels : [[village.x, village.z]],
    santa,
    sculptures,
    kicker,
    derby,
    karaoke: kBar ? { id: kBar.id, name: kBar.name, door: outside(kBar, 3), venue: kBar } : null,
  };
}

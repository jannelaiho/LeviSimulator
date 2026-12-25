import * as THREE from "three";
import { featureAnchor } from "../place/anchors";
import { apresVenue, VILLAGE_SQUARE } from "../sim/hopSpots";
import type { Pt, VenueData, World } from "../types";
import { iceField, pointInPoly, shoreDist, thicknessAt } from "../sim/iceField";
import { busDrive } from "./busRoute";
import { barWalk, type BarWalk } from "../../../places/levi/content/events/barWalk";
import { Path } from "./path";
import { squareSpots } from "../world/squareSpots";

export { Path };

export interface Gate {
  x: number;
  z: number;
  ox: number;
  oz: number;
  red: boolean;
}

export interface Places {
  square: Pt;
  torch: { path: Path; name: string; base: Pt };
  slalom: { path: Path; name: string; start: Pt; finish: Pt; office: Pt; gates: Gate[] };
  field: { a: Pt; b: Pt; stand: Pt };
  foam: VenueData | null;
  arena: VenueData | null;
  sauna: VenueData | null;
  barRoute: Pt[];
  readonly barWalk: BarWalk;
  bus: { path: Path; stop: number; wid: number[] };
  hotels: Pt[];
  shops: Pt[];
  santa: Pt;
  /** the field of the snowball fight, which the snowball feature finds once the world is built */
  snowfight: Pt;
  airport: Pt;
  sculptures: Pt[];
  kicker: { path: Path; name: string; s: number; lip: Pt; dir: Pt; start: Pt; table: Pt; land: Pt };
  derby: { name: string; loop: Path; tent: Pt; start: Pt; dir: Pt; lake: boolean };
  karaoke: { id: string; name: string; door: Pt; crowd: Pt; venue: VenueData } | null;
}

const v3 = new THREE.Vector3();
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
export const CROWD_R = 2.6;
/** Leaves out a sculpture that would stand against the ice bar or a wall. */
const SCULPTURE_ROOM_M = 3.5;
const DOOR_WAY_M = 3;

/** The nearest open ground beside `at` where a small crowd blocks neither a door nor the way through. */
function besideDoors(w: World, at: Pt): Pt {
  const clear = (x: number, z: number) =>
    free(w, x, z, CROWD_R) &&
    [0, 1, 2, 3].every((k) => !w.isOnRoad(x + Math.cos((k * Math.PI) / 2) * CROWD_R, z + Math.sin((k * Math.PI) / 2) * CROWD_R)) &&
    w.features.venues.every((v) => Math.hypot(v.door[0] - x, v.door[1] - z) > CROWD_R + DOOR_WAY_M);
  for (let r = 4; r <= 10; r++)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const x = at[0] + Math.cos(a) * r,
        z = at[1] + Math.sin(a) * r;
      if (clear(x, z)) return [x, z];
    }
  return at;
}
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

type SpawnPt = { x: number; z: number };
type Slalom = Places["slalom"];
type Field = Places["field"];
type Kicker = Places["kicker"];
type Derby = Places["derby"];

function buildSlalom(w: World, front: SpawnPt): Slalom {
  const sp = nearPiste(w, featureAnchor("event.piste.start"), front.x, front.z, 200);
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
  return { path: sPath, name: sp.name || "Front Slope", start: sp.pts[0], finish: sFin, office, gates };
}

function fieldCandidateOk(w: World, ax: number, az: number, d: number): { hmin: number; hmax: number } | null {
  const bx = ax + Math.cos(d) * 150,
    bz = az + Math.sin(d) * 150;
  let hmin = Infinity,
    hmax = -Infinity;
  for (let i = 0; i <= 10; i++) {
    const x = ax + ((bx - ax) * i) / 10,
      z = az + ((bz - az) * i) / 10;
    for (const lat of [-9, 0, 9]) {
      const px = x - Math.sin(d) * lat,
        pz = z + Math.cos(d) * lat;
      if (!free(w, px, pz, 2) || w.pisteAt(px, pz)) return null;
    }
    const h = w.heightAt(x, z);
    hmin = Math.min(hmin, h);
    hmax = Math.max(hmax, h);
  }
  return { hmin, hmax };
}

function findField(w: World, village: SpawnPt): Field {
  let field: Field = { a: [village.x + 120, village.z], b: [village.x + 270, village.z], stand: [village.x + 115, village.z + 12] };
  let bestScore = Infinity;
  for (let r = 160; r <= 700; r += 40)
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      const ax = village.x + Math.cos(a) * r,
        az = village.z + Math.sin(a) * r;
      for (let dk = 0; dk < 4; dk++) {
        const d = (dk / 4) * Math.PI;
        const h = fieldCandidateOk(w, ax, az, d);
        if (!h) continue;
        const score = (h.hmax - h.hmin) * 10 + r * 0.01;
        if (score < bestScore) {
          bestScore = score;
          field = {
            a: [ax, az],
            b: [ax + Math.cos(d) * 150, az + Math.sin(d) * 150],
            stand: [ax - Math.sin(d) * 16 - Math.cos(d) * 6, az + Math.cos(d) * 16 - Math.sin(d) * 6],
          };
        }
      }
    }
  return field;
}

function buildBarRoute(w: World, f: World["features"], sq: Pt): { route: Pt[]; doorOf: Map<Pt, Pt> } {
  const doorOf = new Map<Pt, Pt>();
  const bars = f.venues
    .filter((v) => (v.kind === "bar" || v.kind === "club") && Math.hypot(v.door[0] - sq[0], v.door[1] - sq[1]) < 450)
    .map((v) => {
      const p = outside(v, 3);
      doorOf.set(p, v.door);
      return p;
    });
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
  return { route, doorOf };
}

function buildBus(f: World["features"], village: SpawnPt): Places["bus"] {
  const drive = busDrive(f.roads, village);
  const bus = new Path(drive.pts);
  const o = [0, 0, 0, 0];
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
  return { path: bus, stop, wid: drive.wid };
}

function nearVillageDoors(f: World["features"], village: SpawnPt, kinds: string[]): Pt[] {
  return f.venues.filter((v) => kinds.includes(v.kind) && Math.hypot(v.door[0] - village.x, v.door[1] - village.z) < 500).map((v) => outside(v, 1.5));
}

const AIRPORT_STEP_M = 7;
const AIRPORT_DOOR_GAP_M = 6.5;

/** a clear spot beside the village spawn: the spawn itself is a hotel door, which would take E from the airport */
function airportSpot(w: World, village: SpawnPt): Pt {
  const doors = w.features.venues.map((v) => v.door);
  for (let r = AIRPORT_STEP_M; r <= AIRPORT_STEP_M * 3; r += AIRPORT_STEP_M / 2) {
    for (let k = 0; k < 16; k++) {
      const a = (k / 16) * Math.PI * 2;
      const x = village.x + Math.cos(a) * r,
        z = village.z + Math.sin(a) * r;
      if (free(w, x, z, 1.5) && doors.every((d) => Math.hypot(d[0] - x, d[1] - z) >= AIRPORT_DOOR_GAP_M)) return [x, z];
    }
  }
  return [village.x, village.z];
}

function buildKicker(w: World, front: SpawnPt): Kicker {
  const kp = nearPiste(w, featureAnchor("event.piste.kids"), front.x, front.z, 250);
  const kPath = new Path(kp.pts);
  const grade = (s0: number, s1: number) => {
    const a = kPath.at(s0),
      b = kPath.at(s1);
    return (w.heightAt(a[0], a[1]) - w.heightAt(b[0], b[1])) / Math.max(1, s1 - s0);
  };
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
    const bend = 1 - (ux * out[2] + uz * out[3]);
    const sc = Math.min(inrun, 0.3) * 3 + Math.min(landing - inrun * 0.5, 0.25) * 4 - bend * 6 - (free(w, a[0], a[1], 3) ? 0 : 9);
    if (sc > kBest) {
      kBest = sc;
      kS = s;
    }
  }
  const kl = kPath.at(kS);
  const [kux, kuz] = approach(kS);
  const kLand = kPath.at(Math.min(kPath.total, kS + 30));
  return {
    path: kPath,
    name: kp.name || "the Fun Park",
    s: kS,
    lip: [kl[0], kl[1]] as Pt,
    dir: [kux, kuz] as Pt,
    start: [kl[0] - kux * 50, kl[1] - kuz * 50] as Pt,
    table: [kLand[0] - kLand[3] * 16, kLand[1] + kLand[2] * 16] as Pt,
    land: [kLand[0], kLand[1]] as Pt,
  };
}

type IceLake = ReturnType<typeof iceField>["lakes"][number];

function lakeLoopFor(L: IceLake, cx: number, cz: number, wide: boolean, shrink: number): Pt[] | "stop" | null {
  let ra = ((wide ? L.maxX - L.minX : L.maxZ - L.minZ) / 2 - 16) * shrink,
    rb = ((wide ? L.maxZ - L.minZ : L.maxX - L.minX) / 2 - 12) * shrink;
  ra = Math.min(ra, 70);
  rb = Math.min(rb, 35);
  if (ra < 20 || rb < 9) return "stop";
  const pts: Pt[] = [];
  const N = 28;
  for (let i = 0; i <= N; i++) {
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
      if (!pointInPoly(qx, qz, L.lake.outline) || shoreDist(qx, qz, L.lake.outline).d < 4 || thicknessAt(L, qx, qz).t < 20) return null;
    }
    pts.push([x, z]);
  }
  return pts;
}

function lakeDerby(f: World["features"], village: SpawnPt): Derby | null {
  const lakes = iceField(f)
    .lakes.filter((L) => L.lake.kind !== "river" && L.lake.area > 4000)
    .sort(
      (a, b) =>
        Math.hypot((a.minX + a.maxX) / 2 - village.x, (a.minZ + a.maxZ) / 2 - village.z) -
        Math.hypot((b.minX + b.maxX) / 2 - village.x, (b.minZ + b.maxZ) / 2 - village.z),
    );
  let derby: Derby | null = null;
  for (const L of lakes.slice(0, 4)) {
    if (derby) break;
    const cx = (L.minX + L.maxX) / 2,
      cz = (L.minZ + L.maxZ) / 2;
    const wide = L.maxX - L.minX >= L.maxZ - L.minZ;
    for (let k = 0; k < 8 && !derby; k++) {
      const pts = lakeLoopFor(L, cx, cz, wide, 1 - k * 0.07);
      if (pts === "stop") break;
      if (!pts) continue;
      const loop = new Path(pts);
      const st = loop.at(0);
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
  return derby;
}

function fieldDerby(field: Field): Derby {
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
  return { name: "the reindeer field", loop, tent: [st[0] + ux * 9, st[1] + uz * 9], start: [st[0], st[1]], dir: [st[2], st[3]], lake: false };
}

export function buildPlaces(w: World): Places {
  const f = w.features;
  const sq = ((w as { stats?: { square?: Pt } }).stats?.square ?? [VILLAGE_SQUARE[0], VILLAGE_SQUARE[1]]) as Pt;
  const village = f.spawns.find((s) => s.id === "village") ?? { x: sq[0], z: sq[1] };
  const front = f.spawns.find((s) => s.id === "frontslope") ?? { x: -1415, z: -1593 };
  const venue = (re: RegExp, kind?: string) => f.venues.find((v) => re.test(v.name) && (!kind || v.kind === kind)) ?? null;

  const tp = nearPiste(w, featureAnchor("event.piste.top"), front.x, front.z, 400);
  const torchPath = new Path(tp.pts);
  const tb = tp.pts[tp.pts.length - 1];
  const slalom = buildSlalom(w, front);
  const field = findField(w, village);
  const { route, doorOf } = buildBarRoute(w, f, sq);
  const bus = buildBus(f, village);
  const hotels = nearVillageDoors(f, village, ["hotel"]);
  const shops = nearVillageDoors(f, village, ["shop", "rental"]);
  const { santa, sculptures } = squareSpots(
    sq,
    (x, z) => !free(w, x, z, 2.6),
    (x, z) => w.isOnRoad(x, z),
  );
  const kicker = buildKicker(w, front);
  const derby = lakeDerby(f, village) ?? fieldDerby(field);

  const kBar = f.venues
    .filter((v) => v.kind === "bar")
    .sort((a, b) => Math.hypot(a.door[0] - sq[0], a.door[1] - sq[1]) - Math.hypot(b.door[0] - sq[0], b.door[1] - sq[1]))[0];

  const walkRoute = route.length ? route : [sq];
  let walk: BarWalk | null = null;
  return {
    square: sq,
    torch: { path: torchPath, name: tp.name || "Front Slope", base: tb },
    slalom,
    field,
    foam: apresVenue(f),
    arena: venue(/Areena/i) ?? null,
    sauna: f.venues.find((v) => v.kind === "sauna") ?? null,
    barRoute: route.length ? route : [sq],
    get barWalk() {
      walk ??= barWalk(
        w,
        walkRoute,
        walkRoute.map((p) => doorOf.get(p) ?? null),
      );
      return walk;
    },
    bus,
    hotels: hotels.length ? hotels : [[village.x, village.z]],
    shops: shops.length ? shops : [[village.x, village.z]],
    santa,
    snowfight: sq,
    airport: airportSpot(w, village),
    sculptures: sculptures.filter(([x, z]) => free(w, x, z, SCULPTURE_ROOM_M)),
    kicker,
    derby,
    karaoke: kBar ? { id: kBar.id, name: kBar.name, door: outside(kBar, 3), crowd: besideDoors(w, outside(kBar, 3)), venue: kBar } : null,
  };
}

const BANNER_OUT_M = [6, 5, 4, 3, 2.2];
const BANNER_ASIDE_M = [0, 1, -1, 2, -2, 3, -3, 4, -4];
const BANNER_POSTS_M = [-3, 3];
const BANNER_LINE_M = [-3, -2, -1, 0, 1, 2, 3];
const BANNER_ROOM_M = 0.4;

/** Where a 6 m banner that points out from a door hangs with its posts off the road: clear of everything solid when it can. */
export function bannerSpot(
  v: VenueData,
  onRoad: (x: number, z: number) => boolean,
  solid: (x: number, z: number, r: number) => boolean,
): [number, number] | null {
  const [ox, oz] = outside(v, 1);
  const nx = ox - v.door[0],
    nz = oz - v.door[1];
  let straight: [number, number] | null = null;
  for (const aside of BANNER_ASIDE_M)
    for (const out of BANNER_OUT_M) {
      const x = v.door[0] + nx * out - nz * aside,
        z = v.door[1] + nz * out + nx * aside;
      if (BANNER_POSTS_M.some((o) => onRoad(x + nx * o, z + nz * o))) continue;
      if (!BANNER_LINE_M.some((o) => solid(x + nx * o, z + nz * o, BANNER_ROOM_M))) return [x, z];
      if (aside === 0) straight ??= [x, z];
    }
  return straight;
}

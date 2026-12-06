/**
 * What the maps show, prepared once from the world data: shapes for the drawn base (lakes, pistes, ski tracks,
 * roads, buildings, lifts), label candidates (street names, piste numbers, lift and lake names, place names) and
 * the fixed places with an icon (venues, bus stops, taxi stands). Things that move or appear later (rental huts,
 * ATMs, activities, players, targets) are read by the maps at draw time instead.
 */
import type { Difficulty, Pt, RoadKind, VenueKind, WorldFeatures } from "../types";
import { xcNet } from "../sim/xcTrack";
import { XC_ENABLED } from "../flags";
import { uprightAngle } from "./mapMath";
import { stopShown } from "../bus/stopNames";

export type ShapeKind = "lake" | "pisteArea" | "piste" | "latu" | "road" | "building" | "lift";

export interface Shape {
  kind: ShapeKind;
  /** x, z pairs in metres */
  pts: Float32Array;
  closed: boolean;
  x0: number;
  z0: number;
  x1: number;
  z1: number;
  /** roads: the road kind; pistes: the difficulty; buildings: "venue" / "home" / ""; lifts: "big" / "small" */
  sub: string;
  /** roads: width in metres */
  width: number;
}

/** Icons on the map, a small consistent set by what you can do there. */
export type PlaceKind = "home" | "bar" | "food" | "shop" | "rental" | "hotel" | "sauna" | "bus" | "taxi" | "atm" | "activity" | "hop";

export interface Place {
  kind: PlaceKind;
  x: number;
  z: number;
  name: string;
  /** what the info card says under the name */
  what: string;
}

export type LabelKind = "street" | "piste" | "lift" | "lake" | "area";

export interface LabelCand {
  kind: LabelKind;
  text: string;
  x: number;
  z: number;
  /** text angle in world terms (radians, along a street or a lift), 0 = horizontal */
  angle: number;
  /** shown only while metres per CSS pixel is at most this */
  maxMpp: number;
  /** and at least this (area names make way for detail when zoomed in) */
  minMpp: number;
  /** higher wins a collision */
  prio: number;
  /** pistes: difficulty for the badge colour */
  diff?: Difficulty;
  /** measured once per font (CSS px), 0 = not yet */
  w: number;
}

export interface MapData {
  shapes: Shape[];
  labels: LabelCand[];
  places: Place[];
  /** the player's own hotel door, if the world has one */
  home: Place | null;
  /** lift ends: [x, z, x, z, ...] bottom and top stations */
  stations: Float32Array;
  half: number;
  size: number;
}

const VENUE_PLACE: Record<VenueKind, PlaceKind> = {
  bar: "bar",
  club: "bar",
  restaurant: "food",
  cafe: "food",
  hotel: "hotel",
  shop: "shop",
  rental: "rental",
  sauna: "sauna",
};

const VENUE_WHAT: Record<VenueKind, string> = {
  bar: "Bar",
  club: "Club",
  restaurant: "Restaurant",
  cafe: "Café",
  hotel: "Hotel",
  shop: "Shop",
  rental: "Ski rental and lift passes",
  sauna: "Sauna",
};

/** Street names: shown up to this many metres per pixel, by road kind. */
const STREET_MAX_MPP: Record<RoadKind, number> = { main: 2.6, street: 1.4, service: 0.6, path: 0.45, track: 0 };
const STREET_PRIO: Record<RoadKind, number> = { main: 40, street: 30, service: 20, path: 10, track: 0 };
/** one name per this many metres of the same street */
const STREET_REPEAT_M = 380;
/** a stretch shorter than this carries no name */
const STREET_MIN_M = 70;
const PISTE_REPEAT_M = 260;
const GENERIC_LAKE = /^(lake|pond|river)$/i;

function shapeOf(kind: ShapeKind, pts: readonly Pt[], closed: boolean, sub: string, width = 0): Shape | null {
  if (pts.length < 2) return null;
  const a = new Float32Array(pts.length * 2);
  let x0 = Infinity,
    z0 = Infinity,
    x1 = -Infinity,
    z1 = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const x = pts[i][0],
      z = pts[i][1];
    a[i * 2] = x;
    a[i * 2 + 1] = z;
    if (x < x0) x0 = x;
    if (x > x1) x1 = x;
    if (z < z0) z0 = z;
    if (z > z1) z1 = z;
  }
  const pad = width / 2;
  return { kind, pts: a, closed, x0: x0 - pad, z0: z0 - pad, x1: x1 + pad, z1: z1 + pad, sub, width };
}

/** Point and direction halfway along a polyline, and its length. */
function midOf(pts: readonly Pt[]): { x: number; z: number; dx: number; dz: number; len: number } {
  let len = 0;
  for (let i = 1; i < pts.length; i++) len += Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
  let left = len / 2;
  for (let i = 1; i < pts.length; i++) {
    const dx = pts[i][0] - pts[i - 1][0],
      dz = pts[i][1] - pts[i - 1][1];
    const d = Math.hypot(dx, dz);
    if (d >= left && d > 0) {
      const t = left / d;
      return { x: pts[i - 1][0] + dx * t, z: pts[i - 1][1] + dz * t, dx, dz, len };
    }
    left -= d;
  }
  const a = pts[0],
    b = pts[pts.length - 1];
  return { x: (a[0] + b[0]) / 2, z: (a[1] + b[1]) / 2, dx: b[0] - a[0], dz: b[1] - a[1], len };
}

/** Keep a candidate only if no kept one with the same text is within `gap` metres. */
function spread(cands: LabelCand[], gap: number): LabelCand[] {
  const out: LabelCand[] = [];
  for (const c of cands) if (!out.some((o) => o.text === c.text && Math.hypot(o.x - c.x, o.z - c.z) < gap)) out.push(c);
  return out;
}

export function buildMapData(f: WorldFeatures, size: number): MapData {
  const shapes: Shape[] = [];
  const add = (s: Shape | null) => {
    if (s) shapes.push(s);
  };
  for (const l of f.lakes ?? []) add(shapeOf("lake", l.outline, true, l.kind));
  for (const p of f.pistes) {
    if (p.type !== "downhill" && p.type !== "snow_park" && p.type !== "sled") continue;
    add(shapeOf(p.area ? "pisteArea" : "piste", p.points, p.area, p.difficulty));
  }
  if (XC_ENABLED) {
    for (const t of xcNet(f).trails) {
      const pts: Pt[] = [];
      for (let i = 0; i < t.xs.length; i += 2) pts.push([t.xs[i], t.zs[i]]);
      pts.push([t.xs[t.xs.length - 1], t.zs[t.zs.length - 1]]);
      add(shapeOf("latu", pts, false, t.lit ? "lit" : ""));
    }
  }
  // wide roads last, so they draw over the lanes that join them
  const roads = f.roads.filter((r) => r.kind !== "track").sort((a, b) => STREET_PRIO[a.kind] - STREET_PRIO[b.kind]);
  for (const r of roads) add(shapeOf("road", r.points, false, r.kind, r.width));

  const home = f.venues.find((v) => /your hotel/i.test(v.name)) ?? null;
  for (const b of f.buildings) add(shapeOf("building", b.points, true, b.venueId ? (home && b.venueId === home.id ? "home" : "venue") : ""));
  const stations: number[] = [];
  for (const l of f.lifts) {
    add(shapeOf("lift", l.points, false, l.ref ? "big" : "small"));
    const a = l.points[0],
      b = l.points[l.points.length - 1];
    if (a && b) stations.push(a[0], a[1], b[0], b[1]);
  }

  // ---- labels
  const streets: LabelCand[] = [];
  for (const r of f.roads) {
    const max = STREET_MAX_MPP[r.kind];
    if (!r.name || !max) continue;
    const m = midOf(r.points);
    if (m.len < STREET_MIN_M) continue;
    streets.push({
      kind: "street",
      text: r.name,
      x: m.x,
      z: m.z,
      angle: uprightAngle(m.dx, m.dz),
      maxMpp: max,
      minMpp: 0,
      prio: STREET_PRIO[r.kind] + Math.min(9, m.len / 100),
      w: 0,
    });
  }
  streets.sort((a, b) => b.prio - a.prio);
  const pistes: LabelCand[] = [];
  for (const p of f.pistes) {
    if (p.type !== "downhill" || p.area || !p.ref) continue;
    const ref = p.ref.split(";")[0].trim();
    if (!ref || ref.length > 5) continue;
    const m = midOf(p.points);
    if (m.len < 120) continue;
    pistes.push({ kind: "piste", text: ref, x: m.x, z: m.z, angle: 0, maxMpp: 3.2, minMpp: 0, prio: 50 + Math.min(9, m.len / 200), diff: p.difficulty, w: 0 });
  }
  pistes.sort((a, b) => b.prio - a.prio);
  const lifts: LabelCand[] = [];
  for (const l of f.lifts) {
    const name = l.label ?? l.name;
    if (!name) continue;
    const m = midOf(l.points);
    const big = !!l.ref;
    lifts.push({ kind: "lift", text: name, x: m.x, z: m.z, angle: uprightAngle(m.dx, m.dz), maxMpp: big ? 5 : 0.8, minMpp: 0, prio: big ? 60 : 15, w: 0 });
  }
  const lakes: LabelCand[] = [];
  for (const l of f.lakes ?? []) {
    if (GENERIC_LAKE.test(l.name) || l.area < 20000) continue;
    let x = 0,
      z = 0;
    for (const p of l.outline) {
      x += p[0];
      z += p[1];
    }
    const n = Math.max(1, l.outline.length);
    lakes.push({
      kind: "lake",
      text: l.name,
      x: x / n,
      z: z / n,
      angle: 0,
      maxMpp: l.area > 300000 ? 12 : 3,
      minMpp: 0,
      prio: 5 + Math.min(20, l.area / 50000),
      w: 0,
    });
  }
  const areas: LabelCand[] = [];
  const village = f.spawns.find((s) => s.id === "village");
  const summit = f.spawns.find((s) => s.id === "summit");
  if (village) areas.push({ kind: "area", text: "Sirkka", x: village.x - 60, z: village.z - 380, angle: 0, maxMpp: 99, minMpp: 1.8, prio: 90, w: 0 });
  if (summit) areas.push({ kind: "area", text: "Levitunturi", x: summit.x, z: summit.z - 140, angle: 0, maxMpp: 99, minMpp: 1.8, prio: 90, w: 0 });
  const labels = [...areas, ...lifts, ...spread(pistes, PISTE_REPEAT_M), ...lakes, ...spread(streets, STREET_REPEAT_M)];
  labels.sort((a, b) => b.prio - a.prio);

  // ---- places with an icon
  const places: Place[] = [];
  let homePlace: Place | null = null;
  for (const v of f.venues) {
    if (home && v.id === home.id) {
      homePlace = { kind: "home", x: v.door[0], z: v.door[1], name: "Your hotel", what: v.name.replace(/\s*\(your hotel\)/i, "") };
      continue;
    }
    places.push({ kind: VENUE_PLACE[v.kind] ?? "food", x: v.door[0], z: v.door[1], name: v.name, what: VENUE_WHAT[v.kind] ?? "" });
  }
  // a stop is called what the ski bus calls it: OpenStreetMap names some after the business beside them
  for (const b of f.busStops ?? []) places.push({ kind: "bus", x: b.x, z: b.z, name: stopShown(b.name), what: "Bus stop" });
  for (const t of f.taxiStands ?? []) places.push({ kind: "taxi", x: t.x, z: t.z, name: "Taxi stand", what: "Taxis wait here" });

  return { shapes, labels, places, home: homePlace, stations: new Float32Array(stations), half: size / 2, size };
}

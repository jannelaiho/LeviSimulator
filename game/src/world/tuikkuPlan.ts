/**
 * (tuikku) Where everything at Tuikkuu goes: pure data from the map (the venue, its OSM octagon, the terrain),
 * shared by the exterior (world/tuikku.ts), the life on the terrace (world/tuikkuLife.ts) and the window view
 * inside (world/tuikkuView.ts). Deterministic, so every client builds the same deck, stairs, chairs and seats.
 *
 * Modelled on the real fell restaurant on the north shoulder of the fell (≈450 m, ~80 m south of the top of
 * T-bar 5): an octagon with a fieldstone ground floor, a dark timber upper floor with a ribbon of panorama
 * windows under a low octagonal pyramid roof, a tall stone chimney and a raised sun deck on the west side
 * (towards the Pallas fells, NW) with an outside stair, the big sun terrace below it, a small green octagonal
 * pavilion to the west, ski racks by the piste side and snowmobiles parked by the track.
 */
import type { Pt, VenueData, WorldFeatures } from "../types";
import { signedArea } from "./util";

export const TUIKKU_BUILDING = "b392977834";
/** the small square shed west of it: drawn as the green octagonal pavilion */
export const TUIKKU_PAVILION = "b1230093264";
export const TUIKKU_NAME = "Tuikkuu";

type HeightAt = (x: number, z: number) => number;

export interface Step {
  x: number;
  z: number;
  hw: number;
  hd: number;
  top: number;
}
export interface Spot {
  x: number;
  z: number;
  yaw: number;
}

export interface TuikkuPlan {
  venue: VenueData;
  /** footprint, wound so the outward normal of edge a->b is (-uz, ux) (town.ts convention) */
  pts: Pt[];
  cx: number;
  cz: number;
  /** lowest terrain on the outline, floor level (town.ts rule), upper floor, wall top, roof apex */
  low: number;
  ground: number;
  floor2: number;
  top: number;
  apex: number;
  /** roof eave overhang (m) */
  overhang: number;
  /** yaw of the interior frame (InteriorSystem: walking in through the door faces -z) */
  doorYaw: number;
  /** index of the footprint edge with the venue door, and the door point on it */
  doorEdge: number;
  door: [number, number];
  /** the raised sun deck west of the building: axis-aligned, its top = the upper floor */
  deck: { x0: number; x1: number; z0: number; z1: number; top: number };
  /** outside stair along the deck's north face, rising west; landing = the top stretch on the deck's level */
  steps: Step[];
  stair: { x0: number; x1: number; z0: number; z1: number; landX0: number; landX1: number };
  /** tall fieldstone chimney against the west wall */
  chimney: { x: number; z: number; w: number; d: number; top: number };
  /** furniture */
  deckChairs: Spot[];
  terraceChairs: Spot[];
  /** picnic tables (bench on both long sides): centre + yaw of the long axis */
  deckTables: Spot[];
  groundTables: Spot[];
  parasols: [number, number][];
  /** outside bar on the deck (counter centre, its front faces yaw) */
  deckBar: Spot;
  racks: { x: number; z: number; yaw: number; len: number }[];
  sleds: Spot[];
  flags: [number, number][];
  pine: [number, number];
  pavilion: { pts: Pt[]; cx: number; cz: number } | null;
  /** NPC skiers: glide in from the piste east of the building to the rack, then walk to the door */
  skiIn: [number, number][];
  heightAt: HeightAt;
}

let cache: TuikkuPlan | null | undefined;

/** The plan, or null when the map has no Tuikkuu (renamed venue, different data). */
export function tuikkuPlan(f: WorldFeatures, heightAt: HeightAt): TuikkuPlan | null {
  if (cache !== undefined) return cache;
  cache = null;
  const venue = f.venues.find((v) => v.name === TUIKKU_NAME);
  const bd = f.buildings.find((b) => b.id === TUIKKU_BUILDING);
  if (!venue || !bd || bd.points.length < 3) return null;
  let pts = bd.points.slice();
  if (signedArea(pts) > 0) pts = pts.reverse();
  const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
  const cz = pts.reduce((s, p) => s + p[1], 0) / pts.length;
  // floor level: the same rule as town.ts / climbShape.ts (uphill edge, capped, raised 0.45)
  let low = Infinity,
    high = -Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % pts.length];
    const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, bz - az) / 2));
    for (let k = 0; k < n; k++) {
      const h = heightAt(ax + ((bx - ax) * k) / n, az + ((bz - az) * k) / n);
      low = Math.min(low, h);
      high = Math.max(high, h);
    }
  }
  const ground = Math.min(high, low + 2.5) + 0.45;
  const height = Math.max(2.4, bd.height || bd.levels * 3 || 3);
  const top = ground + height;
  const floor2 = ground + 3.0;
  const radius = pts.reduce((s, p) => s + Math.hypot(p[0] - cx, p[1] - cz), 0) / pts.length;
  const overhang = 0.9;
  // low pyramid (~23°): the town.ts climb profile for this building rises min(6, √area·½·tan(pitch)) ≈ 4.6 m
  const apex = top + (radius + overhang) * Math.tan((23 * Math.PI) / 180) - 0.25;

  // door edge: the edge nearest the venue door (as town.ts picks it)
  let doorEdge = 0,
    bestD = Infinity;
  for (let i = 0; i < pts.length; i++) {
    const [ax, az] = pts[i],
      [bx, bz] = pts[(i + 1) % pts.length];
    const len = Math.hypot(bx - ax, bz - az);
    if (len < 2.6) continue;
    const t = Math.max(1.3 / len, Math.min(1 - 1.3 / len, ((venue.door[0] - ax) * (bx - ax) + (venue.door[1] - az) * (bz - az)) / (len * len)));
    const d = Math.hypot(ax + (bx - ax) * t - venue.door[0], az + (bz - az) * t - venue.door[1]);
    if (d < bestD) {
      bestD = d;
      doorEdge = i;
    }
  }
  const doorYaw = Math.atan2(-(venue.door[0] - venue.x), -(venue.door[1] - venue.z));

  // ---- the raised sun deck on the west side
  const wx = Math.min(...pts.map((p) => p[0])) + 0.05;
  const deck = { x0: wx - 10.6, x1: wx, z0: cz - 7.4, z1: cz + 3.6, top: floor2 };
  // ---- outside stair along the deck's north face, bottom at the east end, rising west onto a landing
  const sz0 = deck.z0 - 1.5,
    sz1 = deck.z0;
  const xb = wx + 1.6; // bottom end (just clear of the building's NW wall)
  const g0 = heightAt(xb, (sz0 + sz1) / 2);
  const rise = Math.max(0.3, deck.top - g0);
  const n = Math.max(2, Math.ceil(rise / 0.29));
  const run = 0.52;
  const steps: Step[] = [];
  for (let i = 0; i < n; i++) {
    const x = xb - (i + 0.5) * run;
    steps.push({ x, z: (sz0 + sz1) / 2, hw: run / 2, hd: (sz1 - sz0) / 2, top: g0 + ((i + 1) * rise) / n });
  }
  const landX1 = xb - n * run,
    landX0 = landX1 - 1.4;
  steps.push({ x: (landX0 + landX1) / 2, z: (sz0 + sz1) / 2, hw: (landX1 - landX0) / 2, hd: (sz1 - sz0) / 2, top: deck.top });
  const stair = { x0: landX0, x1: xb, z0: sz0, z1: sz1, landX0, landX1 };

  const chimney = { x: wx + 0.25, z: cz - 3.2, w: 1.4, d: 1.25, top: top + 3.2 };

  // ---- deck furniture: deckchairs along the west railing facing the evening sun (WSW), picnic tables, parasols
  const yawTo = (dx: number, dz: number) => Math.atan2(-dx, -dz);
  const sunYaw = yawTo(-0.94, 0.34); // facing WSW
  const deckChairs: Spot[] = [];
  for (let i = 0; i < 6; i++) deckChairs.push({ x: deck.x0 + 1.25, z: deck.z0 + 1.6 + i * 1.45, yaw: sunYaw });
  const deckTables: Spot[] = [
    { x: deck.x0 + 4.6, z: deck.z0 + 2.6, yaw: 0 },
    { x: deck.x0 + 4.6, z: deck.z0 + 6.4, yaw: 0 },
    { x: deck.x0 + 4.6, z: deck.z1 - 1.9, yaw: 0 },
  ];
  const parasols: [number, number][] = [
    [deck.x0 + 2.8, deck.z0 + 4.5],
    [deck.x0 + 2.8, deck.z1 - 3.4],
    [deck.x0 + 7.4, deck.z0 + 4.4],
  ];
  const deckBar: Spot = { x: deck.x1 - 1.5, z: deck.z0 + 3.2, yaw: yawTo(-1, 0) };

  // ---- the sun terrace on the slope below the deck: rows of deckchairs, a few picnic tables
  const terraceChairs: Spot[] = [];
  for (let row = 0; row < 3; row++)
    for (let i = 0; i < 7; i++) {
      const x = deck.x0 - 3.2 - row * 3.4;
      const z = deck.z0 + 0.2 + i * 1.5 + (row % 2) * 0.5;
      terraceChairs.push({ x, z, yaw: sunYaw });
    }
  const groundTables: Spot[] = [
    { x: deck.x0 - 5.0, z: deck.z1 + 5.5, yaw: Math.PI / 2 },
    { x: deck.x0 - 10.0, z: deck.z1 + 5.2, yaw: Math.PI / 2 },
  ];

  // ---- ski racks on the piste side (east / north-east) and by the stair; snowmobiles by the track (south)
  const racks = [
    { x: cx + 13.2, z: cz - 4.2, yaw: 0, len: 5.2 },
    { x: cx - 1.0, z: cz - 13.6, yaw: Math.PI / 2, len: 4.6 },
  ];
  const sleds: Spot[] = [];
  for (let i = 0; i < 5; i++) sleds.push({ x: cx - 4.5 + i * 1.75, z: cz + 16.4, yaw: yawTo(0, 1) });
  const flags: [number, number][] = [
    [cx + 12.6, cz + 14.7],
    [cx + 14.8, cz + 12.9],
    [cx + 17.0, cz + 11.1],
  ];
  const pine: [number, number] = [deck.x0 - 2.2, deck.z0 - 3.4];

  const pb = f.buildings.find((b) => b.id === TUIKKU_PAVILION);
  const pavilion =
    pb && pb.points.length >= 3
      ? { pts: pb.points, cx: pb.points.reduce((s, p) => s + p[0], 0) / pb.points.length, cz: pb.points.reduce((s, p) => s + p[1], 0) / pb.points.length }
      : null;

  // skiers: off the piste that runs north–south ~50 m east, glide west to the east rack
  const skiIn: [number, number][] = [
    [cx + 48, cz - 14],
    [cx + 34, cz - 10],
    [cx + 22, cz - 6.5],
    [cx + 15.2, cz - 4.4],
  ];

  cache = {
    venue,
    pts,
    cx,
    cz,
    low,
    ground,
    floor2,
    top,
    apex,
    overhang,
    doorYaw,
    doorEdge,
    door: [venue.door[0], venue.door[1]],
    deck,
    steps,
    stair,
    chimney,
    deckChairs,
    terraceChairs,
    deckTables,
    groundTables,
    parasols,
    deckBar,
    racks,
    sleds,
    flags,
    pine,
    pavilion,
    skiIn,
    heightAt,
  };
  return cache;
}

/** Already-built plan (null before the world loaded / without Tuikkuu). */
export function currentTuikkuPlan(): TuikkuPlan | null {
  return cache ?? null;
}

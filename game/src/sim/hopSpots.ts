import { spotTaken } from "../world/takenSpots";
import { findTagged } from "../place/venues";
import type { WorldFeatures } from "../types";
import type { SimWorld, Vec3 } from "./types";
import { xcNet } from "./xcTrack";
import { featureAnchor } from "../place/anchors.ts";

export interface Hotspot {
  id: string;
  name: string;
  what: string;
  x: number;
  z: number;
  yaw?: number;
}

type At = { x: number; z: number } | null;

export const VILLAGE_SQUARE: readonly [number, number] = [-1440, -1780];

export function apresVenue(f: WorldFeatures): WorldFeatures["venues"][number] | null {
  return findTagged(f.venues, "apres") ?? f.venues.find((v) => v.kind === "club") ?? null;
}

const SPAWNS: readonly (readonly [string, string, string, string])[] = [
  ["village", "hotel", "Your hotel", "Your room and the ski storage"],
  ["frontslope", "front", "Front Slope", "Express gondoli and the North chair"],
  ["summit", "summit", "Levitunturi summit", "The top of the fell"],
  [featureAnchor("lift.gondola2000"), "gondola", "Gondoli 2000", "The gondola on the north side"],
  [featureAnchor("lift.sunnyExpress"), "south", "Levi South", "Sunny Express and the South chair"],
  [featureAnchor("lift.west"), "west", "Levi West", "The Levi West chair"],
  [featureAnchor("lift.six"), "east", "Levi Six", "The east side's six-seat chair"],
];

const TOPS: readonly (readonly [string, string, string, string])[] = [
  [featureAnchor("lift.glacier"), "glacier", "Glacier Express top", "The front slopes, from the top"],
  [featureAnchor("lift.rakka"), "rakka", "Rakka top", "The north-west slopes"],
  [featureAnchor("lift.six"), "sixtop", "Levi Six top", "The east slopes"],
  [featureAnchor("lift.sunnyExpress"), "suntop", "Sunny Express top", "The south slopes"],
];

const PISTE_TOPS: readonly (readonly [string, string, string, string])[] = [
  [featureAnchor("piste.southPark"), "southpark", "South Park top", "Advanced run 9.2, down to the park"],
  [featureAnchor("piste.slope13"), "slope13", "Slope 13 top", "The advanced run on the west side"],
  [featureAnchor("piste.slope7b"), "slope7b", "Slope 7B top", "A long, easy cruise on the east side"],
  [featureAnchor("piste.slope8"), "slope8", "Slope 8 top", "The longest easy run of the south slopes"],
];

const WORLD_CUP = featureAnchor("piste.worldCup");

export function hotspotsOf(
  f: WorldFeatures,
  square: At,
  xcStart: At,
  apres: { x: number; z: number; name: string } | null,
  settle: (x: number, z: number) => [number, number] | null,
): Hotspot[] {
  const out: Hotspot[] = [];
  const add = (id: string, name: string, what: string, at: At, yaw?: number) => {
    if (!at) return;
    const p = settle(at.x, at.z);
    if (p) out.push(yaw === undefined ? { id, name, what, x: p[0], z: p[1] } : { id, name, what, x: p[0], z: p[1], yaw });
  };
  for (const [spawn, id, name, what] of SPAWNS) add(id, name, what, f.spawns.find((p) => p.id === spawn) ?? null);
  add("square", "Village square", "Where the happenings start", square);
  add("xc", "Cross-country start", "The latu and the kota", xcStart);
  if (apres) add("apres", apres.name, "Après-ski, from four", apres);
  for (const [lift, id, name, what] of TOPS) {
    const pts = f.lifts.find((l) => l.id === lift)?.points;
    if (!pts || pts.length < 2) continue;
    const top = pts[pts.length - 1],
      bottom = pts[0];
    add(id, name, what, { x: top[0], z: top[1] }, Math.atan2(top[0] - bottom[0], top[1] - bottom[1]));
  }
  for (const [piste, id, name, what] of PISTE_TOPS) {
    const pts = f.pistes.find((p) => p.id === piste && !p.area)?.points;
    if (!pts || pts.length < 2) continue;
    const top = pts[0],
      next = pts[Math.min(3, pts.length - 1)];
    add(id, name, what, { x: top[0], z: top[1] }, Math.atan2(top[0] - next[0], top[1] - next[1]));
  }
  const fell = findTagged(f.venues, "tuikku");
  if (fell) add("tuikku", fell.name, "The fell restaurant and its sun terrace", { x: fell.door[0], z: fell.door[1] });
  const wc = f.pistes.find((p) => p.id === WORLD_CUP)?.points;
  if (wc && wc.length >= 2) {
    const start = wc[0],
      end = wc[wc.length - 1];
    add(
      "worldcup",
      "World Cup start",
      "The top of Levi Black, the slalom slope",
      { x: start[0], z: start[1] },
      Math.atan2(start[0] - end[0], start[1] - end[1]),
    );
  }
  return out;
}

const RINGS = [0, 3, 6, 10, 15, 22];
const ROOM = 0.6;
const POS: Vec3 = { x: 0, y: 0, z: 0 };

export const inTakenSpot = (x: number, z: number): boolean => spotTaken(x, z, ROOM);

export function clearOfSolids(w: SimWorld, x: number, z: number): boolean {
  POS.x = x;
  POS.y = w.heightAt(x, z);
  POS.z = z;
  if (w.collide(POS, ROOM) || POS.x !== x || POS.z !== z) return false;
  return !w.collideThin?.(POS, ROOM) && POS.x === x && POS.z === z;
}

export function landingFree(w: SimWorld, x: number, z: number, h0 = w.heightAt(x, z)): boolean {
  if (!clearOfSolids(w, x, z) || inTakenSpot(x, z)) return false;
  return Math.abs(w.heightAt(x, z) - h0) <= 2.5;
}

export function settleOn(w: SimWorld, x: number, z: number): [number, number] | null {
  const h0 = w.heightAt(x, z);
  let fallback: [number, number] | null = null;
  for (const r of RINGS) {
    const n = r === 0 ? 1 : 16;
    for (let i = 0; i < n; i++) {
      const a = (i / n) * Math.PI * 2 + r * 0.7;
      const cx = x + Math.cos(a) * r,
        cz = z + Math.sin(a) * r;
      if (!landingFree(w, cx, cz, h0)) continue;
      if (!w.pisteAt(cx, cz)) return [cx, cz];
      fallback ??= [cx, cz];
    }
  }
  return fallback;
}

const LISTS = new WeakMap<SimWorld, Hotspot[]>();

export function hopSpots(w: SimWorld): readonly Hotspot[] {
  let l = LISTS.get(w);
  if (!l) {
    const f = w.features;
    const xc = xcNet(f).course?.start ?? xcNet(f).kota;
    const club = apresVenue(f);
    l = hotspotsOf(
      f,
      { x: VILLAGE_SQUARE[0], z: VILLAGE_SQUARE[1] },
      xc ? { x: xc.x, z: xc.z } : null,
      club ? { x: club.door[0], z: club.door[1], name: club.name } : null,
      (x, z) => settleOn(w, x, z),
    );
    LISTS.set(w, l);
  }
  return l;
}

export function hotspotById(w: SimWorld, id: string): Hotspot | null {
  for (const h of hopSpots(w)) if (h.id === id) return h;
  return null;
}

export const HOTSPOT_NEAR = 40;

export function hotspotNear(list: readonly Hotspot[], x: number, z: number): Hotspot | null {
  let best: Hotspot | null = null;
  let bd = HOTSPOT_NEAR;
  for (const h of list) {
    const d = Math.hypot(h.x - x, h.z - z);
    if (d < bd) {
      bd = d;
      best = h;
    }
  }
  return best;
}

const CAR_ROOM = 3.2;

export function landingAt(w: SimWorld, h: Hotspot, cars: readonly { x: number; z: number }[], out: [number, number]): [number, number] {
  const clear = (x: number, z: number) => {
    for (const c of cars) if (Math.hypot(c.x - x, c.z - z) < CAR_ROOM) return false;
    return true;
  };
  out[0] = h.x;
  out[1] = h.z;
  if (clear(h.x, h.z)) return out;
  const h0 = w.heightAt(h.x, h.z);
  for (const r of [4, 7, 10])
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      const x = h.x + Math.cos(a) * r,
        z = h.z + Math.sin(a) * r;
      if (clear(x, z) && landingFree(w, x, z, h0)) {
        out[0] = x;
        out[1] = z;
        return out;
      }
    }
  return out;
}

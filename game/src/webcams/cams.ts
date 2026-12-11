/**
 * The slope webcams: fixed cameras at the places Levi's own resort webcams look at (the front slope, the village,
 * the World Cup slope, the summit, the lift bases). Each is placed from the world data, so it follows the map when
 * the map is rebuilt: a pole beside a lift line or a piste, a few metres up, looking at where people gather.
 * Pure data, no three.js, so a unit test can check that every camera stands above ground and sees open sky.
 */
import { VILLAGE_SQUARE } from "../sim/hopSpots";
import type { Rect } from "../interiors/layout";
import type { WorldFeatures } from "../types";
import { CAM_NAMES, type CamId } from "./names";

export interface Webcam {
  /** stable: tests and the camera list refer to it */
  id: string;
  /** the list shows the village's cameras, then the fell's */
  group: "village" | "slopes";
  /** the place, as the resort's webcam page names it */
  name: string;
  /** what you see there, one short line */
  what: string;
  eye: [number, number, number];
  at: [number, number, number];
  /** vertical field of view, degrees */
  fov: number;
  /** a camera inside a venue: its id. eye and at then stay unset (zero) and the view comes from the room (insideView) */
  inside?: string;
  /** half the slow sweep of a panning camera, radians (0: fixed) */
  pan: number;
}

type P = readonly [number, number] | [number, number];
type Height = (x: number, z: number) => number;

/** a point `d` metres from `a` towards `b`, and `side` metres to the right of that line */
function along(a: P, b: P, d: number, side = 0): [number, number] {
  const dx = b[0] - a[0],
    dz = b[1] - a[1];
  const l = Math.hypot(dx, dz) || 1;
  const ux = dx / l,
    uz = dz / l;
  return [a[0] + ux * d - uz * side, a[1] + uz * d + ux * side];
}

function inside(group: Webcam["group"], id: CamId, venueId: string): Webcam {
  return { id, group, name: CAM_NAMES[id][0], what: CAM_NAMES[id][1], eye: [0, 0, 0], at: [0, 0, 0], fov: 70, pan: 0, inside: venueId };
}

/**
 * Where an indoor camera stands: high in the corner of the room you walk into, by the door wall, looking across it.
 * Interior coordinates (the room's own frame, door in the south wall), from the layout's rooms and spawn.
 */
export function insideView(lay: { rooms: readonly (Rect & { h: number; outdoor?: boolean })[]; spawn: { x: number; z: number } }): {
  eye: [number, number, number];
  at: [number, number, number];
} | null {
  const rooms = lay.rooms.filter((r) => !r.outdoor);
  const here = rooms.find((r) => lay.spawn.x >= r.x0 && lay.spawn.x <= r.x1 && lay.spawn.z >= r.z0 && lay.spawn.z <= r.z1) ?? rooms[0];
  if (!here) return null;
  const cx = (here.x0 + here.x1) / 2;
  const cz = (here.z0 + here.z1) / 2;
  return { eye: [here.x1 - 0.5, Math.min(here.h - 0.35, 2.7), here.z1 - 0.5], at: [cx, 1, cz - (here.z1 - here.z0) * 0.1] };
}

export function webcamsOf(f: WorldFeatures, h: Height): Webcam[] {
  const out: Webcam[] = [];
  const ends = (pts: readonly P[] | undefined): [P, P] | null => (pts && pts.length >= 2 ? [pts[0], pts[pts.length - 1]] : null);
  const lift = (id: string) => ends(f.lifts.find((l) => l.id === id)?.points);
  const piste = (id: string) => ends(f.pistes.find((q) => q.id === id)?.points);
  const road = (id: string) => f.roads.find((r) => r.id === id)?.points;
  const venue = (re: RegExp) => f.venues.find((v) => re.test(v.name));
  const add = (group: Webcam["group"], id: CamId, eye: P, up: number, at: P, atUp: number, fov: number, pan = 0) =>
    out.push({
      id,
      group,
      name: CAM_NAMES[id][0],
      what: CAM_NAMES[id][1],
      eye: [eye[0], h(eye[0], eye[1]) + up, eye[1]],
      at: [at[0], h(at[0], at[1]) + atUp, at[1]],
      fov,
      pan,
    });

  // the village: the square, the main street, the after-ski door, the big club and the front slope's foot
  const tori = road("r31763944");
  const square: P = tori ? [tori.reduce((a, p) => a + p[0], 0) / tori.length, tori.reduce((a, p) => a + p[1], 0) / tori.length] : VILLAGE_SQUARE;
  add("village", "square", along(square, VILLAGE_SQUARE, 24, 0), 30, along(square, VILLAGE_SQUARE, -14), 0, 60, 0.1);
  const street = road("r23447653");
  if (street && street.length >= 4) {
    const e = street[street.length - 1];
    add("village", "street", along(e, street[street.length - 4], -12, 7), 8, along(e, street[street.length - 4], 110), 0, 54, 0.08);
  }
  const hissi = venue(/Hissi Apr/i) ?? f.venues.find((v) => v.kind === "club");
  if (hissi) add("village", "apres", along(hissi.door, VILLAGE_SQUARE, 34, -10), 7, hissi.door, 1, 56);
  const areena = venue(/Porsas Areena/i) ?? venue(/Hullu Porsas/i);
  if (areena) add("village", "porsas", along(areena.door, VILLAGE_SQUARE, 40, 12), 9, areena.door, 1, 56, 0.08);
  // the club's own dance floor, from the room's corner (the view comes from the interior's layout when it is picked)
  const club = f.venues.find((v) => v.name === "Hullu Porsas" && v.kind === "club");
  if (club) out.push(inside("village", "porsasIn", club.id));
  const glacier = lift("lift1101784316");
  const front = f.spawns.find((s) => s.id === "frontslope");
  const express = lift("lift50918631");
  const north = lift("lift23483657");
  // the whole front slope, from below the lift bottoms looking straight up the North chair's line (piste N.1)
  if (north) add("village", "front", along(north[0], north[1], -110, -20), 24, along(north[0], north[1], 170), 0, 50, 0.14);
  else if (glacier && front) {
    const base: P = [front.x, front.z];
    add("village", "front", along(base, glacier[1], -45, 20), 14, along(base, glacier[1], 140), 0, 52, 0.12);
  }
  // the busy lift bottoms beside the front slope, close and low enough to see who stands in the queue
  if (express && north) {
    const foot: P = [(express[0][0] + north[0][0]) / 2, (express[0][1] + north[0][1]) / 2];
    add("village", "liftBase", along(foot, express[1], -38, 10), 8, foot, 1.5, 54, 0.1);
  }

  // the fell: the front slopes' top, the World Cup slope, the summit and the other lift bases
  if (glacier) add("slopes", "frontTop", along(glacier[1], glacier[0], 110, 30), 18, glacier[1], 3, 52, 0.1);
  // Levi Black: the World Cup slalom slope's top section, from beside the course looking up to the start
  const wc = piste("piste1222956566");
  const wcMid = piste("piste1222956565");
  if (wc && wcMid) add("slopes", "worldcup", along(wc[0], wcMid[1], 95, 24), 14, wc[0], 2, 50, 0.08);
  // the fell restaurant on the shoulder north of the summit, from its door side, and its panorama hall
  const tuikku = venue(/^Tuikkuu$/);
  if (tuikku) {
    add("slopes", "tuikku", along([tuikku.x, tuikku.z], tuikku.door, 52, 16), 11, [tuikku.x, tuikku.z], 7, 54, 0.06);
    out.push(inside("slopes", "tuikkuIn", tuikku.id));
  }
  const summit = f.spawns.find((s) => s.id === "summit");
  const g2000 = lift("lift23480535");
  if (summit && g2000) add("slopes", "summit", along([summit.x, summit.z], g2000[1], -30, 12), 9, g2000[1], 2, 56, 0.14);
  if (g2000) add("slopes", "gondola", along(g2000[0], g2000[1], 70, 22), 12, g2000[0], 2, 54);
  const south = lift("lift23480533");
  if (south) add("slopes", "south", along(south[0], south[1], 80, 26), 12, south[0], 2, 56);
  return out;
}

/** where a sweeping camera looks `t` seconds in: a slow back-and-forth, so the picture never jumps */
export function panAngle(cam: Webcam, t: number): number {
  return cam.pan * Math.sin((t / 48) * Math.PI * 2);
}

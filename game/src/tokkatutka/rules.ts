import { dist2 } from "../sim/dist";
import type { RoadData } from "../types";
import { distToPolyline } from "../world/polyline";
import { type Board, SELF } from "./board";
import type { Told } from "./wire";

const VILLAGE_M = 600;
const ROADSIDE_M = 25;
const DRIVEN = new Set(["main", "street", "service", "track"]);

export const byRoad = (roads: readonly RoadData[], x: number, z: number): boolean =>
  roads.some((r) => DRIVEN.has(r.kind) && distToPolyline(r.points, x, z) < ROADSIDE_M);

/** What to tell the others about reindeer at `x`, `z`, or null when they know already. */
export function freshWarning(board: Board, x: number, z: number): Told | null {
  return board.known(x, z) ? null : { x, z, ageS: 0, real: true, doubted: false };
}

/** Both lists hold x, z pairs. */
export function tellVillage(board: Board, x: number, z: number, warned: number[], called: number[]): void {
  warned.length = 0;
  called.length = 0;
  for (const w of board.all) {
    if (dist2(w.x - x, w.z - z) >= VILLAGE_M) continue;
    if (!w.doubted) warned.push(w.x, w.z);
    // the driver who honked had reindeer there: a new herd would undo the honk that cleared the road
    if (w.real && w.from !== SELF) called.push(w.x, w.z);
  }
}

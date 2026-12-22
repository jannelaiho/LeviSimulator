import { dist2 } from "../sim/dist";
import type { RoadData } from "../types";
import { distToPolyline } from "../world/polyline";
import { type Board, SELF } from "./board";

const VILLAGE_M = 600;
const ROADSIDE_M = 25;
const DRIVEN = new Set(["main", "street", "service", "track"]);

export const byRoad = (roads: readonly RoadData[], x: number, z: number): boolean =>
  roads.some((r) => DRIVEN.has(r.kind) && distToPolyline(r.points, x, z) < ROADSIDE_M);

/** Both lists hold x, z pairs. */
export function tellVillage(board: Board, x: number, z: number, warned: number[], called: number[]): void {
  warned.length = 0;
  called.length = 0;
  for (const w of board.all) {
    if (dist2(w.x - x, w.z - z) >= VILLAGE_M) continue;
    if (!w.doubted) warned.push(w.x, w.z);
    // a driver's own honk must not bring reindeer in front of them
    if (w.real && w.from !== SELF) called.push(w.x, w.z);
  }
}

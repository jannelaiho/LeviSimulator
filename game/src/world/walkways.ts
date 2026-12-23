import { anchorFiles } from "../place/anchors";
import type { Pt, WorldFeatures } from "../types";
import { distToPolyline } from "./polyline";

export const WALKWAY_HALF_W = 1.7;
export const WALKWAY_SIGN = "Hissit · Lifts";

const { features = {}, lines = {} } = anchorFiles.walkways;
const roadIds = new Set(Object.values(features));

/** Walking routes drawn over open ground, where the map has no road or path. */
export const walkwayLines: readonly Pt[][] = Object.values(lines).map((l) => l.map(([x, z]): Pt => [x, z]));

/** A road of the map that only people use: it is drawn as a path. */
export const isWalkwayRoad = (id: string): boolean => roadIds.has(id);

export const walkways = (f: WorldFeatures): Pt[][] => [...f.roads.filter((r) => isWalkwayRoad(r.id)).map((r) => r.points), ...walkwayLines];

export const distToWalkway = (all: readonly Pt[][], x: number, z: number): number => all.reduce((d, line) => Math.min(d, distToPolyline(line, x, z)), Infinity);

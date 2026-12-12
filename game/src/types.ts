/**
 * Shared contract between modules. Change only with care: world/, player/, sim/, ui/ all depend on it.
 *
 * COORDINATES (game units = metres)
 *   x = east  (+x is east)
 *   y = up    (metres above sea level; the fell above 240 m is drawn steeper than surveyed, world/fell.ts)
 *   z = south (+z is south, so north is -z)
 *   Origin (0,0) is the centre of the play area (currently 5.4 x 5.4 km); x,z are in [-size/2, size/2].
 *   Real-world: x = E - 409000, z = 7521000 - N  (ETRS-TM35FIN / EPSG:3067)
 */
import type * as THREE from "three";

export interface WorldMeta {
  size: number; // metres, square (currently 5400)
  heightGrid: number;
  heightMin: number; // metres
  heightMax: number; // metres
  heightFile: string;
  terrainTexture: string;
  forestMask: string;
  attribution: string[];
}

export type Pt = [number, number];

export type LiftType = "gondola" | "chair_lift" | "t-bar" | "platter" | "magic_carpet" | "drag_lift" | "other";
export interface LiftData {
  id: string;
  name: string;
  type: LiftType;
  points: Pt[];
  ref?: string;
  label?: string;
}

export type Difficulty = "novice" | "easy" | "intermediate" | "advanced" | "expert" | "freeride" | "unknown";
export interface PisteData {
  id: string;
  name: string;
  type: "downhill" | "nordic" | "snow_park" | "sled" | "other";
  difficulty: Difficulty;
  area: boolean;
  points: Pt[];
  ref?: string;
  lit?: boolean;
}

export type BuildingKind = "house" | "cabin" | "apartments" | "hotel" | "commercial" | "industrial" | "other";
export interface BuildingData {
  id: string;
  kind: BuildingKind;
  height: number; // metres above ground (wall height, excluding roof)
  levels: number;
  points: Pt[];
  venueId?: string;
  roofLevels?: number;
  roof?: RoofShape;
  pitch?: number;
  roofColor?: string;
  wallColor?: string;
  logs?: boolean;
  terrace?: boolean;
  landmark?: "chapel" | "hotel" | "glass" | "station" | "hall" | "zeropoint" | "panorama" | "myllyn" | "hulluporo" | "oldpals" | "levintori" | "iihku";
  was?: Partial<Pick<BuildingData, "levels" | "roofLevels" | "height" | "roof" | "pitch" | "logs">> & { landmark?: BuildingData["landmark"] | null };
}
export type RoofShape = "gabled" | "hipped" | "flat" | "skillion" | "pyramidal";

export type RoadKind = "main" | "street" | "service" | "path" | "track";
export interface RoadData {
  id: string;
  kind: RoadKind;
  width: number; // metres
  points: Pt[];
  name?: string;
}

export type VenueKind = "bar" | "club" | "restaurant" | "cafe" | "hotel" | "shop" | "rental" | "sauna";
export interface VenueData {
  id: string;
  name: string;
  kind: VenueKind;
  x: number;
  z: number;
  door: Pt;
}

export interface WorldFeatures {
  lifts: LiftData[];
  pistes: PisteData[];
  buildings: BuildingData[];
  roads: RoadData[];
  venues: VenueData[];
  spawns: { id: string; name: string; x: number; z: number }[];
  lakes?: LakeData[];
  busStops?: { id: string; name: string; x: number; z: number; shelter: boolean }[];
  taxiStands?: { id: string; x: number; z: number }[];
}

export interface LakeData {
  id: string;
  name: string;
  kind: "lake" | "pond" | "river";
  level: number; // ice surface elevation, metres
  area: number;
  outline: Pt[];
  inlets: Pt[];
}

export interface World {
  meta: WorldMeta;
  features: WorldFeatures;
  /** Ground elevation (metres) at x,z: terrain, bilinear-interpolated, + slope kickers + the drawn road deck (roadfeet). Outside the area: clamps to edge. */
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  /** metres of drawn road / path / parking-pad deck above the bare terrain at x,z (already part of heightAt) */
  roadDeckAt?(x: number, z: number): number;
  pisteAt(x: number, z: number): PisteData | null;
  isOnRoad(x: number, z: number): boolean;
  /** on a footway / pedestrian path and on no car road (packed snow: good skiing). Optional: absent = never. */
  isOnPath?(x: number, z: number): boolean;
  // feetY (on foot): things whose top is below the feet don't block. minPost: event posts (banner, stall
  // poles) thinner than this radius (m) don't block either
  collide(pos: THREE.Vector3, radius: number, feetY?: number, minPost?: number): boolean;
  climbShapes?(x: number, z: number, r: number, out: import("./sim/climbShape").ClimbShape[]): number;
  /** forest density 0..1 at x,z (src/world/trees.ts). Optional: absent = no forest. */
  forestDensityAt?(x: number, z: number): number;
  /** metres of ploughed bank / wall drift snow above the bare terrain at x,z (0 = none). src/world/snowBanks.ts */
  snowBankAt?(x: number, z: number): number;
  snowBanks?: { depthAt(x: number, z: number): number; tileCount: number; tris: number; buildMs: number };
  shotBlocked?(x: number, z: number, h: number): boolean;
  /** Nearest venue whose door is within maxDist metres, else null. */
  venueNear(x: number, z: number, maxDist: number): VenueData | null;
  /** Nearest lift BOTTOM station within maxDist metres, else null. */
  liftNear(x: number, z: number, maxDist: number): LiftData | null;
  liftPath(lift: LiftData): THREE.Vector3[];
  /** server clock in seconds while online (chairs run on shared time), null offline */
  setLiftClock(sec: number | null): void;
  /** Set lighting/sky for local time of day in hours (0-24). December polar night: sun never rises. */
  setTimeOfDay(hours: number): void;
  update(dt: number, camera: THREE.Camera): void;
}

export const DIFFICULTY_COLOR: Record<Difficulty, string> = {
  novice: "#2e9e44",
  easy: "#1f5fd1",
  intermediate: "#d12a2a",
  advanced: "#111111",
  expert: "#111111",
  freeride: "#e08a00",
  unknown: "#888888",
};

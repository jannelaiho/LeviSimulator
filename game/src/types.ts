import type * as THREE from "three";

export interface WorldMeta {
  size: number; // metres, square (currently 5400)
  heightGrid: number;
  heightMin: number; // metres
  heightMax: number; // metres
  heightFile: string;
  terrainTexture: string;
  /** 2048 pixels a side, the size touch devices draw. */
  terrainTextureSmall?: string;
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

export interface RunData {
  id: string;
  ref: string;
  name: string;
  difficulty: Difficulty;
  color: "green" | "blue" | "red" | "black" | "orange" | "grey";
  segments: string[];
  length: number;
}

export interface WorldFeatures {
  lifts: LiftData[];
  pistes: PisteData[];
  buildings: BuildingData[];
  roads: RoadData[];
  venues: VenueData[];
  spawns: { id: string; name: string; x: number; z: number }[];
  lakes?: LakeData[];
  runs?: RunData[];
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

/** A chair, cabin or tow a player rides in, where it was last drawn. */
export interface RiddenChair {
  chairX: number;
  chairZ: number;
  y: number;
  /** goes at another pace than the lift, or beside its rope: the lift's own are not left out for it */
  aside: boolean;
}

export interface World {
  meta: WorldMeta;
  features: WorldFeatures;
  heightAt(x: number, z: number): number;
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  roadDeckAt?(x: number, z: number): number;
  liftDeckAt?(x: number, z: number): number;
  pisteAt(x: number, z: number): PisteData | null;
  isOnRoad(x: number, z: number): boolean;
  collideBuildings(pos: THREE.Vector3, radius: number, feetY?: number): boolean;
  isOnPath?(x: number, z: number): boolean;
  keepClear?: { hit(x: number, z: number, r: number): boolean };
  /** `thrown`: `feetY` is the height of a flying thing, which has no step to climb. */
  collide(pos: THREE.Vector3, radius: number, feetY?: number, minPost?: number, thrown?: boolean): boolean;
  climbShapes?(x: number, z: number, r: number, out: import("./sim/climbShape").ClimbShape[]): number;
  forestDensityAt?(x: number, z: number): number;
  snowBankAt?(x: number, z: number): number;
  snowBanks?: { depthAt(x: number, z: number): number; tileCount: number; tris: number; buildMs: number };
  clearLogEnds(pos: THREE.Vector3): void;
  clearEaves(pos: THREE.Vector3): void;
  inEave(x: number, y: number, z: number): boolean;
  slopeUnderCover?(x: number, y: number, z: number, ux: number, uz: number, reach: number, slope: number): number;
  shotBlocked?(x: number, z: number, h: number): boolean;
  venueNear(x: number, z: number, maxDist: number): VenueData | null;
  liftNear(x: number, z: number, maxDist: number): LiftData | null;
  liftPath(lift: LiftData): THREE.Vector3[];
  setLiftClock(sec: number | null): void;
  stallLift(id: string, stopped: boolean): void;
  liftStands(id: string): boolean;
  /** Moves a lift's carriers on by so many seconds of its own pace, ahead of the room's clock. */
  hurryLift(id: string, sec: number): void;
  /** the chairs players ride in: the lifts draw none of their own there */
  setRiddenChairs(chairs: readonly RiddenChair[]): void;
  /** Whether a chair can hang beside the rope here, clear of the stations. */
  roomBesideLift?(x: number, z: number): boolean;
  /** How far to move a chair along the line (fx, fz is the way up), or back, to get clear of the lift's own. */
  clearOfCarriers?(x: number, y: number, z: number, fx: number, fz: number): number;
  /** A lamp that shines while it is one of the nearest. Never add a light to the scene itself: a new number of lights rebuilds every shader. */
  addLight?(light: { x: number; y: number; z: number; color: THREE.Color; intensity: number; distance: number; flicker?: boolean }): void;
  pinLight?(light: { x: number; y: number; z: number; color: THREE.Color; intensity: number; distance: number } | null, behind?: boolean): void;
  setTimeOfDay(hours: number): void;
  update(dt: number, camera: THREE.Camera): void;
  updateIndoors(dt: number): void;
  cullTerrain(camera: THREE.Camera): void;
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

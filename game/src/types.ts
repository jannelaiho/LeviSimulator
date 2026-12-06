/**
 * Shared contract between modules. Change only with care: world/, player/, sim/, ui/ all depend on it.
 *
 * COORDINATES (game units = metres)
 *   x = east  (+x is east)
 *   y = up    (real elevation above sea level, metres, e.g. Levi summit ~531)
 *   z = south (+z is south, so north is -z)
 *   Origin (0,0) is the centre of the play area (currently 5.4 x 5.4 km); x,z are in [-size/2, size/2].
 *   Real-world: x = E - 409000, z = 7521000 - N  (ETRS-TM35FIN / EPSG:3067)
 */
import type * as THREE from "three";

// ---------- Static data files in /public/world (produced by tools/build_world.py) ----------

/** /world/meta.json */
export interface WorldMeta {
  size: number;            // metres, square (currently 5400)
  heightGrid: number;      // N, e.g. 1025: height.bin holds N*N samples
  heightMin: number;       // metres
  heightMax: number;       // metres
  /** height.bin: Uint16 little-endian, row-major, row 0 = north edge (z=-size/2), col 0 = west edge (x=-size/2).
   *  elevation = heightMin + v / 65535 * (heightMax - heightMin) */
  heightFile: string;
  /** terrain.jpg: winterised aerial photo, same orientation (top = north). Covers whole area. */
  terrainTexture: string;
  /** forest.png: grayscale, 255 = dense forest, 0 = open. Top = north. Use for tree scattering. */
  forestMask: string;
  attribution: string[];
}

export type Pt = [number, number]; // [x, z]

export type LiftType = "gondola" | "chair_lift" | "t-bar" | "platter" | "magic_carpet" | "drag_lift" | "other";
export interface LiftData {
  id: string;
  name: string;
  type: LiftType;
  /** Polyline from BOTTOM station to TOP station (already ordered by elevation). */
  points: Pt[];
  /** (audit) official lift ref ("N", "GE", "7B") and short map name, from OSM / the resort's piste map */
  ref?: string;
  label?: string;
}

/** OSM piste:difficulty. Finnish colours: novice=green, easy=blue, intermediate=red, advanced/expert=black. */
export type Difficulty = "novice" | "easy" | "intermediate" | "advanced" | "expert" | "freeride" | "unknown";
export interface PisteData {
  id: string;
  name: string;            // may be "" when OSM has no name
  type: "downhill" | "nordic" | "snow_park" | "sled" | "other";
  difficulty: Difficulty;
  area: boolean;           // true = closed polygon area, false = centreline polyline
  points: Pt[];
  /** (audit) OSM piste number ("ICE.1", "G.2") and floodlighting (lit=yes/no; absent = unknown) */
  ref?: string;
  lit?: boolean;
}

export type BuildingKind = "house" | "cabin" | "apartments" | "hotel" | "commercial" | "industrial" | "other";
export interface BuildingData {
  id: string;
  kind: BuildingKind;
  height: number;          // metres above ground (wall height, excluding roof)
  levels: number;
  points: Pt[];            // footprint polygon, closed implicitly (first point not repeated)
  venueId?: string;        // set if this building hosts a venue
  // ---- appearance (tools/build_buildings.py; all optional so older data still loads)
  roofLevels?: number;     // loft storeys inside the roof
  roof?: RoofShape;
  pitch?: number;          // roof pitch, degrees
  roofColor?: string;      // hex, sampled from the orthophoto (shows at eaves, verges and bare strips)
  wallColor?: string;      // hex
  logs?: boolean;          // log-cabin walls
  terrace?: boolean;       // terraced holiday block: one small gable per unit
  landmark?: "chapel" | "hotel" | "glass" | "station" | "hall" | "zeropoint" | "panorama" | "myllyn" | "hulluporo" | "oldpals" | "levintori" | "iihku"; // (looks) last seven
  /** (looks) appearance fields before a landmark rebuild: drawn into a throwaway sink so the shared random sequence stays */
  was?: Partial<Pick<BuildingData, "levels" | "roofLevels" | "height" | "roof" | "pitch" | "logs">> & { landmark?: BuildingData["landmark"] | null };
}
export type RoofShape = "gabled" | "hipped" | "flat" | "skillion" | "pyramidal";

export type RoadKind = "main" | "street" | "service" | "path" | "track";
export interface RoadData {
  id: string;
  kind: RoadKind;
  width: number;           // metres
  points: Pt[];
  /** (audit) OSM street name (absent when unnamed) */
  name?: string;
}

export type VenueKind = "bar" | "club" | "restaurant" | "cafe" | "hotel" | "shop" | "rental" | "sauna";
export interface VenueData {
  id: string;
  /** Real name from OpenStreetMap (generic label such as "Bar" when OSM has none). */
  name: string;
  kind: VenueKind;
  x: number;
  z: number;
  /** Door position on the street side (player interacts within ~4 m). */
  door: Pt;
}

/** /world/features.json */
export interface WorldFeatures {
  lifts: LiftData[];
  pistes: PisteData[];
  buildings: BuildingData[];
  roads: RoadData[];
  venues: VenueData[];
  /** Named points of interest for spawning / teleport menu. */
  spawns: { id: string; name: string; x: number; z: number }[];
  /** Frozen lakes / ponds / river stretches (tools/build_lakes.py; absent in old data). */
  lakes?: LakeData[];
  /** (audit) real ski-bus / bus stops and taxi stands from OSM (tools/augment_features.py; absent in old data) */
  busStops?: { id: string; name: string; x: number; z: number; shelter: boolean }[];
  taxiStands?: { id: string; x: number; z: number }[];
}

/** natural=water from OSM. The height model is flat at `level` over the water (winter ice surface). */
export interface LakeData {
  id: string;
  name: string;            // OSM name, or "Lake" / "Pond" / "River"
  kind: "lake" | "pond" | "river";
  level: number;           // ice surface elevation, metres
  area: number;            // m^2
  outline: Pt[];           // shoreline polygon (simplified ~5 m), closed implicitly
  /** Shore points where another water body joins (currents: thin ice). */
  inlets: Pt[];
}

// ---------- Runtime interfaces ----------

/** Implemented in src/world/. Created by `loadWorld(scene, renderer)` from src/world/index.ts */
export interface World {
  meta: WorldMeta;
  features: WorldFeatures;
  /** Ground elevation (metres) at x,z: terrain, bilinear-interpolated, + slope kickers + the drawn road deck (roadfeet). Outside the area: clamps to edge. */
  heightAt(x: number, z: number): number;
  /** Unit surface normal at x,z (writes into `out` and returns it). */
  normalAt(x: number, z: number, out: THREE.Vector3): THREE.Vector3;
  /** (roadfeet) metres of drawn road / path / parking-pad deck above the bare terrain at x,z (already part of heightAt) */
  roadDeckAt?(x: number, z: number): number;
  /** Downhill piste the point is on (nearest within ~25 m of a centreline, or inside an area), else null. */
  pisteAt(x: number, z: number): PisteData | null;
  /** Is this point on a road/street/path (packed snow, walkable)? */
  isOnRoad(x: number, z: number): boolean;
  /** (pathski) on a footway / pedestrian path and on no car road (packed snow: good skiing). Optional: absent = never. */
  isOnPath?(x: number, z: number): boolean;
  /** Push a circle (player) out of building footprints. Mutates pos.x / pos.z. Returns true if a collision happened. */
  collide(pos: THREE.Vector3, radius: number, feetY?: number): boolean; // (climb) feetY (on foot): things whose top is below the feet don't block
  /** (climb) climbable things (obstacles with a height, buildings) near x,z: src/world/queries.ts climbShapes */
  climbShapes?(x: number, z: number, r: number, out: import("./sim/climbShape").ClimbShape[]): number;
  /** (banks) metres of ploughed bank / wall drift snow above the bare terrain at x,z (0 = none). src/world/snowBanks.ts */
  snowBankAt?(x: number, z: number): number;
  /** (banks) the bank height field itself (debug) */
  snowBanks?: { depthAt(x: number, z: number): number; tileCount: number; tris: number; buildMs: number };
  /** a bullet at (x, z), h m above the ground hits something solid (src/world/queries.ts) */
  shotBlocked?(x: number, z: number, h: number): boolean;
  /** Nearest venue whose door is within maxDist metres, else null. */
  venueNear(x: number, z: number, maxDist: number): VenueData | null;
  /** Nearest lift BOTTOM station within maxDist metres, else null. */
  liftNear(x: number, z: number, maxDist: number): LiftData | null;
  /** 3D path of a lift from bottom to top following the cable (y includes cable height above ground). */
  liftPath(lift: LiftData): THREE.Vector3[];
  /** Set lighting/sky for local time of day in hours (0-24). December polar night: sun never rises. */
  setTimeOfDay(hours: number): void;
  /** Per-frame update (e.g. aurora animation, tree LOD). */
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

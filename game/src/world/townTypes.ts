import type { VenueData } from "../types";
import type { BuildingKind } from "../types";

export interface DoorInfo {
  x: number;
  z: number;
  y: number;
  nx: number;
  nz: number;
  kind: BuildingKind;
  venue?: VenueData;
  porch?: { half: number; out: number };
}

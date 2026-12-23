/** Big things worth walking to. They may stand in the open, but only one in sight of another. */
const LANDMARKS: ReadonlySet<string> = new Set(["fire", "barFire", "playground", "hill", "kiosk"]);
/** Things with a use of their own, or that already belong to a door. */
const ALWAYS: ReadonlySet<string> = new Set(["rink", "tub", "gateLantern"]);

const LANDMARK_GAP_M = 45;
const GAP_M = 14;
const WALL_GAP_M = 10;
const LANTERN_GAP_M = 12;
const TO_WALL_M = 3.2;
const TO_ROAD_M = 3;

export interface CalmGround {
  nearBuilding(x: number, z: number, m: number): boolean;
  nearestRoad(x: number, z: number): { edge: number } | null;
}

/** Open snow stays mostly empty: a thing stands by a wall, a road or a path, and leaves room before the next one. */
export class Calm {
  private landmarks: number[] = [];
  private stood: number[] = [];
  private byWall: number[] = [];
  private lanterns: number[] = [];

  constructor(private ground: CalmGround) {}

  allows(kind: string, x: number, z: number, r: number): boolean {
    if (ALWAYS.has(kind)) return true;
    if (LANDMARKS.has(kind)) return clear(this.landmarks, x, z, LANDMARK_GAP_M);
    return this.beside(x, z, r) && clear(this.stood, x, z, GAP_M);
  }

  stands(kind: string, x: number, z: number): void {
    (LANDMARKS.has(kind) ? this.landmarks : this.stood).push(x, z);
  }

  /** Racks, sleds and benches along a wall come in one group at a time. */
  wallClear(x: number, z: number): boolean {
    return clear(this.byWall, x, z, WALL_GAP_M);
  }

  standsAtWall(x: number, z: number): void {
    this.byWall.push(x, z);
  }

  lanternClear(x: number, z: number): boolean {
    return clear(this.lanterns, x, z, LANTERN_GAP_M);
  }

  lanternStands(x: number, z: number): void {
    this.lanterns.push(x, z);
  }

  private beside(x: number, z: number, r: number): boolean {
    return this.ground.nearBuilding(x, z, r + TO_WALL_M) || (this.ground.nearestRoad(x, z)?.edge ?? Number.POSITIVE_INFINITY) < r + TO_ROAD_M;
  }
}

function clear(list: number[], x: number, z: number, gap: number): boolean {
  for (let i = 0; i < list.length; i += 2) if (Math.hypot(list[i] - x, list[i + 1] - z) < gap) return false;
  return true;
}

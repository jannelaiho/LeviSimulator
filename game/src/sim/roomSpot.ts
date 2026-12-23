import type { InteriorWorld, SimState, Vec3 } from "./types";

const BODY_R = 0.3;
const SETTLE_TRIES = 40;
const STEP_M = 0.1;
/** steps the player must be able to spread over: 1.5 m², more than any gap left between two pieces of furniture */
const ROOM_TO_WALK = 150;
const MOVED_M = 0.02;
const SAME_SEAT_M = 0.5;

function shutIn(iw: InteriorWorld, x: number, z: number): boolean {
  const at: Vec3 = { x: 0, y: 0, z: 0 };
  const free = (i: number, j: number): boolean => {
    const px = x + i * STEP_M;
    const pz = z + j * STEP_M;
    at.x = px;
    at.z = pz;
    iw.collide(at, BODY_R);
    return Math.hypot(at.x - px, at.z - pz) < MOVED_M;
  };
  if (!free(0, 0)) return true;
  const seen = new Set(["0,0"]);
  const next: [number, number][] = [[0, 0]];
  for (let c = next.pop(); c; c = next.pop()) {
    for (const [i, j] of [
      [c[0] + 1, c[1]],
      [c[0] - 1, c[1]],
      [c[0], c[1] + 1],
      [c[0], c[1] - 1],
    ]) {
      const key = `${i},${j}`;
      if (seen.has(key) || !free(i, j)) continue;
      seen.add(key);
      if (seen.size >= ROOM_TO_WALK) return false;
      next.push([i, j]);
    }
  }
  return true;
}

/** Seats are numbered in the order a room lists them, so a new bench shifts the numbers: the saved place says which seat it was. */
function seatAt(iw: InteriorWorld, x: number, z: number, saved: number): number {
  const off = (i: number): number => Math.hypot(iw.seats[i].x - x, iw.seats[i].z - z);
  if (iw.seats[saved] && off(saved) <= SAME_SEAT_M) return saved;
  let best = -1;
  for (let i = 0; i < iw.seats.length; i++) if (off(i) <= SAME_SEAT_M && (best < 0 || off(i) < off(best))) best = i;
  return best;
}

/** A room can be furnished anew between two versions: whoever was saved where a shelf now stands starts at the door instead. */
export function leaveNewFurniture(s: SimState, iw: InteriorWorld | null): void {
  const it = s.interior;
  if (!it || !iw) return;
  if (it.seat >= 0) it.seat = seatAt(iw, it.x, it.z, it.seat);
  if (it.seat >= 0) return;
  const pos: Vec3 = { x: it.x, y: it.y, z: it.z };
  for (let i = 0; i < SETTLE_TRIES; i++) if (!iw.collide(pos, BODY_R)) break;
  if (!shutIn(iw, pos.x, pos.z)) return;
  it.x = iw.spawn.x;
  it.z = iw.spawn.z;
  it.y = iw.floorAt(it.x, it.z);
  it.yaw = iw.spawn.yaw;
}

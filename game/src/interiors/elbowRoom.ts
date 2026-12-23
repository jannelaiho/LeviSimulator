import type { InteriorLayout, Rect, Spot, SpotAct } from "./layoutTypes";

/** Metres between two standing people, and between somebody standing and a chair. */
export const ELBOW_ROOM = 0.55;
const CHAIR_ROOM = 0.5;
const BODY = 0.25;
const ROUNDS = 40;

const FREE_TO_MOVE = new Set<SpotAct>(["dance", "drink", "talk", "phone"]);
const onFloor = (s: Spot): boolean => s.seat === undefined && !s.y;

function pushFrom(s: Spot, x: number, z: number, room: number, share: number): void {
  const dx = s.x - x,
    dz = s.z - z;
  const d = Math.hypot(dx, dz);
  if (d >= room) return;
  const by = (room - d) * share;
  if (d > 0.001) {
    s.x += (dx / d) * by;
    s.z += (dz / d) * by;
  } else s.x += by;
}

function pushOut(s: Spot, q: Rect): void {
  const left = s.x - (q.x0 - BODY),
    right = q.x1 + BODY - s.x,
    back = s.z - (q.z0 - BODY),
    front = q.z1 + BODY - s.z;
  const least = Math.min(left, right, back, front);
  if (least <= 0) return;
  if (least === left) s.x -= left;
  else if (least === right) s.x += right;
  else if (least === back) s.z -= back;
  else s.z += front;
}

/** Guests are placed by chance: moves those apart who would stand inside each other, a chair or a stage. */
export function giveElbowRoom(lay: InteriorLayout): void {
  const standing = lay.spots.filter(onFloor);
  const movers = standing.filter((s) => FREE_TO_MOVE.has(s.act));
  const walls = [...lay.solids, ...lay.platforms.filter((p) => p.h > 0.05)];
  const roomOf = new Map(movers.map((s) => [s, lay.rooms.find((r) => s.x > r.x0 && s.x < r.x1 && s.z > r.z0 && s.z < r.z1)]));
  for (let i = 0; i < ROUNDS; i++)
    for (const s of movers) {
      for (const o of standing) if (o !== s) pushFrom(s, o.x, o.z, ELBOW_ROOM, FREE_TO_MOVE.has(o.act) ? 0.5 : 1);
      for (const c of lay.seats) pushFrom(s, c.x, c.z, CHAIR_ROOM, 1);
      for (const q of walls) pushOut(s, q);
      const r = roomOf.get(s);
      if (!r) continue;
      s.x = Math.max(r.x0 + BODY, Math.min(r.x1 - BODY, s.x));
      s.z = Math.max(r.z0 + BODY, Math.min(r.z1 - BODY, s.z));
    }
}

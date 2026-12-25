import type { SimState, SimWorld } from "./types";

type Step = readonly [ahead: number, aside: number];
const BESIDE: readonly Step[] = [
  [0.55, 0],
  [0.3, 0.5],
  [0.3, -0.5],
  [0, 0.6],
  [0, -0.6],
  [-0.2, 0.7],
  [-0.2, -0.7],
  [0.2, 0.8],
  [0.2, -0.8],
  [0.2, 1.1],
  [0.2, -1.1],
  [0.2, 1.4],
  [0.2, -1.4],
  [0.2, 1.7],
  [0.2, -1.7],
];
const BEHIND: Step = [-0.75, 0];
const FROM_STOOL = [BEHIND, ...BESIDE];
const FROM_CHAIR = [...BESIDE, BEHIND];
const BODY_R = 0.3;
const SEAT_APART = 0.45;
const OWN_APART = 0.4;
const OWN_BENCH_APART = 0.7;
const _spot = { x: 0, y: 0, z: 0 };

/** Up from a chair there is a place to stand next to it: on the seat itself you would stand in the chair. */
export function standBeside(it: NonNullable<SimState["interior"]>, w: SimWorld): void {
  const room = w.interior?.(it.id);
  const seat = room?.seats[it.seat];
  if (!room || !seat || seat.type === "bed") return;
  const single = seat.type === "chair" || seat.type === "stool";
  const fx = -Math.sin(seat.yaw),
    fz = -Math.cos(seat.yaw);
  const level = room.floorAt(seat.x, seat.z);
  const put = (ahead: number, aside: number): typeof _spot => {
    _spot.x = seat.x + fx * ahead - fz * aside;
    _spot.z = seat.z + fz * ahead + fx * aside;
    return _spot;
  };
  const apart = single ? OWN_APART : OWN_BENCH_APART;
  const inFront = single ? 0.3 : 0.2;
  const clearWay = (ahead: number, aside: number): boolean =>
    [0.25, 0.5, 0.75].every((k) => !room.collide(put(inFront + (ahead - inFront) * k, aside * k), 0.02));
  for (const step of seat.type === "stool" ? FROM_STOOL : single ? FROM_CHAIR : BESIDE) {
    const [ahead, aside] = step;
    if (step !== BEHIND && !clearWay(ahead, aside)) continue;
    const at = put(ahead, aside);
    for (let i = 0; i < 3 && room.collide(at, BODY_R); i++);
    const front = (at.x - seat.x) * fx + (at.z - seat.z) * fz;
    if (room.collide(at, BODY_R - 0.001) || (!single && front < -0.3)) continue;
    if ((front < OWN_APART && Math.hypot(at.x - seat.x, at.z - seat.z) < apart) || Math.abs(room.floorAt(at.x, at.z) - level) > 0.3) continue;
    if (room.seats.some((q) => q !== seat && Math.hypot(q.x - at.x, q.z - at.z) < SEAT_APART)) continue;
    it.x = at.x;
    it.z = at.z;
    return;
  }
}

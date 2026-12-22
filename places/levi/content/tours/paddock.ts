export const PADDOCK_R = 12.5;

/** The way in is the open section of the fence just north of due east. */
const GATE = -Math.PI / 22;
const ROUND_R = PADDOCK_R + 2.5;
const BY_FENCE_R = PADDOCK_R + 7;
const ROUND_STEP = 0.4;
const LINED_UP = 0.07;

interface Point {
  x: number;
  z: number;
}

interface Walker extends Point {
  yaw: number;
  v: number;
}

const HOMEWARD: Point = { x: 0, z: 0 };

/** Where a reindeer on its way home walks next: to the middle, or round the fence to the gate. All from the middle of the paddock. */
function wayHome(x: number, z: number, out: Point): void {
  const r = Math.hypot(x, z);
  if (r < PADDOCK_R) {
    out.x = out.z = 0;
    return;
  }
  const off = Math.atan2(z, x) - GATE;
  let to = GATE;
  let at = ROUND_R;
  if (r < BY_FENCE_R) {
    const round = Math.atan2(Math.sin(off), Math.cos(off));
    if (Math.abs(round) < LINED_UP) at = PADDOCK_R - 8;
    else to = GATE + Math.sign(round) * Math.max(0, Math.abs(round) - (r < ROUND_R - 1 ? 0 : ROUND_STEP));
  }
  out.x = Math.cos(to) * at;
  out.z = Math.sin(to) * at;
}

/** One step of the walk home. `at` is a scratch point the world may push out of a fence. Returns false once inside. */
export function stepHome<P extends Point>(d: Walker, middle: Point, at: P, world: { collide(at: P, radius: number): boolean }, dt: number): boolean {
  const r = Math.hypot(d.x - middle.x, d.z - middle.z);
  if (r < PADDOCK_R - 2.5) return false;
  wayHome(d.x - middle.x, d.z - middle.z, HOMEWARD);
  const turn = Math.atan2(-(middle.x + HOMEWARD.x - d.x), -(middle.z + HOMEWARD.z - d.z)) - d.yaw;
  d.yaw += Math.atan2(Math.sin(turn), Math.cos(turn)) * Math.min(1, dt * 2.5);
  d.v += ((r > 40 ? 2.6 : 1.2) - d.v) * Math.min(1, dt * 2);
  at.x = d.x - Math.sin(d.yaw) * d.v * dt;
  at.z = d.z - Math.cos(d.yaw) * d.v * dt;
  if (world.collide(at, 0.45)) d.yaw += dt * 1.2;
  if (Number.isFinite(at.x + at.z)) {
    d.x = at.x;
    d.z = at.z;
  }
  return true;
}

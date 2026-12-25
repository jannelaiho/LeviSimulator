import { walkPose } from "../npc/anim";
import { newPose, type Pose } from "../npc/rig";

/** Metres between the middles of somebody walking by and the guest who lets them past. */
export const PASS_M = 0.5;
const GIVE_WAY_MPS = 4;
const RETURN_MPS = 0.7;
/** Metres between two guests when one of them makes way. */
export const GUEST_M = 0.4;
const ASIDE_MOST = 0.9;
/** How long before they meet somebody a walking guest starts to go round them, in metres. */
const MEET_M = 0.9;
const ROUND_MPS = 1.6;
const STEP_FROM_MPS = 0.15;
const STEP_MPS = 1.2;
const MOST = 32;

/** Where people on their feet are in this frame. */
export class Passers {
  n = 0;
  readonly at = new Float32Array(MOST * 2);
  readonly room = new Float32Array(MOST);
  readonly who: unknown[] = new Array(MOST).fill(null);
  add(x: number, z: number, room: number, who: unknown = null): void {
    if (this.n >= MOST) return;
    this.at[this.n * 2] = x;
    this.at[this.n * 2 + 1] = z;
    this.room[this.n] = room;
    this.who[this.n] = who;
    this.n++;
  }
}

interface Aside {
  asideX: number;
  asideZ: number;
  asideStep: number;
}
interface Walls {
  collide(pos: { x: number; z: number }, r: number): boolean;
}
const pos = { x: 0, z: 0 };
const BODY_R = 0.2;

function settleAt(n: Aside, x: number, z: number, wantX: number, wantZ: number, most: number, walls: Walls | null): number {
  let dx = wantX - n.asideX,
    dz = wantZ - n.asideZ;
  const d = Math.hypot(dx, dz);
  if (d > most) (dx *= most / d), (dz *= most / d);
  pos.x = x + n.asideX + dx;
  pos.z = z + n.asideZ + dz;
  walls?.collide(pos, BODY_R);
  dx = pos.x - x;
  dz = pos.z - z;
  const far = Math.hypot(dx, dz);
  if (far > ASIDE_MOST) return 0;
  const moved = Math.hypot(dx - n.asideX, dz - n.asideZ);
  if (moved > most * 1.5) return 0;
  n.asideX = dx;
  n.asideZ = dz;
  return moved;
}

/** A guest who stands at `x`, `z` lets the passers by and comes back afterwards. */
export function stepAside(n: Aside, x: number, z: number, by: Passers, walls: Walls | null, dt: number): void {
  if (dt <= 0) return;
  const off = Math.hypot(n.asideX, n.asideZ);
  const back = off > 0 ? Math.max(0, 1 - (RETURN_MPS * dt) / off) : 0;
  let wantX = n.asideX * back,
    wantZ = n.asideZ * back;
  let pushed = false;
  for (let i = 0; i < by.n; i++) {
    if (by.who[i] === n) continue;
    const room = by.room[i];
    const dx = x + wantX - by.at[i * 2],
      dz = z + wantZ - by.at[i * 2 + 1];
    const d = Math.hypot(dx, dz);
    if (d >= room) continue;
    pushed = true;
    if (d < 0.01) wantX += room;
    else {
      wantX += (dx / d) * (room - d);
      wantZ += (dz / d) * (room - d);
    }
  }
  if (!off && !pushed) return;
  const moved = settleAt(n, x, z, wantX, wantZ, (pushed ? GIVE_WAY_MPS : RETURN_MPS) * dt, walls);
  n.asideStep += (moved / dt - n.asideStep) * Math.min(1, dt * 10);
}

/** A guest on their way through the room goes round whoever is ahead. */
export function walkRound(n: Aside, x: number, z: number, yaw: number, by: Passers, walls: Walls | null, dt: number): void {
  if (dt <= 0) return;
  const fx = -Math.sin(yaw),
    fz = -Math.cos(yaw);
  let want = 0;
  for (let i = 0; i < by.n; i++) {
    const dx = by.at[i * 2] - x,
      dz = by.at[i * 2 + 1] - z;
    const ahead = Math.abs(dx * fx + dz * fz);
    if (ahead >= MEET_M) continue;
    const side = -dx * fz + dz * fx;
    const near = Math.min(1, (MEET_M - ahead) / (MEET_M - PASS_M));
    const room = PASS_M * near - Math.abs(side);
    if (room > 0 && room > Math.abs(want)) want = side > 0 ? -room : room;
  }
  if (!want) return comeBack(n, dt);
  settleAt(n, x, z, -fz * want, fx * want, ROUND_MPS * dt, walls);
  n.asideStep = 0;
}

/** Back to their own way or seat, also through the chair they are about to sit on. */
export function comeBack(n: Aside, dt: number): void {
  const off = Math.hypot(n.asideX, n.asideZ),
    left = off > 0 ? Math.max(0, 1 - (ROUND_MPS * dt) / off) : 0;
  n.asideX *= left;
  n.asideZ *= left;
  n.asideStep = 0;
}

const legs = newPose();
/** Small steps under somebody who is moving aside. */
export function sidewaysSteps(p: Pose, n: Aside, t: number, seed: number): void {
  const k = Math.min(1, (n.asideStep - STEP_FROM_MPS) / (STEP_MPS - STEP_FROM_MPS));
  if (k <= 0) return;
  walkPose(legs, t * 11 + seed, 1);
  p.hipL += (legs.hipL - p.hipL) * k * 0.7;
  p.hipR += (legs.hipR - p.hipR) * k * 0.7;
  p.kneeL += (legs.kneeL - p.kneeL) * k * 0.7;
  p.kneeR += (legs.kneeR - p.kneeR) * k * 0.7;
}

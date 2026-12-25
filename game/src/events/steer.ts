import type { Ctx } from "../npc/common";
import { OUT as WALL, wallsOf } from "../npc/walls";
import { touchesSolid } from "../world/standingRoom";
import { APART_M } from "./watchers";

/** Somebody who walks round whatever is in the way. */
export interface Mover {
  x: number;
  z: number;
  yaw: number;
  /** how wide they are, in metres from the middle */
  r: number;
  speed: number;
  /** seconds until they look again where to go */
  looks?: number;
  /** the way they turn to */
  goes?: number;
  wants?: number;
  /** seconds until they turn back to it after going round something */
  round?: number;
  /** how many times they have had to go round something */
  detours?: number;
}

const ROOM_M = 0.35;
const LOOKS_M = [0.45, 0.9];
const FAR_LOOKS_M = [0.45, 0.9, 1.6, 2.4, 3.2, 4];
const LOOK_S = 0.15;
const ROUND_S = 1.5;
const GIVES_IN = 0.1;
const PATIENCE = 5;
const GIVES_UP = 0.6;
const TURN = 7;
const TURNS = [0, 0.4, -0.4, 0.8, -0.8, 1.2, -1.2, 1.7, -1.7, 2.3, -2.3, Math.PI];

/** Everybody of a happening or a snowball fight who was drawn in this frame and in the last one. */
let present: Mover[] = [];
let presentBefore: Mover[] = [];
let presentAt = Number.NaN;

export function isPresent(c: Ctx, a: Mover): void {
  if (c.dt === 0) return;
  if (presentAt !== c.time) {
    [present, presentBefore] = [presentBefore, present];
    present.length = 0;
    presentAt = c.time;
  }
  present.push(a);
}

const TOUCHING_M = 0.6;

function leaveOther(a: Mover, others: readonly { x: number; z: number }[]): boolean {
  for (const b of others) {
    if (b === a || (b.x - a.x) ** 2 + (b.z - a.z) ** 2 > TOUCHING_M ** 2) continue;
    a.goes = Math.atan2(b.x - a.x, b.z - a.z);
    return true;
  }
  return false;
}

const nears = (bx: number, bz: number, room: number, a: Mover, x: number, z: number): boolean => {
  const d2 = (bx - x) ** 2 + (bz - z) ** 2;
  return d2 < room * room && d2 < (bx - a.x) ** 2 + (bz - a.z) ** 2;
};

const meets = (a: Mover, others: readonly { x: number; z: number; r: number }[], x: number, z: number): boolean => {
  for (const b of others) if (b !== a && nears(b.x, b.z, b.r + ROOM_M, a, x, z)) return true;
  return false;
};

function wayIsFree(c: Ctx, a: Mover, yaw: number, looks = LOOKS_M): boolean {
  for (const far of looks) {
    const x = a.x - Math.sin(yaw) * far,
      z = a.z - Math.cos(yaw) * far;
    if (touchesSolid(c.world, x, z, ROOM_M) || nears(c.px, c.pz, APART_M, a, x, z)) return false;
    if (meets(a, c.bodies, x, z) || meets(a, presentBefore, x, z)) return false;
  }
  return true;
}

export function setOff(a: Mover, yaw: number): void {
  a.goes = a.wants = yaw;
  a.looks = a.round = a.detours = 0;
}

/** One step the way `a` wants to go, round solid things, the player and other people. */
export function stepClear(c: Ctx, a: Mover, mps: number, wallTurn: number): void {
  a.looks! -= c.dt;
  if (a.looks! <= 0) {
    a.looks = LOOK_S;
    a.round! -= LOOK_S;
    if (a.round! <= 0 && wayIsFree(c, a, a.wants!, FAR_LOOKS_M)) a.goes = a.wants;
    if (!leaveOther(a, presentBefore)) leaveOther(a, c.bodies);
    for (const turn of TURNS)
      if (wayIsFree(c, a, a.goes! + turn)) {
        a.goes! += turn;
        if (turn) {
          a.round = ROUND_S;
          a.detours!++;
          a.wants! += Math.atan2(Math.sin(a.goes! - a.wants!), Math.cos(a.goes! - a.wants!)) * (a.detours! > PATIENCE ? GIVES_UP : GIVES_IN);
        }
        break;
      }
  }
  const off = Math.atan2(Math.sin(a.goes! - a.yaw), Math.cos(a.goes! - a.yaw));
  const most = TURN * c.dt;
  a.yaw += Math.max(-most, Math.min(most, off));
  a.speed = mps * Math.max(0, Math.cos(off));
  a.x -= Math.sin(a.yaw) * a.speed * c.dt;
  a.z -= Math.cos(a.yaw) * a.speed * c.dt;
  if (wallsOf(c.world).pushOut(a.x, a.z, 0.35)) {
    a.x = WALL.x;
    a.z = WALL.z;
    a.goes = a.wants = Math.atan2(-WALL.nx, -WALL.nz) + wallTurn;
  }
}

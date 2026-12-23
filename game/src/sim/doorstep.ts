import type { InteriorWorld, PlayerState, SimWorld } from "./types";

const CLEAR_M = 6;
const LOOK_M = 10;
const TURN = Math.PI / 12;
const TURNS = 6;
const STEP_M = 1;
const DOORSTEP_M = 1.6;
const BODY_R = 0.4;
const _at = { x: 0, y: 0, z: 0 };

type Ground = Pick<SimWorld, "collide">;

function clearAhead(w: Ground, x: number, z: number, yaw: number, r: number, most: number): number {
  for (let d = 0.2; d <= most + 1e-6; d += 0.2) {
    _at.x = x - Math.sin(yaw) * d;
    _at.y = 0;
    _at.z = z - Math.cos(yaw) * d;
    if (w.collide(_at, r)) return d - 0.2;
  }
  return most;
}

/** Which way to face on the doorstep: straight out, or with a wall or a counter there, the least turn that has the street ahead. */
export function wayOut(w: Ground, x: number, z: number, yaw: number): number {
  let best = yaw;
  let most = clearAhead(w, x, z, yaw, 0.25, LOOK_M);
  for (let i = 1; i <= TURNS && most < CLEAR_M; i++) {
    for (const side of [1, -1]) {
      const to = yaw + side * i * TURN;
      const clear = clearAhead(w, x, z, to, 0.25, LOOK_M);
      if (clear > most) {
        most = clear;
        best = to;
      }
    }
  }
  return best;
}

/** Leaves the player a step out of the door and facing the street: with the wall right behind, the camera has no room to show them. */
export function stepOutside(p: PlayerState, door: InteriorWorld["door"], w: Pick<SimWorld, "collide" | "heightAt">): void {
  p.yaw = wayOut(w, p.x, p.z, door.yaw);
  const from = Math.hypot(p.x - door.x, p.z - door.z);
  if (from > DOORSTEP_M) return;
  const step = clearAhead(w, p.x, p.z, p.yaw, BODY_R, STEP_M);
  if (step <= 0) return;
  p.x -= Math.sin(p.yaw) * step;
  p.z -= Math.cos(p.yaw) * step;
  p.y = w.heightAt(p.x, p.z);
}

import { LEDGE_M } from "./ledge";
import type { VehicleState } from "./driveTypes";
import type { SimInput, SimState, SimWorld, Vec3 } from "./types";
import { driveOf, pushOffVehicle, VEHICLE_PAD_M, VEHICLE_SPECS } from "./vehicleBase";

export const STUCK_AFTER_S = 5;
/** pacing about in a space this small still counts as pushing on the spot */
const MOVED_M = 2;
const SAME_LEVEL_M = 2;
const CELL_M = 0.25;
const REACH_M = 6;
const BODY_R = 0.4;
const N = Math.round((2 * REACH_M) / CELL_M) + 1;
const BLOCKED = 2;
const SLIDE_DIRS = 16;
const SLIDE_M = 0.025;
const SLIDE_STEPS = 240;
const AWAY_M = 4;
const POS: Vec3 = { x: 0, y: 0, z: 0 };

const NO_VEHICLES: readonly VehicleState[] = [];

function walls(w: SimWorld, y: number): void {
  w.collide(POS, BODY_R, y);
  if (w.collideThin?.(POS, BODY_R)) w.collide(POS, BODY_R, y);
}

/** False when a vehicle and a wall leave no room for a person there. */
function settle(w: SimWorld, cars: readonly VehicleState[], y: number): boolean {
  walls(w, y);
  let pushed = false;
  for (const q of cars) if (pushOffVehicle(q, POS, VEHICLE_PAD_M)) pushed = true;
  if (!pushed) return true;
  walls(w, y);
  const x = POS.x;
  const z = POS.z;
  for (const q of cars) if (pushOffVehicle(q, POS, VEHICLE_PAD_M - 0.02)) return false;
  POS.x = x;
  POS.z = z;
  return true;
}

function freeAt(w: SimWorld, cars: readonly VehicleState[], x: number, z: number, y: number): boolean {
  POS.x = x;
  POS.y = y;
  POS.z = z;
  return settle(w, cars, y) && Math.abs(POS.x - x) + Math.abs(POS.z - z) < 0.02;
}

function walksAway(w: SimWorld, cars: readonly VehicleState[], x: number, z: number): boolean {
  for (let d = 0; d < SLIDE_DIRS; d++) {
    const a = (d / SLIDE_DIRS) * Math.PI * 2;
    let px = x;
    let pz = z;
    let py = w.heightAt(x, z);
    for (let i = 0; i < SLIDE_STEPS; i++) {
      POS.x = px + Math.sin(a) * SLIDE_M;
      POS.z = pz + Math.cos(a) * SLIDE_M;
      POS.y = py;
      if (!settle(w, cars, py)) break;
      const y = w.heightAt(POS.x, POS.z);
      if (y - py > LEDGE_M) break;
      px = POS.x;
      pz = POS.z;
      py = y;
      if (Math.hypot(px - x, pz - z) > AWAY_M) return true;
    }
  }
  return false;
}

export function wayOut(w: SimWorld, x: number, z: number, cars: readonly VehicleState[] = NO_VEHICLES): [number, number] | null {
  if (walksAway(w, cars, x, z)) return null;
  const seen = new Uint8Array(N * N);
  const heights = new Float32Array(N * N);
  const queue: number[] = [];
  const add = (i: number, j: number, from: number) => {
    if (i < 0 || j < 0 || i >= N || j >= N) return;
    const k = j * N + i;
    if (seen[k]) return;
    const cx = x - REACH_M + i * CELL_M;
    const cz = z - REACH_M + j * CELL_M;
    const y = w.heightAt(cx, cz);
    if (from >= 0 && heights[from] - y > LEDGE_M + CELL_M) return;
    if (!freeAt(w, cars, cx, cz, y)) {
      seen[k] = BLOCKED;
      return;
    }
    seen[k] = 1;
    heights[k] = y;
    queue.push(k);
  };
  for (let i = 0; i < N; i++) {
    add(i, 0, -1);
    add(i, N - 1, -1);
    add(0, i, -1);
    add(N - 1, i, -1);
  }
  for (let q = 0; q < queue.length; q++) {
    const k = queue[q];
    const i = k % N;
    const j = (k - i) / N;
    add(i + 1, j, k);
    add(i - 1, j, k);
    add(i, j + 1, k);
    add(i, j - 1, k);
  }
  let best: [number, number] | null = null;
  let bestD = Infinity;
  for (const k of queue) {
    const cx = x - REACH_M + (k % N) * CELL_M;
    const cz = z - REACH_M + Math.floor(k / N) * CELL_M;
    const d = Math.hypot(cx - x, cz - z);
    if (d < bestD) {
      bestD = d;
      best = [cx, cz];
    }
  }
  return bestD > CELL_M * 1.5 ? best : null;
}

function vehiclesBy(s: SimState): VehicleState[] {
  const { x, y, z } = s.player;
  return driveOf(s).vehicles.filter(
    (q) => Math.abs(q.y - y) < SAME_LEVEL_M && Math.max(Math.abs(q.x - x), Math.abs(q.z - z)) < REACH_M + VEHICLE_SPECS[q.kind].len,
  );
}

export class Unstuck {
  private x = 0;
  private z = 0;
  private t = 0;

  tick(s: SimState, inp: SimInput, w: SimWorld, dt: number): boolean {
    const p = s.player;
    const onFeet = (p.mode === "walk" || p.mode === "ski") && p.grounded && !s.interior && !p.perch && !p.clm && !p.bench && !p.fall;
    const pushing = Math.abs(inp.forward) + Math.abs(inp.right) > 0.3 && inp.speedMul === undefined;
    if (!onFeet || !pushing || Math.hypot(p.x - this.x, p.z - this.z) > MOVED_M) {
      if (!onFeet || pushing) {
        this.x = p.x;
        this.z = p.z;
        this.t = 0;
      }
      return false;
    }
    this.t += dt;
    if (this.t < STUCK_AFTER_S) return false;
    this.t = 0;
    const out = wayOut(w, p.x, p.z, vehiclesBy(s));
    if (!out) return false;
    p.x = out[0];
    p.z = out[1];
    p.y = w.heightAt(p.x, p.z);
    p.vx = p.vy = p.vz = p.speed = 0;
    return true;
  }
}

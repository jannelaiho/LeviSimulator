import { type ClimbShape, surfaceAt } from "../sim/climbShape";
import type { LandingWorld } from "../world/landing";

type SightWorld = Pick<LandingWorld, "heightAt" | "climbShapes">;

const FINE_M = 2;
const COARSE_M = 15;
/** no building stands higher above the ground than this */
const TALLEST_M = 30;

const near: ClimbShape[] = [];

function inHouse(w: SightWorld, x: number, y: number, z: number): boolean {
  if (!w.climbShapes) return false;
  const n = w.climbShapes(x, z, 0, near);
  for (let i = 0; i < n; i++) if (near[i].poly && y < surfaceAt(near[i], x, z, 0)) return true;
  return false;
}

/** Whether no hill or house stands between two points. */
export function inSight(w: SightWorld, ax: number, ay: number, az: number, bx: number, by: number, bz: number): boolean {
  const dist = Math.hypot(bx - ax, by - ay, bz - az);
  let step = FINE_M;
  for (let d = FINE_M; d < dist; d += step) {
    const k = d / dist;
    const x = ax + (bx - ax) * k,
      y = ay + (by - ay) * k,
      z = az + (bz - az) * k;
    const above = y - w.heightAt(x, z);
    if (above < 0) return false;
    step = above > TALLEST_M ? COARSE_M : FINE_M;
    if (step === FINE_M && inHouse(w, x, y, z)) return false;
  }
  return true;
}

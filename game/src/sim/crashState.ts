// The crash transition shared by physics, climb, xc, vehicle and carCrash, kept apart so they need not import
// physics.ts. physics.ts re-exports it.
import { clamp } from "./state";
import type { SimState } from "./types";

export function crash(s: SimState, line?: string): void {
  const p = s.player;
  if (p.mode !== "crashed") {
    // skis count as worn only when they are on the feet; carried on the shoulder or put away they stay out of the fall
    p.fallWearingSkis = s.stats.hasSkis && (p.mode === "ski" ? !p.butt : p.mode === "lift");
  }
  p.mode = "crashed";
  p.crashT = 3.5;
  p.fall = null;
  p.trip = null;
  p.wobble = 0;
  p.trick = null;
  p.tuck = false;
  p.plough = false;
  s.record.crashes++;
  s.stats.energy = clamp(s.stats.energy - 6, 0, 100);
  s.stats.fun += 3;
  void line;
}

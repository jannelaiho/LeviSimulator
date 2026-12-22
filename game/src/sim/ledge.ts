import type { PlayerState, SimState, SimWorld } from "./types";

export const LEDGE_M = 0.65;

interface Mover {
  x: number;
  y: number;
  z: number;
  vx: number;
  vz: number;
}

function rises(w: SimWorld, h0: number, x: number, z: number, feet: number, up: number): boolean {
  const h = w.heightAt(x, z);
  return h - feet > up && h - h0 > up;
}

export function blockLedge(w: SimWorld, m: Mover, ox: number, oz: number, ledge = LEDGE_M): boolean {
  const up = ledge + Math.hypot(m.x - ox, m.z - oz);
  if (w.heightAt(m.x, m.z) - m.y <= up) return false;
  const h0 = w.heightAt(ox, oz);
  if (!rises(w, h0, m.x, m.z, m.y, up)) return false;
  if (!rises(w, h0, m.x, oz, m.y, up)) {
    m.z = oz;
    m.vz = 0;
  } else if (!rises(w, h0, ox, m.z, m.y, up)) {
    m.x = ox;
    m.vx = 0;
  } else {
    m.x = ox;
    m.z = oz;
    m.vx = m.vz = 0;
  }
  return true;
}

export function fallOffLedge(s: SimState, w: SimWorld, ox: number, oz: number): boolean {
  const p = s.player;
  if (!p.grounded || p.perch) return false;
  const drop = LEDGE_M + Math.hypot(p.x - ox, p.z - oz);
  const h = w.heightAt(p.x, p.z);
  if (p.y - h <= drop || w.heightAt(ox, oz) - h <= drop) return false;
  p.grounded = false;
  p.vy = 0;
  p.airTime = 0;
  if (p.mode !== "ski") p.perch = airborne(p);
  return true;
}

const airborne = (p: PlayerState): NonNullable<PlayerState["perch"]> => ({
  id: 0,
  px: p.x,
  pz: p.z,
  pyaw: p.yaw,
  vx: 0,
  vz: 0,
  car: false,
  roof: false,
  cop: false,
  slick: 0,
  air: p.y,
});

/** Whoever crashes in mid-air keeps falling from there. */
export function fallFromAir(s: SimState, w: SimWorld): void {
  const p = s.player;
  if (!p.grounded && p.y - w.heightAt(p.x, p.z) > LEDGE_M) p.perch = airborne(p);
}

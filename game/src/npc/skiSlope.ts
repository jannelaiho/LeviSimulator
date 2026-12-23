import { riseAcross, riseAhead } from "./skiFeet";

const G = 9.81;
const STEP_S = 0.1;
const LONGEST_S = 4;

/** Who is on the skis: `x`, `y`, `z` in metres and their speed in m/s. */
export interface Flight {
  x: number;
  y: number;
  z: number;
  vx: number;
  vy: number;
  vz: number;
  yaw: number;
}

type HeightAt = (x: number, z: number) => number;

/** Seconds until somebody in the air meets the snow. */
export function secondsToSnow(heightAt: HeightAt, f: Flight): number {
  let over = f.y - heightAt(f.x, f.z);
  if (over <= 0) return 0;
  for (let t = STEP_S; t <= LONGEST_S; t += STEP_S) {
    const next = f.y + (f.vy - (G / 2) * t) * t - heightAt(f.x + f.vx * t, f.z + f.vz * t);
    if (next <= 0) return t - STEP_S * (next / (next - over));
    over = next;
  }
  return LONGEST_S;
}

/** The slope that skis and boards are laid on: the snow itself, and in a jump a slow tip from the snow they left to the snow they will meet. */
export class SkiSlope {
  /** the rise ahead and the rise to the right, radians */
  ahead = 0;
  across = 0;

  onSnow(ahead: number, across: number): void {
    this.ahead = ahead;
    this.across = across;
  }

  inAir(heightAt: HeightAt, f: Flight, dt: number): void {
    const left = secondsToSnow(heightAt, f);
    const part = left > dt ? dt / left : 1;
    const x = f.x + f.vx * left,
      z = f.z + f.vz * left;
    this.ahead += (riseAhead(heightAt, x, z, f.yaw) - this.ahead) * part;
    this.across += (riseAcross(heightAt, x, z, f.yaw) - this.across) * part;
  }
}

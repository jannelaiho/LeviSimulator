const SPEED_WIDENS = 24;
const WIDEST = 95;

/** Degrees of view at the wheel: the player's own setting, widened by speed (m/s) unless they asked for calm motion. */
export function drivingFov(chosen: number, speed: number, calm: boolean): number {
  if (calm) return chosen;
  return Math.min(chosen + Math.min(SPEED_WIDENS, Math.abs(speed) * 0.6), Math.max(WIDEST, chosen));
}

const TIPPED = 0.6;

/** A hop off a snow bank is seen from the driver's seat to its end; a real tumble from outside, until the wheels are down again. */
export function rollsOver(flip: { roll: number; pitch: number; rest: boolean } | null | undefined, already: boolean): boolean {
  return !!flip && (already || flip.rest || Math.cos(flip.roll) * Math.cos(flip.pitch) < TIPPED);
}

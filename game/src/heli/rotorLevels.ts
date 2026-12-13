/** What the ear gets from a helicopter's state: the numbers rotorSound.ts plays. Pure, so unit tests can read them. */

export interface RotorLevels {
  /** blade-pass chop rate, Hz */
  chopHz: number;
  /** 0..1 how deep the chop cuts the thump */
  chopDepth: number;
  /** turbine whine, Hz */
  whineHz: number;
  /** thump / hiss / whine loudness */
  thump: number;
  hiss: number;
  whine: number;
}

/**
 * What the ear gets from rotor speed `rpm` (0..1), ground speed `speed` (m/s) and climb rate `climb` (m/s, up
 * positive). Flying fast thins the chop into a rush; climbing strains the turbine up.
 */
export function rotorLevels(rpm: number, speed: number, climb: number, out: RotorLevels): RotorLevels {
  const r = rpm < 0 ? 0 : rpm > 1 ? 1 : rpm;
  const v = Math.min(1, Math.max(0, speed) / 55);
  const c = Math.max(-1, Math.min(1, climb / 7));
  const load = 0.75 + 0.25 * v + 0.2 * Math.max(0, c);
  out.chopHz = 3 + 13 * r;
  out.chopDepth = 0.75 - 0.35 * v;
  out.whineHz = 380 + 1100 * r + 140 * c;
  out.thump = r * r * load;
  out.hiss = r * r * r * (0.4 + 0.6 * v);
  out.whine = r > 0.15 ? (r - 0.15) * 0.5 * (0.8 + 0.4 * Math.max(0, c)) : 0;
  return out;
}

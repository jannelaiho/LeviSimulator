/**
 * Gun aim assist, pure so it can be tested: the body nearest the reticle (by angle from the camera ray) within a
 * cone that is wide from the hip and narrows as the gun is shouldered, so one press of fire is enough on a
 * touchpad or a phone. An animal in the cone beats a person, so a stray shot never picks the person behind a deer.
 */

/** Cone half-angle (radians) with the gun at the hip. */
export const ASSIST_HIP = 0.14;
/** Cone half-angle fully shouldered: a nudge, never a snap. */
export const ASSIST_AIMED = 0.03;
/** Furthest target (m) the assist will pull to. */
export const ASSIST_RANGE = 60;
/** Hip spread multiplier once the assist holds a target. */
export const ASSIST_SPREAD = 0.4;

/** aim 0 (hip) .. 1 (shouldered). */
export function assistCone(aim: number): number {
  const k = Math.max(0, Math.min(1, aim));
  return ASSIST_HIP + (ASSIST_AIMED - ASSIST_HIP) * k;
}

export interface AssistCandidate {
  /** angle (radians) between the camera ray and the direction to the target */
  ang: number;
  animal: boolean;
}

/** Index of the candidate to pull to, or -1. */
export function pickAssist(c: readonly AssistCandidate[], maxAng: number): number {
  let best = -1;
  for (let i = 0; i < c.length; i++) {
    const a = c[i];
    if (a.ang > maxAng) continue;
    if (best < 0) best = i;
    else {
      const b = c[best];
      if ((a.animal && !b.animal) || (a.animal === b.animal && a.ang < b.ang)) best = i;
    }
  }
  return best;
}

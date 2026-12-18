export const ASSIST_HIP = 0.14;
export const ASSIST_AIMED = 0.03;
export const ASSIST_RANGE = 60;
export const ASSIST_SPREAD = 0.4;

export function assistCone(aim: number): number {
  const k = Math.max(0, Math.min(1, aim));
  return ASSIST_HIP + (ASSIST_AIMED - ASSIST_HIP) * k;
}

export interface AssistCandidate {
  ang: number;
  animal: boolean;
}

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

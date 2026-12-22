export const CHANCE = 0.5;
export const HOLD_S = 45;
export const AHEAD_M = 9;
export const START_PANIC = 35;
export const PANIC_PER_S = 2.4;
export const CALM = 24;
export const MIN_GAP_S = 1.8;
export const SPAM = 9;

export const dayOf = (time: number): number => Math.floor(time / 1440) + 1;

export function stalls(day: number, r: number): boolean {
  return day >= 2 && r < CHANCE;
}

export function stallAt(total: number, r: number): number {
  return total * (0.3 + r * 0.35);
}

export function crossed(liftS: number, at: number): boolean {
  return liftS >= at && liftS < at + 8;
}

/** How far x, z is from a lift's line, seen from above, and how far along the line that is (in the units of cum). */
export function onLine(points: readonly { x: number; z: number }[], cum: readonly number[], x: number, z: number): { off: number; along: number } {
  const best = { off: Infinity, along: 0 };
  for (let i = 1; i < points.length; i++) {
    const a = points[i - 1];
    const dx = points[i].x - a.x;
    const dz = points[i].z - a.z;
    const f = Math.min(1, Math.max(0, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    const off = Math.hypot(x - a.x - dx * f, z - a.z - dz * f);
    if (off >= best.off) continue;
    best.off = off;
    best.along = cum[i - 1] + (cum[i] - cum[i - 1]) * f;
  }
  return best;
}

export function talk(panic: number, sinceLast: number): number {
  const next = sinceLast < MIN_GAP_S ? panic + SPAM : panic - CALM;
  return Math.min(100, Math.max(0, next));
}

export function tip(panic: number): number {
  return panic < 35 ? 70 : panic < 70 ? 45 : 25;
}

export const LINES = {
  stop: 'The chair lurches and stops. The loudspeaker: "Technical fault. Please stay seated. Please stay calm." The rider ahead is gripping the bar with both hands.',
  hang: 'The lift stops. The loudspeaker: "Technical fault. Please stay seated. Please stay calm."',
  talk: [
    '"Look, a ptarmigan. It does not care about the lift. Be the ptarmigan."',
    '"Breathe in, breathe out. You are basically at a very high sofa."',
    '"They fixed this one in 2019. Probably."',
    '"Think about makkara. Grilled, with mustard."',
  ],
  rush: '"Stop… saying… things!" The rider grips the bar harder. Give them a moment between words.',
  bail: '"I am OUT!" The rider hops off the chair and plops into a drift, then waves from the snow.',
  tip: (eur: number) => `The chair jolts back to life. "You talked me through it. Take this." €${eur}.`,
  left: '"Don\'t leave me up here!" the rider shouts after you.',
  calmed: "The rider's grip loosens. Almost a smile.",
  moan: ['"Is it supposed to swing like that?"', '"My cat is at home. Alone. With a cable bill."', '"I want to go down. Where is down?"'],
} as const;

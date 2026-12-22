/** a hooked fish on the line: what the player holds and lets go against */
export interface LineFight {
  /** metres of line out */
  line: number;
  /** 0 to 100, where the line breaks */
  tension: number;
  slack: number;
  surgeT: number;
  surgeCd: number;
}

export type FightEnd = "landed" | "snapped" | "slack" | "ran";

const REEL_MPS = 1.15;
const EASE = 55;
const SPARE_LINE_M = 6;
const SLACK_MAX_S = 2.3;
/** past this pull, or this run in m/s, letting go to save the line costs more than a haul wins back and the fish cannot be landed */
const PULL_MAX = 75;
const RUN_MAX_MPS = 0.3;

const between = (a: number, b: number, rnd: () => number): number => a + rnd() * (b - a);

export const newFight = (depth: number, rnd: () => number = Math.random): LineFight => ({
  line: depth,
  tension: 25,
  slack: 0,
  surgeT: 0,
  surgeCd: between(0.8, 2, rnd),
});

export function stepFight(f: LineFight, kg: number, depth: number, reeling: boolean, dt: number, rnd: () => number = Math.random): FightEnd | null {
  f.surgeCd -= dt;
  if (f.surgeCd <= 0 && f.surgeT <= 0) {
    f.surgeT = between(0.5, 1.1, rnd);
    f.surgeCd = between(1.2, 3, rnd);
  }
  const surging = f.surgeT > 0;
  f.surgeT -= dt;
  const pull = Math.max(12, Math.min(PULL_MAX, 10 + kg * 9)) * (surging ? 1.9 : 1);
  if (reeling) {
    f.tension += (pull * 0.9 + 8) * dt;
    f.line -= REEL_MPS * dt * (surging ? 0.3 : 1);
    f.slack = Math.max(0, f.slack - dt * 2);
  } else {
    f.tension = Math.max(0, f.tension - EASE * dt);
    f.line += Math.min(RUN_MAX_MPS, pull * 0.012) * dt;
    if (f.tension < 6) f.slack += dt;
  }
  if (f.tension >= 100) return "snapped";
  if (f.slack > SLACK_MAX_S) return "slack";
  if (f.line > depth + SPARE_LINE_M) return "ran";
  return f.line <= 0 ? "landed" : null;
}

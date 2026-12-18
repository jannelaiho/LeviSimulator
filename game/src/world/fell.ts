// Real Levi is a gentle fell: most red runs average 10–13°. The fell above the village is drawn taller so the runs
// feel steep enough to be fun. The map does not move, and nothing below FELL_FOOT changes, so the village, the
// lakes and everything placed around them stay exactly where they were.

/** Survey elevation (m) below which the ground is drawn as surveyed: above the village, the lakes and the lift bottoms. */
export const FELL_FOOT = 240;
/** Height band (m) above FELL_FOOT over which the stretch eases in, so no crease shows where it starts. */
const EASE = 60;
/** How much steeper the fell is drawn above FELL_FOOT + EASE than the survey says. */
export const FELL_STRETCH = 1.2;

const K = FELL_STRETCH - 1;
const EASED_TOP = FELL_FOOT + EASE + (K * EASE) / 2;

export function fellY(surveyMetres: number): number {
  const d = surveyMetres - FELL_FOOT;
  if (d <= 0 || K === 0) return surveyMetres;
  if (d < EASE) return surveyMetres + (K * d * d) / (2 * EASE);
  return surveyMetres + K * (d - EASE / 2);
}

export function surveyM(gameY: number): number {
  if (gameY <= FELL_FOOT || K === 0) return gameY;
  if (gameY >= EASED_TOP) return (gameY + K * (FELL_FOOT + EASE / 2)) / FELL_STRETCH;
  // In the easing band: gameY = e + K (e - FOOT)² / (2 EASE); solve for d = e - FOOT ≥ 0.
  const a = K / (2 * EASE);
  const c = FELL_FOOT - gameY;
  return FELL_FOOT + (-1 + Math.sqrt(1 - 4 * a * c)) / (2 * a);
}

export const FELL_FOOT = 240;
const EASE = 60;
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

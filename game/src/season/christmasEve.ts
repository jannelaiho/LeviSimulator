export const EVE_PEACE_H = 12;
export const EVE_SHUT_H = 15;
export const EVE_CANDLES_H = 14;
const EVE_CANDLES_OUT_H = 3;
const QUIET = 0.25;

const LOUD = new Set(["foam", "polttarit", "fireworks", "live", "bigair", "celeb", "impostor"]);

const hourOf = (now: number): number => (((now % 1440) + 1440) % 1440) / 60;

/** How busy the streets are on Christmas Eve, 1 being a usual day. */
export function eveBustle(now: number): number {
  const done = (hourOf(now) - EVE_PEACE_H) / (EVE_SHUT_H - EVE_PEACE_H);
  return 1 - (1 - QUIET) * Math.min(1, Math.max(0, done));
}

export function eveCandles(now: number): boolean {
  const h = hourOf(now);
  return h >= EVE_CANDLES_H || h < EVE_CANDLES_OUT_H;
}

export function keepsChristmasPeace(kind: string, startHour: number): boolean {
  if (kind === "santa") return startHour < EVE_SHUT_H;
  return !LOUD.has(kind);
}

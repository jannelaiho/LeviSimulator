import type { Season } from "./calendar";
import { EVE_SHUT_H } from "./christmasEve";

export type MarketDay = Pick<Season, "xmas" | "christmasEve">;

const OPENS_H = 10;
const CLOSES_H = 21;

export const marketStands = (day: MarketDay): boolean => day.xmas >= 0.75;

export const marketOpen = (day: MarketDay, hour: number): boolean => marketStands(day) && hour >= OPENS_H && hour < (day.christmasEve ? EVE_SHUT_H : CLOSES_H);

export function marketNews(day: MarketDay, hour: number): string {
  if (marketOpen(day, hour)) return "Christmas markets are open. The glögi is hot and the prices are hotter.";
  if (hour < OPENS_H) return "The Christmas market opens at ten. The glögi is being warmed. The prices are already hot.";
  return day.christmasEve
    ? "The Christmas market has shut for Christmas Eve. If you have no present yet, you have a pair of socks."
    : "The Christmas market has shut for the night. The prices are resting.";
}

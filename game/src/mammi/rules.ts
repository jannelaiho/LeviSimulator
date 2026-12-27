import { COUNTER_LINES as NAKIT_LINES, type NewYearDay, nakitServed, servesNakit } from "../newyearfood/rules";
import { isLunchPlace, COUNTER_LINES as SOUP_LINES, type SoupDay, soupServed } from "../peasoup/rules";
import type { Season } from "../season/calendar";

type LunchDay = SoupDay & NewYearDay & Pick<Season, "easter">;

export const mammiServed = (day: Pick<LunchDay, "easter">): boolean => day.easter === "weekend";

const COUNTER_LINES = [
  '"Mämmi. It tastes better than it looks. Everything does."',
  '"The black one in the birch box. No, it is not burnt."',
  '"Cream first or cream after? Trick question. Both."',
];

/** What is said at a counter about the dish of the day; null when there is none. Without a style the place is a lunch place. */
export function linesOfTheDay(day: LunchDay, hour?: number, style = "restaurant"): string[] | null {
  const lunch = isLunchPlace(style);
  if (lunch && mammiServed(day)) return COUNTER_LINES;
  if (servesNakit(style) && nakitServed(day)) return NAKIT_LINES;
  return lunch && soupServed(day, hour) ? SOUP_LINES : null;
}

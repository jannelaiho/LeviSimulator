import { COUNTER_LINES as SOUP_LINES, type SoupDay, soupServed } from "../peasoup/rules";
import type { Season } from "../season/calendar";

type LunchDay = SoupDay & Pick<Season, "easter">;

export const mammiServed = (day: Pick<LunchDay, "easter">): boolean => day.easter === "weekend";

const COUNTER_LINES = [
  '"Mämmi. It tastes better than it looks. Everything does."',
  '"The black one in the birch box. No, it is not burnt."',
  '"Cream first or cream after? Trick question. Both."',
];

/** What is said at a lunch counter about the dish of the day; null when there is none. */
export const linesOfTheDay = (day: LunchDay, hour?: number): string[] | null => (mammiServed(day) ? COUNTER_LINES : soupServed(day, hour) ? SOUP_LINES : null);

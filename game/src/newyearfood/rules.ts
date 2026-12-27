import { isLunchPlace } from "../peasoup/rules";
import type { Season } from "../season/calendar";

export type NewYearDay = Pick<Season, "month" | "day">;

export const nakitServed = (day: NewYearDay): boolean => (day.month === 12 && day.day === 31) || (day.month === 1 && day.day === 1);

const BAR_STYLES = new Set(["bar", "apres", "pub"]);
export const servesNakit = (style: string): boolean => isLunchPlace(style) || BAR_STYLES.has(style);

export const COUNTER_LINES = [
  '"Sausages and potato salad. The kitchen boiled water. Happy New Year."',
  '"Warm or cold? The sausages. The salad is not a question."',
  '"We made forty kilos of potato salad. It has to be gone by the second."',
];

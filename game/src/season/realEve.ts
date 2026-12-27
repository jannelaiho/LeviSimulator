import type { Season } from "./calendar";

/** The real New Year's Eve in Finland: 31 December from 18:00 until 02:00 on 1 January. */
export function realNewYearsEve({ month, day, hour }: Pick<Season, "month" | "day" | "hour">): boolean {
  return (month === 12 && day === 31 && hour >= 18) || (month === 1 && day === 1 && hour < 2);
}

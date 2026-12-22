import type { SeasonId } from "../season/calendar";
import { eventOfDay, isStillNight, STILL_FROM_H } from "../weather/events";

const DAYS = 3;
const WHEN = ["today", "tomorrow", "the day after tomorrow", "in three days"];
const clockOf = (min: number): string => `${String(Math.floor((min % 1440) / 60)).padStart(2, "0")}:00`;

/** When the next night comes that everybody can count on, asked while the air is mixed. */
export function outlook(now: number, season: SeasonId | null): string {
  const day = Math.floor(now / 1440) + 1;
  for (let d = day; d <= day + DAYS; d++) {
    const ev = eventOfDay(d, season);
    if (ev?.kind === "cold" && ev.end > now) {
      if (ev.start <= now) return "The cold snap is on. Come back when it gets dark.";
      return `Not tonight's air. A cold snap comes ${WHEN[d - day]} at ${clockOf(ev.start)}.`;
    }
    const dark = (d - 1) * 1440 + STILL_FROM_H * 60;
    const still = ev?.kind === "blizzard" ? Math.max(dark, Math.ceil(ev.end / 60) * 60) : dark;
    if (!isStillNight(d) || still <= now) continue;
    return d === day
      ? `Tonight will be still and clear. Come back at ${clockOf(still)}.`
      : `Not tonight's air. A still, clear night comes ${WHEN[d - day]} at ${clockOf(still)}.`;
  }
  return "Wind or cloud keeps the air mixed. It takes a still, clear night.";
}

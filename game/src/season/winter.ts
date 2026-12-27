import { season } from "./index";

/** The year a winter began in, the same on both sides of New Year. */
export function winter(): number {
  const [year, month] = season().dateKey.split("-").map(Number);
  return month < 7 ? year - 1 : year;
}

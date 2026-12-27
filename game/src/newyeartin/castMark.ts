import { season } from "../season";

/** One mark a winter, which runs over the change of the year. */
export function tinMark(): string {
  const [year, month] = season().dateKey.split("-").map(Number);
  return `levi.tin.${month < 7 ? year - 1 : year}`;
}

export function markTinCast(): void {
  try {
    localStorage.setItem(tinMark(), "1");
  } catch {}
}

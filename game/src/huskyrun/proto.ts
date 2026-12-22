export const HUSKY_QID = "husky";

const MAX_DAY = 1e7;
const MAX_CENTISECS = 360_000;

export function validHusky(op: string, d: readonly unknown[]): boolean {
  if (op !== "done" || d.length !== 2) return false;
  const [day, at] = d;
  // validQuest clamps at 1e7, so a clamped number names no team
  if (typeof day !== "number" || !Number.isInteger(day) || day < 0 || day >= MAX_DAY) return false;
  return typeof at === "number" && Number.isInteger(at) && at >= 0 && at <= MAX_CENTISECS;
}

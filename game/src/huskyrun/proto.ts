import { isInt } from "../net/checks.ts";

export const HUSKY_QID = "husky";

const MAX_DAY = 1e7;
const MAX_CENTISECS = 360_000;

export function validHusky(op: string, d: readonly unknown[]): boolean {
  if (op !== "done" || d.length !== 2) return false;
  const [day, at] = d;
  // validQuest clamps at 1e7, so a clamped number names no team
  if (!isInt(day, 0, MAX_DAY - 1)) return false;
  return isInt(at, 0, MAX_CENTISECS);
}

export const HUSKY_QID = "husky";

const MAX_CENTISECS = 360_000;

export function validHusky(op: string, d: readonly unknown[]): boolean {
  if (op !== "done" || d.length !== 2) return false;
  const [start, at] = d;
  if (typeof start !== "number" || !Number.isInteger(start) || start < 0) return false;
  return typeof at === "number" && Number.isInteger(at) && at >= 0 && at <= MAX_CENTISECS;
}

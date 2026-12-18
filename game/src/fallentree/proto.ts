import { STROKE, WORK } from "./rules";

export const TREE_QID = "treefall";

const SLACK = 2;

export function validTree(op: string, d: readonly unknown[], sinceMs: number): boolean {
  if (op !== "prog" || d.length !== 2) return false;
  const [start, mine] = d;
  if (typeof start !== "number" || !Number.isInteger(start) || start < 0) return false;
  if (typeof mine !== "number" || !Number.isInteger(mine) || mine < 0 || mine > WORK) return false;
  return mine <= Math.floor(Math.max(0, sinceMs) / 1000 / STROKE) + SLACK;
}

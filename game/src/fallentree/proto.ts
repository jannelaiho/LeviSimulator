import { isInt } from "../net/checks.ts";
import { STROKE, WORK } from "./rules";

export const TREE_QID = "treefall";

const SLACK = 2;
const MAX_DAY = 1e7;

export function validTree(op: string, d: readonly unknown[], sinceMs: number): boolean {
  if (d.length !== (op === "prog" ? 2 : 1) || (op !== "prog" && op !== "done")) return false;
  const [day, mine] = d;
  // validQuest clamps at 1e7, so a clamped number names no tree
  if (!isInt(day, 0, MAX_DAY - 1)) return false;
  if (op === "done") return true;
  if (!isInt(mine, 0, WORK)) return false;
  return mine <= Math.floor(Math.max(0, sinceMs) / 1000 / STROKE) + SLACK;
}

import { isInt } from "../net/checks.ts";

/**
 * Friends in one contest of the day, on the quest relay with questId "contest"; older clients ignore the id.
 * `contest` is "derby:<heat>" or the happening's id:
 *   join  []                          I have just come in: tell me your results
 *   prog  [contest, gates, value]     I am racing and passed this many gates, the last one at `value`
 *   done  [contest, value]            my result, or a better one: hundredths of a second, or tenths of a point
 *   leave [contest]                   I gave up
 */
export const CONTEST_QID = "contest";
const MAX_GATES = 200;
const MAX_TIME = 100_000;
const MIN_TIME = 500;
const MAX_SCORE = 300;
const CONTEST = /^(derby:[1-9]\d{0,9}|\d{1,6}:(slalom|bigair):\d{1,2})$/;

const validResult = (contest: string, v: unknown): boolean =>
  contest.includes("bigair") ? isInt(v, 0, MAX_SCORE) && v !== 0 : isInt(v, 0, MAX_TIME) && (v as number) >= MIN_TIME;

export function validContest(op: string, d: readonly unknown[]): boolean {
  if (op === "join") return d.length === 0;
  if (typeof d[0] !== "string" || !CONTEST.test(d[0])) return false;
  if (op === "leave") return d.length === 1;
  if (op === "done") return d.length === 2 && validResult(d[0], d[1]);
  return op === "prog" && d.length === 3 && isInt(d[1], 0, MAX_GATES) && isInt(d[2], 0, MAX_TIME);
}

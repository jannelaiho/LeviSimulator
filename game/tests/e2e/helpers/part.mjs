// Shared bits for tests split into parts (<test>-<part> in run.sh; ONLY=<test> runs every part).
// A check the original test made once lives in exactly one part; the other parts that need the same thing only
// guard it with need(): a FAIL line when it does not hold, nothing when it does. The suite's PASS count of a split
// test is therefore the same as before the split.
import { check, realErrors } from "../lib.mjs";

/** A precondition (checked as a PASS line in another part): prints FAIL only when it does not hold. */
export const need = (cond, msg) => (cond ? true : check(false, msg));

/** Console errors of `page`: a PASS / FAIL line when `counted` (the part that carries the original check), else need(). */
export const errorsOk = (name, page, counted, allow) => {
  const errs = realErrors(page, allow);
  const msg = `${name} console errors: ${JSON.stringify(errs.slice(0, 4))}`;
  return counted ? check(errs.length === 0, msg) : need(errs.length === 0, msg);
};

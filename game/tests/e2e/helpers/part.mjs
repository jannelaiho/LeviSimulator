// Shared bits for tests split into parts (<test>-<part> in run.sh; ONLY=<test> runs every part).
import { check, realErrors } from "../lib.mjs";

export const need = (cond, msg) => (cond ? true : check(false, msg));

export const errorsOk = (name, page, counted, allow) => {
  const errs = realErrors(page, allow);
  const msg = `${name} console errors: ${JSON.stringify(errs.slice(0, 4))}`;
  return counted ? check(errs.length === 0, msg) : need(errs.length === 0, msg);
};

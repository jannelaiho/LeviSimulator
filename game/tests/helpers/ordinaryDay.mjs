// Preloaded by unit.mjs. The game's evenings, visitors and snow follow the real calendar, so a test that does not say
// which day it is would fail on some dates only. UNIT_DAY=2026-12-24T10:00:00Z runs the tests as if it were that moment.
const RealDate = Date;
const start = RealDate.parse(process.env.UNIT_DAY || "2027-01-20T10:00:00Z");
if (Number.isNaN(start)) throw new Error(`UNIT_DAY is not a date: ${process.env.UNIT_DAY}`);
const ahead = start - RealDate.now();

globalThis.Date = class DayDate extends RealDate {
  constructor(...args) {
    if (args.length) super(...args);
    else super(RealDate.now() + ahead);
  }
  static now() {
    return RealDate.now() + ahead;
  }
};

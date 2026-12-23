// Reputation that lasts the holiday (src/sim/rep.ts): strikes build, fade by the day, and old saves load.
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/sim/rep.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const m = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const check = (ok, name, extra = "") => {
  console.log(`${ok ? "PASS" : "FAIL"} ${name}${extra ? ` (${extra})` : ""}`);
  if (!ok) bad++;
};
const at = (d, h = 12) => ({ time: (d - 1) * 1440 + h * 60 });

const s = at(2);
check(m.venueStrikes(s, "a") === 0 && m.policeMarks(s) === 0, "a save without rep starts clean");
check(s.rep === undefined, "reading does not write");

check(m.strikeVenue(s, "a") === 60, "first throw-out keeps the door shut an hour");
check(m.strikeVenue(s, "a") === 120 && m.strikeVenue(s, "a") === 240 && m.strikeVenue(s, "a") === 480, "each repeat doubles it up to 8 h");
check(m.strikeVenue(s, "a") === 480 && m.venueStrikes(s, "a") === 5, "capped at 8 h, strikes keep counting");
check(m.venueStrikes(s, "b") === 0, "other venues are unaffected");
s.time = at(3).time; // 24 h after noon on day 2
check(m.venueStrikes(s, "a") === 4, "a clean day takes one strike away");
s.time = at(7).time;
check(m.venueStrikes(s, "a") === 0, "five clean days clear five strikes");

const p = at(5);
check(m.markPolice(p) === 0 && m.markPolice(p) === 1 && m.markPolice(p) === 2 && m.markPolice(p) === 3, "booking returns the marks before it");
check(m.policeMarks(p) === 3, "police marks cap at 3");
p.time = at(7).time;
check(m.policeMarks(p) === 2, "a mark fades after two quiet days");
p.time = at(11).time;
check(m.policeMarks(p) === 0, "and keeps fading");

const o = at(4);
m.adoptArrests(o, 5);
check(m.policeMarks(o) === 3, "an old save's arrests become marks, capped");
m.adoptArrests(o, 1);
check(m.policeMarks(o) === 3, "adoption happens once");
const o2 = at(4);
m.adoptArrests(o2, 0);
check(o2.rep?.police === undefined, "no arrests, no marks");
const o3 = at(4);
o3.rep = { venues: {}, adopted: true, police: { n: 1, t: o3.time } };
m.adoptArrests(o3, 3);
check(m.policeMarks(o3) === 1, "adopting never overrides a real record");

const junk = at(4);
junk.rep = { venues: { x: { n: "many", t: NaN } } };
check(m.venueStrikes(junk, "x") === 0, "a mangled mark reads as clean");
for (const rep of [{}, { police: { n: 1, t: 0 } }, null, { venues: 5 }]) {
  const q = at(4);
  q.rep = rep;
  check(
    m.venueStrikes(q, "x") === 0 && m.strikeVenue(q, "x") === 60 && m.venueStrikes(q, "x") === 1,
    "a save with a partial rep still works",
    JSON.stringify(rep),
  );
}
const late = at(4, 23);
m.strikeVenue(late, "a");
late.time += 70;
check(m.venueStrikes(late, "a") === 1, "a strike at 23:00 is still there at 00:10");
check(m.strikeVenue(late, "a") === 120, "so the second throw-out the same night is longer");
late.time += 1440;
check(m.venueStrikes(late, "a") === 1, "24 h after the last strike one is gone", String(m.venueStrikes(late, "a")));
const pl = at(4, 23);
m.markPolice(pl);
pl.time += 70;
check(m.policeMarks(pl) === 1, "a police mark at 23:00 is still there at 00:10");
pl.time += 2880;
check(m.policeMarks(pl) === 0, "and gone two days later");

const v = at(4, 22);
check(m.reopens(v, v.time + 90) === "23:30", "reopens names a clock time");
check(m.reopens(v, v.time + 180) === "tomorrow 01:00", "past midnight says tomorrow", m.reopens(v, v.time + 180));
check(m.doorLine(1) !== m.doorLine(3), "the door staff notice a third strike");

if (bad) {
  console.log(`${bad} failed`);
  process.exit(1);
}

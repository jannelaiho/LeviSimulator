// Node unit checks for the end-of-day recap's content (src/recap/model.ts).
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/recap/model.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { cleanMark, recapOf, worthShowing, rows, closer, renderRecap } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);
let failures = 0;
const check = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) failures++;
};
const mk = (o = {}) => ({ day: 2, money: 100, skied: 1000, drinks: 2, crashes: 1, ...o });

check(cleanMark(null) === null && cleanMark({ day: 0, money: 1, skied: 1, drinks: 1, crashes: 1 }) === null, "a bad stored mark is dropped");
check(cleanMark({ day: 3, money: 5, skied: 1, drinks: 1, crashes: 0 })?.day === 3, "a good stored mark is kept");
check(cleanMark({ day: 3, money: "5", skied: 1, drinks: 1, crashes: 0 }) === null, "a mark with a string field is dropped");

const r = recapOf(mk(), mk({ day: 3, money: 145, skied: 5200, drinks: 5, crashes: 2 }));
check(
  r && r.day === 2 && r.skiedM === 4200 && r.drinks === 3 && r.crashes === 1 && r.money === 45,
  "the recap is the difference, labelled with the day that ended",
);
check(recapOf(mk(), mk({ skied: 10 })) === null, "counters that went backwards (another save) give no recap");
check(recapOf(mk(), mk({ money: 40 })).money === -60, "spending shows as a negative sum");

check(!worthShowing(recapOf(mk(), mk({ day: 3 }))), "a day with nothing done is not shown");
check(!worthShowing(recapOf(mk(), mk({ skied: 1100, money: 102 }))), "100 m and €2 is not worth a card");
check(worthShowing(recapOf(mk(), mk({ drinks: 3 }))), "one drink is");
check(worthShowing(recapOf(mk(), mk({ skied: 1300 }))), "300 m skied is");

const all = rows({ day: 1, skiedM: 4200, drinks: 1, crashes: 2, money: -12 });
check(all.map((x) => x.value + " " + x.label).join("|") === "4.2 km skied|1 drink|2 crashes|−€12 spent", "rows read naturally and skip nothing that happened");
check(rows({ day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0 }).length === 0, "no rows for an empty day");
check(closer({ day: 1, skiedM: 0, drinks: 4, crashes: 0, money: 0 }) !== "", "a heavy night gets a closing line");
check(renderRecap({ day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0 }, "Day 1").includes("Nothing to report"), "an empty day says so");
check(renderRecap({ day: 1, skiedM: 3000, drinks: 0, crashes: 0, money: 0 }, "Day 1").includes('data-a="close"'), "the card has a close button");

const slept = { day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0, home: "Kelo cabin" };
check(worthShowing(slept), "a night in your own cabin is worth a card even on a quiet day");
check(
  rows(slept).some((x) => x.value === "Kelo cabin" && x.label === "slept at"),
  "the card says which cabin the night was spent in",
);
check(closer(slept) !== "", "a night in the cabin gets a closing line");
check(!rows({ day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0 }).some((x) => x.label === "slept at"), "no cabin row without a cabin night");

const raced = { day: 1, skiedM: 0, drinks: 0, crashes: 0, money: 0, races: [{ day: 1, course: "p", name: "Rukka", place: 1, of: 2, time: 70 }] };
check(worthShowing(raced), "a day with only a race is worth a card");
check(
  rows(raced).some((x) => x.value === "1st of 2" && /race/.test(x.label)),
  "the card has a race row",
);
check(!rows({ ...raced, races: [] }).some((x) => /race/.test(x.label)), "no race row without races");

if (failures) process.exit(1);

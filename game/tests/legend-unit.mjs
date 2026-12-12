// Node unit checks for Local Legend (src/legend): the title ladder, steps counting only in order, finales gated
// behind Regular, credit for quests finished before the arcs existed, bad saves repaired, staff prices, and the arc
// data pointing at real quests.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "levi-legend-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export * from "./src/legend/state.ts";`,
      `export * from "./src/legend/arcs.ts";`,
      `export { staffPriceIn, STAFF_PRICE } from "./src/legend/staff.ts";`,
      `export { FINALES } from "./src/legend/finales.ts";`,
      `export { FINALES_MORE } from "./src/legend/finales-more.ts";`,
      `export { STEP_QUESTS } from "./src/legend/steps.ts";`,
      `export { localsHtml } from "./src/legend/locals.ts";`,
      `export { GIVERS, QUEST_BY_ID, QUESTS, addQuests } from "./src/quests/defs.ts";`,
      `export { REWARD_LOOKS } from "./src/profiles/look.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const L = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const fresh = (done = {}) => ({ player: {}, stats: {}, quests: { v: 1, active: [], done: { ...done }, total: 0, focus: 0 } });

// title ladder
ok(L.titleFor(0, 0).name === "Day-tripper", "standing 0 is Day-tripper");
ok(L.titleFor(2, 0).id === "daytripper", "standing 2 is still Day-tripper");
ok(L.titleFor(3, 0).id === "regular", "standing 3 is Regular");
ok(L.titleFor(9, 3).id === "regular", "standing 9 is Regular");
ok(L.titleFor(10, 3).id === "local", "standing 10 is Local");
ok(L.titleFor(23, 7).id === "local", "seven arcs done is not yet Legend");
ok(L.titleFor(24, 8).name === "Legend of Levi", "all eight arcs done is Legend of Levi");

// a new character
let s = fresh();
ok(L.standingOf(s) === 0 && L.titleOf(s).id === "daytripper", "a new character has standing 0");
ok(L.stepOf(s, "bartender") === 0 && L.stepOf(s, "instructor") === 0, "a new character starts every arc at step 0");
ok(L.stepOf(s, "teemu") === 0, "a giver without an arc reads as step 0");

// order
ok(L.advance(s, "contest") === null, "step 2's quest does not count before step 1");
ok(L.advance(s, "award_night") === null, "the finale does not count early");
let a = L.advance(s, "happy_hour");
ok(a && a.arc.giver === "bartender" && a.step === 1 && a.standing === 1, "happy hour completes Jonna's step 1");
ok(L.advance(s, "happy_hour") === null, "repeating a done step's quest adds nothing");
ok(L.advance(s, "backflip") === null, "a quest outside any arc adds nothing");
a = L.advance(s, "shared_round");
ok(a && a.step === 2, "the co-op Shared round counts as Jonna's step 2");

// gating
ok(!L.finaleOpen(s, "award_night"), "Award night stays closed below Regular");
ok(L.advance(s, "award_night") === null, "Award night cannot count below Regular");
ok(L.giverLine(s, "bartender").includes("know your face"), "Jonna hints at needing more standing");
a = L.advance(s, "butt_slide");
ok(a && a.before.id === "daytripper" && a.after.id === "regular", "the third step makes you a Regular");
ok(L.finaleOpen(s, "award_night"), "Award night opens at Regular with steps 1 and 2 done");
ok(!L.finaleOpen(s, "demo_day"), "Demo day stays closed while Pirjo's step 2 is open");
ok(!L.finaleOpen(s, "happy_hour"), "an ordinary quest is not a finale");
ok(L.giverLine(s, "bartender") === L.ARC_BY_GIVER.get("bartender").steps[2].line, "Jonna pitches Award night");
a = L.advance(s, "award_night");
ok(a && a.step === 3 && a.standing === 4 && L.arcsDoneOf(s) === 1, "Award night finishes Jonna's arc");
ok(L.finaleOpen(s, "award_night"), "a played finale stays open to replay");
ok(L.advance(s, "award_night") === null, "replaying a finale adds nothing");
ok(L.giverLine(s, "bartender") === L.ARC_BY_GIVER.get("bartender").after, "Jonna thanks you once her arc is done");
a = L.advance(s, "relay");
ok(a && a.arc.giver === "instructor" && a.step === 2, "the Baton relay counts as Pirjo's step 2");

// wheel tags
const def = (id) => L.QUEST_BY_ID.get(id) ?? [...L.FINALES, ...L.FINALES_MORE, ...L.STEP_QUESTS].find((f) => f.id === id);
ok(L.stepTag(s, def("demo_day")) === "★ Pirjo's story 3/3", "Demo day is tagged as Pirjo's step 3");
ok(L.stepTag(s, def("butt_slide")) === null, "a done step's quest has no tag");

// saving keeps progress
const back = JSON.parse(JSON.stringify(s));
ok(L.stepOf(back, "bartender") === 3 && L.standingOf(back) === 5, "progress survives a JSON round trip");

// credit for quests finished before the arcs existed
s = fresh({ happy_hour: 3, contest: 4, butt_slide: 2 });
ok(L.stepOf(s, "bartender") === 2 && L.stepOf(s, "instructor") === 1 && L.standingOf(s) === 3, "old quests are credited in order");
s = fresh({ contest: 4, black_run: 2 });
ok(L.standingOf(s) === 0, "an old step-2 quest without step 1 is not credited");
s = fresh({ happy_hour: 1 });
L.legendOf(s);
s.quests.done.contest = 2;
ok(L.stepOf(s, "bartender") === 1, "credit is given once, not again on every read");
s = { ...fresh(), quests: undefined };
ok(L.standingOf(s) === 0, "a save with no quests at all starts at 0");

// broken saves are repaired, not trusted
s = fresh({ happy_hour: 1 });
s.legend = { v: 1, steps: { bartender: 7, instructor: "x" } };
ok(L.stepOf(s, "bartender") === 1 && L.stepOf(s, "instructor") === 0, "out-of-range steps are re-credited");
s = fresh();
s.legend = { v: 2, steps: null };
ok(L.standingOf(s) === 0 && s.legend.v === 1, "an unknown legend version starts over");
s = fresh();
s.legend = { v: 1, steps: { bartender: 3 }, bar: 5 };
L.legendOf(s);
ok(s.legend.bar === undefined, "a non-string bar id is dropped");

// staff prices
s = fresh();
ok(L.staffPriceIn(s, "bar-1") === 1, "no legend save, no discount");
ok(s.legend === undefined, "reading the price does not create legend state");
s.legend = { v: 1, steps: { bartender: 3 }, bar: "bar-1" };
ok(L.staffPriceIn(s, "bar-1") === L.STAFF_PRICE, "staff prices at Jonna's bar once her arc is done");
ok(L.staffPriceIn(s, "bar-2") === 1 && L.staffPriceIn(s, null) === 1, "only at her bar");
s.legend.steps.bartender = 2;
ok(L.staffPriceIn(s, "bar-1") === 1, "no staff prices before the finale");

// the data
const giverIds = new Set(Object.keys(L.GIVERS));
ok(L.LOCALS.length === 8 && L.LOCALS.every((g) => giverIds.has(g)) && new Set(L.LOCALS).size === 8, "the Locals list holds the eight givers once each");
ok(new Set(L.ARCS.map((x) => x.giver)).size === L.ARCS.length, "one arc per giver");
for (const arc of L.ARCS) {
  ok(arc.steps.length === L.ARC_STEPS, `${arc.giver}: three steps`);
  for (const [i, st] of arc.steps.entries())
    for (const id of st.quests) {
      const d = def(id);
      ok(!!d, `${arc.giver} step ${i + 1}: quest ${id} exists`);
      ok(d && (d.giver === arc.giver || !!d.coop), `${arc.giver} step ${i + 1}: ${id} is given by them`);
      ok(d && !!d.story === (i === L.ARC_STEPS - 1), `${arc.giver} step ${i + 1}: ${id} is a story quest only if it is the finale`);
    }
  if (arc.favour.kind === "wardrobe") ok(!!L.REWARD_LOOKS[arc.favour.id], `${arc.giver}: the wardrobe favour has a look`);
}
const ADDED = [...L.FINALES, ...L.FINALES_MORE, ...L.STEP_QUESTS];
ok(
  ADDED.every((f) => !L.QUEST_BY_ID.has(f.id)),
  "finale and step quests are not in the quest list until the feature adds them",
);
const n = L.QUESTS.length;
L.addQuests(ADDED);
L.addQuests(ADDED);
ok(L.QUESTS.length === n + ADDED.length && L.QUEST_BY_ID.get("demo_day") === def("demo_day"), "adding the finales twice adds them once");
ok(new Set(ADDED.map((q) => q.id)).size === ADDED.length, "quest ids are unique");
ok(L.ARCS.length === 8 && L.ARCS.every((a) => a.favour.kind === "wardrobe" || a.giver === "bartender"), "all eight givers have an arc, with a favour each");
ok(
  ADDED.every((q) => !q.coop),
  "the new story and step quests need no friends",
);

// the Locals list
s = fresh({ happy_hour: 1 });
const html = L.localsHtml(s);
ok(html.includes("Day-tripper · standing 1 · Regular at 3"), "the list shows the title, standing and the next title");
ok((html.match(/class="rw/g) ?? []).length === 8, "the list has a row per giver");
ok(html.includes("●○○") && html.includes("○○○"), "pips show each arc's steps");

// the second pair of arcs
s = fresh({ lonkero: 1, avanto: 1, ski_pole: 1, lost_boot: 1 });
ok(L.stepOf(s, "teemu") === 2 && L.stepOf(s, "reception") === 2, "Teemu's and Sanna's earlier quests are credited in order");
ok(L.standingOf(s) >= L.REGULAR_STANDING, "four steps make a Regular");
ok(L.finaleOpen(s, "sauna_night") && L.finaleOpen(s, "hotel_inspection"), "both new finales open for a Regular with two steps done");
s = fresh({ lonkero: 1 });
ok(!L.finaleOpen(s, "sauna_night"), "Sauna night stays closed until step two is done");
s = fresh({ lonkero: 1, carpool: 1 });
ok(L.advance(s, "sauna_night") === null, "Sauna night does not count before the player is a Regular");
for (const g of ["teemu", "reception"]) ok(L.ARC_BY_GIVER.get(g).favour.kind === "wardrobe", `${g}'s favour is a wardrobe item`);

// the last four arcs
s = fresh({ lost_tourist: 1, summit_postcard: 1, carrot: 1, still_life: 1, reindeer: 1, fence_check: 1, safari: 1, test_ride: 1 });
for (const g of ["tourist", "sculptor", "herder", "guide"]) ok(L.stepOf(s, g) === 2, `${g}'s solo steps are credited in order`);
ok(
  L.finaleOpen(s, "farewell_night") && L.finaleOpen(s, "gallery_opening") && L.finaleOpen(s, "poro_parade") && L.finaleOpen(s, "campfire_safari"),
  "all four new finales open for a Regular",
);
for (const id of ["farewell_night", "gallery_opening", "poro_parade", "campfire_safari"]) {
  const a2 = L.advance(s, id);
  ok(a2 && a2.step === 3, `${id} finishes its arc`);
}
ok(L.arcsDoneOf(s) === 4 && L.titleOf(s).id === "local", "four arcs and twelve standing is Local");
s = fresh();
for (const arc of L.ARCS) s.legend = { v: 1, steps: { ...(s.legend?.steps ?? {}), [arc.giver]: 3 } };
ok(L.titleOf(s).name === "Legend of Levi", "every arc done is Legend of Levi");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

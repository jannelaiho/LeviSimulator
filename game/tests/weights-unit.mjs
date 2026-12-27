import { readFileSync } from "node:fs";
import {
  canWeigh,
  excuse,
  excused,
  explain,
  growth,
  heavier,
  limitFor,
  loose,
  measured,
  over,
  table,
  unwatched,
  whatGrew,
  whyBroken,
} from "./helpers/weights.mjs";

let failed = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) failed++;
};

const text = readFileSync(new URL("./weight-limits.json", import.meta.url), "utf8");
const file = "game/tests/weight-limits.json";
const real = JSON.parse(text);
const lines = text.trim().split("\n").slice(1, -1);
ok(
  Object.keys(real).length === lines.length && lines.every((l) => /^ {2}"[^"]+: \w+": \d+,?$/.test(l)),
  "the limits stand one to a line, so raising one is a change of one line",
);
ok(
  Object.keys(real).every((name) => limitFor(name, real[name]) > real[name]),
  "every limit is of a kind that the check knows",
);

const limits = { "phone, slope: draws": 260, "phone, slope: objects": 1000, "whole build: download": 14000 };
const same = { "phone, slope: draws": 260, "phone, slope: objects": 900, "whole build: download": 13000 };
ok(over(limits, same).length === 0 && unwatched(limits, same).length === 0, "a count at its limit passes");
const grown = { ...same, "phone, slope: draws": 261 };
ok(over(limits, grown).join() === "phone, slope: draws", "one draw call more than the limit does not");

const draws = ["phone, slope: draws"];
ok(heavier(draws, grown, same).join() === draws.join(), "it is held against a change that adds the draw call");
ok(heavier(draws, grown, grown).length === 0, "and not against one that leaves main as heavy as it was");
ok(heavier(draws, grown, {}).join() === draws.join(), "a count that main did not give is held against the change");
const objects = ["phone, slope: objects"];
ok(
  heavier(objects, { "phone, slope: objects": 1070 }, { "phone, slope: objects": 1000 }).length === 0 &&
    heavier(objects, { "phone, slope: objects": 1090 }, { "phone, slope: objects": 1000 }).length === 1,
  "new objects may differ by a twelfth between two equal runs, and no more",
);
const driving = ["phone, driving: draws"];
ok(
  heavier(driving, { "phone, driving: draws": 430 }, { "phone, driving: draws": 428 }).length === 0 &&
    heavier(driving, { "phone, driving: draws": 440 }, { "phone, driving: draws": 428 }).length === 1 &&
    heavier(draws, { "phone, slope: draws": 430 }, { "phone, slope: draws": 428 }).length === 1,
  "a drive may differ by a few draw calls, and a scene where the player stands still may not",
);

ok(
  unwatched(limits, { ...same, "phone, bar: draws": 9 }).length === 1 && unwatched(limits, { "phone, slope: draws": 260 }).length === 2,
  "a count without a limit and a limit without a count are both told",
);
let unknown = "";
try {
  limitFor("phone, slope: seconds", 3);
} catch (e) {
  unknown = e.message;
}
ok(/seconds/.test(unknown), "a kind of count that nobody defined stops the check");

ok(limitFor("phone, bar: draws", 17) === 22, "a small count keeps room for a few more");
ok(limitFor("phone, slope: triangles", 1_448_436) === 1_540_000, "a large limit is a round number above the count and its room");
ok(
  loose(limits, same).length === 0 && loose(limits, { ...same, "phone, slope: draws": 200 }).join() === '"phone, slope: draws": 212,',
  "a limit far above its count is named, with the line that lowers it",
);
const limitText = `${JSON.stringify(limits, null, 2)}\n`;
const told = explain("phone, slope: draws", { limits, counts: { ...same, "phone, slope: draws": 300 }, main: same, text: limitText, file });
ok(/^phone, slope: 300 draw calls a frame, the limit is 260, on main 260\n/.test(told), "the message says what grew, how much and from what");
ok(told.includes(`line 2 of ${file} becomes  "phone, slope: draws": 318,`), "and gives the one line that would allow it");
ok(
  measured("phone, slope: draws", { limits, counts: grown, main: grown }) === "phone, slope: 261 draw calls a frame, the limit is 260, on main 261",
  "a count that main is over as well fits on one line of the summary",
);
const visit = "phone, first visit: download";
const step = { limits: { [visit]: 5180 }, counts: { [visit]: 5182 }, main: { [visit]: 5175 } };
ok(over(step.limits, step.counts).join() === visit && heavier([visit], step.counts, step.main).length === 0, "a tiny step over the limit does not fail");
ok(
  excuse(visit, step) === "main is within this limit and this change is 2 over it, too small a step to fail" &&
    excused(visit, step) === "phone, first visit: 5,182 KB downloaded, the limit is 5,180, on main 5,175, crossed by this change",
  "but the change is named as the cause, not main",
);
ok(/^main is within/.test(excuse(visit, { ...step, main: { [visit]: 5180 } })), "also when main stood exactly at the limit");
const mainOver = { ...step, main: { [visit]: 5181 } };
ok(
  excuse(visit, mainOver) === "main is over this limit already, not this change" && excused(visit, mainOver) === measured(visit, mainOver),
  "main is named only when it was over the limit itself",
);
ok(table(limits, same).split("\n").length === 4 && /slope: draws +260 +260 +100%/.test(table(limits, same)), "every count is listed with its limit");

ok(
  [
    "game/src/npc/index.ts",
    "places/levi/loot.json",
    "game/public/world/terrain.webp",
    "game/index.html",
    "game/vite.config.ts",
    "game/package-lock.json",
    file,
  ].every(canWeigh),
  "code, place data, pictures, packages, the build and the limits are weighed",
);
ok(
  whyBroken({ errors: ["no texture", "no texture", "lost\n  context"], late: "phone: not done after 240 s" }) ===
    "phone: not done after 240 s; the game threw errors, so it cannot be weighed: no texture; lost context",
  "a count that ran out of time tells the errors of the page seen before it",
);
ok(whyBroken({ errors: [], late: "phone: not done after 240 s" }) === "phone: not done after 240 s", "and only the time when there were none");
ok(whyBroken({ errors: [], late: false }) === "", "a count that broke for another reason keeps its own message");
const runs = (...each) => each.map((run) => new Map(Object.entries(run)));
const before = runs({ walk: 10, ski: 5, gone: 9 }, { walk: 12, ski: 5, gone: 9 });
const after = runs({ walk: 12, ski: 9, fresh: 1 }, { walk: 14, ski: 7, fresh: 2 });
const more = whatGrew(before, after);
ok(
  more.map((g) => `${g.name} ${g.before} ${g.after} ${g.more}`).join() === "ski 5 8 3,walk 11 13 2,fresh 0 1.5 1.5",
  "functions are compared by name over the mean of the runs, most added first, and one that shrank or went is left out",
);
ok(more.map((g) => g.steady).join() === "true,false,true", "a growth is steady only when every run after is above every run before");
ok(whatGrew(before, after, 1).length === 1 && whatGrew(before, before).length === 0, "only as many as asked for, and none between equal builds");
const compared = growth("computer, square", before, after, "v1.0.285");
ok(compared.startsWith("computer, square, KB of new objects a frame: 24 to 26 in v1.0.285, 22 to 23 now\n"), "the totals of both builds come first");
ok(/\n +5\.0 +8\.0 +\+3\.0 +ski\n +11\.0 +13\.0 +\+2\.0 +\? +walk\n/.test(compared), "then a line for each function, unsure ones marked");
ok(growth("phone, bar", before, before, "main").endsWith("no function makes more"), "equal builds say so");

const imported = (path) => [...readFileSync(new URL(path, import.meta.url), "utf8").matchAll(/from "(\.\.?\/[^"]*helpers\/[^"]+)"/g)].map((m) => m[1]);
ok(
  ["packed", "weights", "gpuHeld", "seededTrip", "shaderWatch", "venueStop"].every((name) =>
    imported("./e2e/weight.mjs").some(
      (from) => from.endsWith(`/${name}.mjs`) && canWeigh(from.startsWith("..") ? `game/tests/helpers/${name}.mjs` : `game/tests/e2e/helpers/${name}.mjs`),
    ),
  ),
  "and so are the scripts that do the counting",
);
ok(
  imported("./e2e/lib.mjs").includes("./helpers/holdDraws.mjs") && canWeigh("game/tests/e2e/helpers/holdDraws.mjs"),
  "and the one that decides which frames are drawn, which they get through lib.mjs",
);
ok(
  !["game/worker/room.ts", "game/public/privacy.html", "game/src/art/README.md", "game/tests/bus-unit.mjs", "tools/pr.sh", "places/test/place.json"].some(
    canWeigh,
  ),
  "the server, documents, tests and tools are not",
);

console.log(failed ? `${failed} checks failed` : "all checks passed");
process.exit(failed ? 1 : 0);

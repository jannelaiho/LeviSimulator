import { build } from "esbuild";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";

const out = await build({
  stdin: {
    contents: `export * from "./src/dayrun/plan.ts"; export * from "./src/dayrun/proto.ts"; export * from "./worker/dayrunDb.ts";
      export { buildRoutes } from "./src/race/routes.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const D = M.FIRST_DAY;
ok(M.planOf(D).no === 1 && M.planOf(D + 40).no === 41, "runs are numbered from the first day");
ok(M.planOf(D - 3).no === 1 && !!M.planOf(D - 3).id, "a day before the first still has a run");
const fortnight = Array.from({ length: 14 }, (_, i) => M.planOf(D + 100 + i).id);
ok(new Set(fortnight).size === 14, "no course comes twice in two weeks");
ok(M.planOf(D + 1).id !== M.planOf(D + 15).id, "a weekday does not get the same course every other week");
ok(M.planOf(D, []) === null, "a place with no courses has no run of the day");

const world = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url)));
const known = new Set([...world.pistes.map((p) => p.id), ...M.buildRoutes(world.roads).map((c) => c.id)]);
ok(
  M.COURSES.every((c) => known.has(c.id)),
  "every course is a real piste or path",
);
ok(
  M.COURSES.every((c) => M.RULE_TEXT[c.rule] && (!M.isSled(c) || c.rule === "time")),
  "every course has a rule its ride can follow",
);

const t = new M.Tally();
t.reset(7);
t.step(0.5, 7, true, 0);
t.step(0.5, 8, false, 0.2);
t.step(0.5, 8, false, 0.6);
ok(t.delta("falls") === 5 && t.delta("glide") === 0.5 && t.delta("air") === -1 && t.delta("time") === 0, "only this run's falls, braking and air count");
ok(M.scoreOf(60, 5) === 65 && M.scoreOf(60, -200) === 30, "air time can at most halve the time");
ok(M.plausibleScore("air", 60, 30) && !M.plausibleScore("air", 60, 20), "the server takes a halved time in the air run only");
ok(!M.plausibleScore("falls", 60, 50) && M.plausibleScore("falls", 60, 75) && !M.plausibleScore("time", 60, NaN), "other rules only add time");

ok(M.standing(1, 1) === "first one down today" && M.standing(1, 5) === "fastest of 5 today", "the first and the fastest are told so");
ok(M.standing(2, 3) === "2nd of 3 today" && M.standing(12, 12) === "12th of 12 today", "a small or last place is a plain place");
ok(M.standing(4, 11) === "better than 70 % today" && M.standing(0, 4) === "", "a crowd gives a percentage");
ok(M.shareText(M.planOf(D), "1:02.3", "", "2nd of 3 today", "https://x").split("\n").length === 3, "the result is three short lines");

const db = new DatabaseSync(":memory:");
const exec = (q, ...a) => db.prepare(q).all(...a);
M.migrateDayRuns(exec);
M.migrateDayRuns(exec);
const put = (who, score, over = {}) => M.putDayRun(exec, { day: D, id: "a", who, nick: who, score, time: score, run: `r-${who}`, ts: score, ...over });
ok(put("ann", 60) && !put("ann", 40), "only the first run counts");
put("bob", 50);
put("cid", 70);
const seen = M.readDay(exec, D, "a", "ann", true);
ok(seen.n === 3 && seen.me.place === 2 && seen.me.score === 60, "the player's own place is found");
ok(seen.rows.map((r) => r[1]).join() === "bob,ann,cid" && seen.rows[1][3] === 1, "the table runs from the fastest");
ok(seen.ghosts.map((g) => g[0]).join() === "bob,cid", "the player's own run is not a ghost");
ok(M.readDay(exec, D, "a", "", false).me === null && M.readDay(exec, D, "b", "ann", false).n === 0, "another course of the same day is its own table");
for (let i = 0; i < 40; i++) put(`p${i}`, 100 + i, { ts: 1000 + i });
const kept = exec("SELECT who FROM dayruns WHERE run IS NOT NULL").map((r) => r.who);
ok(
  kept.length <= M.DAY_RUNS_FAST + M.DAY_RUNS_NEW && kept.includes("bob") && kept.includes("p39"),
  "only the fastest and the newest runs are kept to race against",
);
ok(M.readDay(exec, D, "a", "", true).ghosts.length === M.DAY_GHOSTS && M.readDay(exec, D, "a", "", true).n === 43, "a few ghosts, everybody's time");
put("late", 10, { day: D + 20 });
ok(M.readDay(exec, D, "a", "", false).n === 0, "old days are dropped");
ok(M.dayOpen(D, D) && M.dayOpen(D - 1, D) && !M.dayOpen(D + 1, D) && !M.dayOpen("x", D) && !M.dayOpen(NaN, D), "today and yesterday are open");
process.exit(bad ? 1 : 0);

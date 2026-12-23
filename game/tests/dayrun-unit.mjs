import { build } from "./helpers/build.mjs";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export * from "./src/dayrun/plan.ts"; export * from "./src/dayrun/proto.ts"; export * from "./worker/dayrunDb.ts";
      export * from "./src/dayrun/store.ts"; export { renderCard } from "./src/dayrun/card.ts";
      export { buildRoutes } from "./src/race/routes.ts"; export { packRun } from "./src/ghost/proto.ts"; export { dayOf, ServerWall } from "./src/daily/clock.ts";
      export { Scores } from "./worker/scores.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  plugins: [
    {
      name: "cloudflare",
      setup(b) {
        b.onResolve({ filter: /^cloudflare:workers$/ }, (a) => ({ path: a.path, namespace: "cf" }));
        b.onLoad({ filter: /.*/, namespace: "cf" }, () => ({
          contents: "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
        }));
      },
    },
  ],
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
const fortnight = Array.from({ length: 14 }, (_, i) => M.planOf(D + 100 + i).id);
ok(new Set(fortnight).size === 14, "no course comes twice in two weeks");
ok(M.planOf(D + 1).id !== M.planOf(D + 15).id, "a weekday does not get the same course every other week");
ok(M.planOf(D, []) === null, "a place with no courses has no run of the day");

const world = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url)));
const lengthOf = (pts) => pts.reduce((sum, p, i) => sum + (i ? Math.hypot(p[0] - pts[i - 1][0], p[1] - pts[i - 1][1]) : 0), 0);
const metres = new Map([...world.pistes.map((p) => [p.id, lengthOf(p.points)]), ...M.buildRoutes(world.roads).map((c) => [c.id, c.len])]);
ok(
  M.COURSES.every((c) => Math.abs(metres.get(c.id) - c.m) < 5),
  "every course is a real piste or path of the length it says",
);
ok(
  M.COURSES.every((c) => M.RULE_TEXT[c.rule] && (!M.isSled(c) || c.rule === "time")),
  "every course has a rule its ride can follow",
);

const ride = (over) => ({ mode: "ski", grounded: true, plough: false, airTime: 0, speed: 10, ...over });
const t = new M.Tally();
t.reset(7);
t.step(0.5, 7, ride({ plough: true }), false);
t.step(0.5, 8, ride({ grounded: false, airTime: 0.2 }), false);
t.step(0.5, 8, ride({ grounded: false, airTime: 0.6 }), false);
ok(t.delta("falls") === 5 && t.delta("glide") === 0.5 && t.delta("air") === -1 && t.delta("time") === 0, "only this run's falls, braking and air count");
t.step(5, 8, ride({ mode: "crashed", grounded: false, airTime: 1 }), false);
t.step(5, 8, ride({ airTime: 1 }), false);
ok(t.air === 0.5, "lying in the snow after a jump is not flying");
t.step(0.5, 8, ride(), true);
ok(t.braked === 1, "a skid stop is braking too");
ok(M.scoreOf(60, 5) === 65 && M.scoreOf(60, -200) === 30, "air time can at most halve the time");
ok(M.plausibleScore("air", 60, 30) && !M.plausibleScore("air", 60, 20), "the server takes a halved time in the air run only");
ok(!M.plausibleScore("falls", 60, 50) && M.plausibleScore("falls", 60, 75) && !M.plausibleScore("time", 60, NaN), "other rules only add time");
ok(
  Object.keys(M.RULE_TEXT).every((r) => [-1e4, 1e4].every((d) => (r !== "air" && d < 0) || M.plausibleScore(r, 60, M.scoreOf(60, d)))),
  "the server takes the most a run can cost or save",
);

ok(M.standing(1, 1) === "first one down today" && M.standing(1, 5) === "fastest of 5 today", "the first and the fastest are told so");
ok(M.standing(2, 3) === "2nd of 3 today" && M.standing(12, 12) === "12th of 12 today", "a small or last place is a plain place");
ok(M.standing(4, 11) === "better than 70 % today" && M.standing(0, 4) === "", "a crowd gives a percentage");
const text = M.shareText(M.planOf(D), "1:02.3", "", "2nd of 3 today", "https://x");
ok(/Run of the day 1\n.*1:02\.3 · 2nd of 3 today\nhttps:\/\/x$/.test(text), "the result to send has the time, the place and the link");

const cardOf = (over) =>
  M.renderCard({
    plan: M.planOf(D),
    course: "Piste 1",
    score: 70,
    note: "",
    standing: "",
    rows: [[1, "<b>x", 50, 0]],
    place: 7,
    nick: "me",
    tomorrow: "",
    ...over,
  });
ok(cardOf({}).includes("&lt;b&gt;x") && /class="me"><span>7</.test(cardOf({})), "the card shows an own place below the top and escapes names");
ok(
  cardOf({
    rows: [
      [1, "a", 50, 0],
      [2, "me", 70, 1],
    ],
    place: 2,
  }).split('class="me"').length === 2,
  "an own place in the top is shown once",
);

const db = new DatabaseSync(":memory:");
const exec = (q, ...a) => db.prepare(q).all(...a);
M.migrateDayRuns(exec);
M.migrateDayRuns(exec);
const put = (who, score, over = {}) => M.putDayRun(exec, { day: D, id: "a", who, nick: who, score, time: score, run: `r-${who}`, ts: score, ...over });
ok(put("ann", 60) === "new" && put("ann", 40) === "had", "only the first run counts");
put("bob", 50);
put("cid", 70);
const seen = M.readDay(exec, D, "a", "ann", true);
ok(seen.n === 3 && seen.me.place === 2 && seen.me.score === 60, "the player's own place is found");
ok(seen.rows.map((r) => r[1]).join() === "bob,ann,cid" && seen.rows[1][3] === 1, "the table runs from the fastest");
ok(seen.ghosts.map((g) => g[0]).join() === "bob,cid", "the player's own run is not a ghost");
ok(M.readDay(exec, D, "a", "", false).me === null && M.readDay(exec, D, "b", "ann", false).n === 0, "another course of the same day is its own table");
for (let i = 0; i < 40; i++) put(`p${i}`, 100 + i, { ts: 1000 + i });
put("tie", 50, { ts: 9999 });
ok(M.readDay(exec, D, "a", "tie", false).me.place === 2 && M.readDay(exec, D, "a", "", false).rows[1][1] === "tie", "of two equal times the earlier is ahead");
exec("DELETE FROM dayruns WHERE who = 'tie'");
const kept = exec("SELECT who FROM dayruns WHERE run IS NOT NULL").map((r) => r.who);
ok(
  kept.length <= M.DAY_RUNS_FAST + M.DAY_RUNS_NEW && kept.includes("bob") && kept.includes("p39"),
  "only the fastest and the newest runs are kept to race against",
);
ok(M.readDay(exec, D, "a", "", true).ghosts.length === M.DAY_GHOSTS && M.readDay(exec, D, "a", "", true).n === 43, "a few ghosts, everybody's time");
put("next", 10, { day: D + 1 });
ok(M.readDay(exec, D, "a", "", false).n === 43, "the first run of a new day leaves yesterday's table");
put("late", 10, { day: D + 20 });
ok(M.readDay(exec, D, "a", "", false).n === 0, "old days are dropped");
ok(M.dayOpen(D, D) && M.dayOpen(D - 1, D) && !M.dayOpen(D + 1, D) && !M.dayOpen("x", D) && !M.dayOpen(NaN, D), "today and yesterday are open");
const mine = { who: "w", day: D, id: "a", score: 60, note: "no falls", unsent: { time: 60, run: "r" } };
const reply = (score) => ({ status: 200, day: D, id: "a", n: 2, me: { place: 1, score }, rows: [], ghosts: [] });
const kept1 = (r) => M.settle(mine, r);
ok(kept1(null).retry === "later" && kept1(null).mine.unsent && kept1({ status: 429 }).mine.unsent, "a run that could not be sent is kept and tried again");
ok(kept1({ status: 200, error: "odd" }).mine.unsent, "an answer that cannot be read does not count as sent");
ok(kept1({ status: 404 }).retry === "never" && kept1({ status: 404 }).mine.unsent, "a server without the run of the day is not asked again and again");
const no = kept1({ status: 400, error: "No." });
ok(no.retry === "no" && no.mine.refused === "No." && !no.mine.unsent, "a refused run says so and is not sent again");
ok(!kept1(reply(60)).mine.unsent && kept1(reply(60)).mine.note === "no falls", "a sent run keeps its note");
ok(kept1(reply(55)).mine.score === 55 && kept1(reply(55)).mine.note === "", "the first run the server has replaces a second one");
const disk = new Map();
globalThis.localStorage = { getItem: (k) => disk.get(k) ?? null, setItem: (k, v) => disk.set(k, v) };
const one = new M.DayStore();
const two = new M.DayStore();
one.put(mine);
two.put({ ...mine, who: "v", day: D + 1 });
const later = new M.DayStore();
ok(later.of("w", D) && later.of("v", D + 1) && later.unsent(D + 1).who === "w", "another tab, character or day does not erase an unsent run");

const tab = new M.DayStore();
ok(!tab.putFirst({ ...mine, score: 20 }) && tab.of("w", D).score === 60, "a second run of the day does not replace the first one");
const other = new M.DayStore();
other.put({ ...mine, who: "x", score: 50 });
ok(
  !tab.of("x", D) && !tab.putFirst({ ...mine, who: "x", score: 20 }) && tab.of("x", D).score === 50,
  "nor does one from a tab that has not heard of the first",
);
other.put({ ...mine, who: "y" });
tab.sync();
ok(tab.of("y", D), "a tab can catch up with a run from another tab");
ok(tab.putFirst({ ...mine, who: "z" }) && new M.DayStore().of("z", D), "a first run is saved");
disk.clear();
const early = new M.DayStore();
early.put({ ...mine, day: D + 1 });
ok(
  early.unsent(D) === null && early.unsent(D + 1) && early.unsent(D + 2) && early.unsent(D + 3) === null,
  "a run dated tomorrow by a fast clock waits for its day",
);

ok(M.nextLine(D, D) === `Tomorrow: ${M.planOf(D + 1).title}.`, "before midnight the card names tomorrow's run");
ok(M.nextLine(D, D + 1) === `Today: ${M.planOf(D + 1).title}.`, "a run finished after midnight names the one that has just opened");
ok(M.nextLine(D + 2, D + 2).endsWith(", on a kick sled."), "a kick sled day says so");
ok(
  M.standing(1, 5, "yesterday") === "fastest of 5 yesterday" && M.standing(4, 11, "yesterday") === "better than 70 % yesterday",
  "yesterday's place is not called today's",
);
ok(early.putFirst({ ...mine, day: D + 1, id: "b" }), "a course changed by an update can be run on the same day");

const HOUR = 3_600_000;
const wall = new M.ServerWall();
ok(wall.at(5) === 5, "before the server is heard the device's own clock is used");
wall.heard(100 * HOUR, 101 * HOUR);
ok(wall.at(102 * HOUR) === 101 * HOUR, "a fast device clock is set right, also with no connection");
ok(wall.at(149 * HOUR) === 148 * HOUR, "time asleep counts");
wall.heard(148 * HOUR - 400, 149 * HOUR);
ok(Math.abs(wall.at(149 * HOUR) - 148 * HOUR) < 10, "a late message hardly moves the clock");

const today = M.dayOf(Date.now());
const course = M.COURSES.find((c) => c.rule === "time");
const file = new DatabaseSync(":memory:");
const sql = {
  exec(q, ...a) {
    const rows = file.prepare(q).all(...a);
    return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() };
  },
};
const scores = new M.Scores({ storage: { sql } }, { FEED_DEBUG: "1" });
let device = 0;
const steps = Math.ceil(course.m / 5);
const line = (step = 5) => M.packRun({ time: 0, d: Array.from({ length: steps + 1 }, (_, i) => [0, i * step, 0, Math.min(course.m, i * 5), 0, 0]).flat() });
const took = steps / 4;
const post = async (over = {}, key = String(++device)) => {
  const body = { d: today, k: course.id, t: took, v: took, r: line(), nick: "Aino", ...over };
  const headers = { "x-score-key": key.padStart(32, "0"), "content-type": "application/json" };
  const res = await scores.fetch(new Request("https://x/api/scores/dayrun?c=abcdef123456", { method: "POST", headers, body: JSON.stringify(body) }));
  return { status: res.status, ...(await res.json()) };
};
const first = await post({}, "77");
const again = await post({ v: took + 5 }, "77");
ok(
  first.status === 200 && first.me.place === 1 && again.status === 200 && again.me.score === first.me.score,
  `a repeat keeps the first run ${first.error ?? ""}`,
);
ok((await post({ d: today - 1 })).status === 200 && (await post({ d: today + 1 })).status === 400, "yesterday is still taken, tomorrow is not");
ok(
  (await post({ k: "nowhere" })).status === 400 && (await post({ v: took - 5 })).status === 400 && (await post({ r: "junk" })).status === 400,
  "bad courses, scores and runs are refused",
);
ok((await post({ r: line(0) })).status === 400, "a run that stood still is refused");
process.exit(bad ? 1 : 0);

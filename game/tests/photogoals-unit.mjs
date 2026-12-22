import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/photogoals/rules.ts"; export { AchEngine } from "./src/achievements/engine.ts"; export { ACHIEVEMENTS } from "./src/achievements/catalogue.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
});
installStorageStub();
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { momentsOf, MATE_RANGE, BEAR_RANGE, ACHIEVEMENTS } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const base = { indoors: false, aurora: 0, wxKind: null, wxK: 0, matesInFrame: [] };
const m = (o) => momentsOf({ ...base, ...o }).join(",");

ok(m({}) === "", "a plain shot catches nothing");
ok(m({ aurora: 0.5 }) === "aurora", "visible aurora counts");
ok(m({ aurora: 0.2 }) === "", "a faint glow does not");
ok(m({ wxKind: "blizzard", wxK: 0.6 }) === "storm", "a blizzard counts");
ok(m({ wxKind: "blizzard", wxK: 0.1 }) === "", "a blizzard just starting does not");
ok(m({ wxKind: "bluebird", wxK: 0.6 }) === "bluebird", "a bluebird day counts");
ok(m({ wxKind: "cold", wxK: 0.9 }) === "", "other weather does not");
ok(m({ matesInFrame: [MATE_RANGE + 1] }) === "", "a friend too far away does not count");
ok(m({ matesInFrame: [40, 6] }) === "mate", "a friend close enough counts once");
ok(m({ indoors: true, aurora: 1, wxKind: "blizzard", wxK: 1, matesInFrame: [3] }) === "mate", "indoors only a friend counts, not the sky");
ok(m({ aurora: 0.9, wxKind: "blizzard", wxK: 0.9, matesInFrame: [2] }) === "aurora,storm,mate", "several moments in one shot");

const ids = ["fg_aurora", "fg_storm", "fg_bluebird", "fg_mates", "fg_moments"];
ok(
  ids.every((id) => ACHIEVEMENTS.some((a) => a.id === id)),
  "the photo-goal achievements exist",
);

const { AchEngine } = M;
const fresh = () => ({ v: 1, m: {}, s: {}, got: {}, at: {}, owed: [], looks: [], init: true, pts: 0, sent: 0 });
const e = new AchEngine(fresh(), { skill: 1 });
e.feedStat({ k: "post", day: "2026-12-12", subject: null, moments: ["aurora", "mate"] });
ok(e.val("fg_aurora") === 1 && e.val("fg_mates") === 1, "an aurora shot with a friend feeds both goals");
const d = new AchEngine(fresh(), { skill: 1 }, { keys: new Set(["fg_mate"]), stamp: "daily" });
d.feedStat({ k: "post", day: "2026-12-12", subject: null, moments: ["mate"] });
ok(d.val("fg_mate") === 1, "the daily engine counts a friend shot");
ok(e.val("fg_moments") === 2, "the album counts distinct moments");
e.feedStat({ k: "post", day: "2026-12-12", subject: null, moments: ["mate"] });
ok(e.val("fg_mates") === 2 && e.val("fg_moments") === 2, "a second friend shot counts as a photo but not a new moment");
e.feedStat({ k: "post", day: "2026-12-12", subject: null, moments: ["Bad Name!", "x"] });
ok(e.val("fg_moments") === 2, "malformed moment names are ignored");

ok(m({ bearsInFrame: [BEAR_RANGE - 1] }) === "bear", "a bear close enough counts");
ok(m({ bearsInFrame: [BEAR_RANGE + 1] }) === "", "a distant bear does not");
ok(m({ indoors: true, bearsInFrame: [10] }) === "bear", "a bear through the window still counts");
const b = new AchEngine(fresh(), { skill: 1 });
b.feedStat({ k: "post", day: "2026-12-12", subject: null, moments: ["bear"] });
ok(b.val("fg_bear") === 1 && b.val("fg_moments") === 1, "a bear shot feeds its goal and the album");

const soon = new AchEngine(fresh(), { skill: 1 });
soon.feedStat({ k: "post", day: "2026-12-12", counts: true, subject: null, moments: ["mate"] });
soon.feedStat({ k: "post", day: "2026-12-12", counts: false, subject: "reindeer", moments: ["mate", "bear"] });
ok(soon.val("fg_posts") === 1 && soon.val("fg_mates") === 1, "a post too soon after another adds nothing to the totals");
ok(soon.val("fg_bear") === 1 && soon.val("fg_deer") === 1 && soon.val("fg_moments") === 2, "a rare sight in a post too soon after another is not lost");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

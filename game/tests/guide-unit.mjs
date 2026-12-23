import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const root = new URL("..", import.meta.url).pathname;
const dir = mkdtempSync(join(tmpdir(), "levi-guide-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export { ENTRIES, GROUPS, atMark, atNight } from "./src/guide/catalogue.ts";`,
      `export { tipTurn, tipBeats, TipPace } from "./src/guide/tipRules.ts";`,
      `export { touchText, namesKey } from "./src/ui/touchTexts.ts";`,
      `export { ACH_BY_ID } from "./src/achievements/catalogue.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
installStorageStub();
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const features = JSON.parse(readFileSync(`${root}public/world/features.json`, "utf8"));
const square = [-1460, -1770];
const asked = new Set();
const ctx = (over = {}) => ({
  s: g.newState(),
  world: { features, stats: { square } },
  hour: 12,
  ice: { x: 5, z: 6 },
  lessons: () => [
    { x: 700, z: 2500 },
    { x: -1000, z: -1600 },
  ],
  helipad: () => ({ x: 1, z: 2 }),
  cabins: () => [],
  hut: () => ({ x: 3, z: 4 }),
  dayRun: () => null,
  downhillM: () => 0,
  ach: (id) => (asked.add(id), false),
  ...over,
});
const row = (id) => g.ENTRIES.find((e) => e.id === id);

const ids = g.ENTRIES.map((e) => e.id);
ok(new Set(ids).size === ids.length, "every row has its own id");
ok(
  g.ENTRIES.every((e) => g.GROUPS.some((q) => q.id === e.group)),
  "every row is in a group",
);

for (const id of ["dayrun", "race", "lesson", "net", "heli", "fort", "delivery", "cabin", "hut"]) {
  const e = row(id);
  ok(!!e, `${id} is in the guide`);
  if (!e) continue;
  const left = [e.how, e.pitch].map((t) => g.touchText(t)).filter(g.namesKey);
  ok(!left.length, `  and names no keyboard key on a touch screen${left.length ? `: ${left}` : ""}`);
  if (e.done) ok(e.done(ctx()) === false, "  and is not done by a new player");
}
ok(
  [...asked].every((id) => g.ACH_BY_ID.has(id)),
  `the achievements that count as done exist (${[...asked].join(", ")})`,
);

const near = row("lesson").at(ctx());
ok(near.x === -1000, "the ski class points at the board nearest the square");
ok(row("lesson").at(ctx({ lessons: () => [] })) === null, "and nowhere when there is no board");
ok(row("lesson").open(ctx({ hour: 10 })) && !row("lesson").open(ctx({ hour: 22 })), "the ski school closes for the night");
const board = row("delivery").at(ctx());
ok(!!board && Math.hypot(board.x - square[0], board.z - square[1]) < 300, "the delivery board is one of the real ones near the square");

const run = { x: 3, z: 4, result: "" };
ok(row("dayrun").at(ctx({ dayRun: () => run })) === run && row("dayrun").daily, "the run of the day points at today's start and stays off the cached map list");
ok(row("dayrun").done(ctx({ dayRun: () => ({ ...run, result: "1:02.3" }) })), "and is done once today's try is in");

const venues = (over) => ctx({ live: () => true, places: { karaoke: { door: [1, 2], name: "Bar" }, arena: { door: [3, 4] } }, ...over });
const night = g.ENTRIES.filter((e) => e.night);
ok(night.map((e) => e.id).join() === "tour.aurora,karaoke,club,gig", "four things are pointed out at night");
const openAt = (hour) => night.filter((e) => e.open(venues({ hour, live: (k) => (k === "karaoke" ? hour >= 19 && hour < 22.5 : hour >= 21 || hour < 2) })));
for (const hour of [19.5, 22, 1, 3, 5]) ok(openAt(hour).length > 0, `one of them is open at ${hour}`);
ok(
  openAt(22).every((e) => e.tip(venues({ hour: 22 }), "200 m north").includes("200 m north")),
  "each has a tip that says how far it is",
);
ok(g.tipTurn(true, true, 240, 1) === "night" && g.tipTurn(true, true, 600, 1) === "any", "a newcomer's next night tip comes after four minutes");
ok(g.tipTurn(false, true, 599, 1) === "none" && g.tipTurn(true, false, 599, 1) === "none", "others, and a newcomer by day, wait ten");
ok(g.tipTurn(false, true, 600, 3) === "none" && g.tipTurn(true, true, 600, 6) === "none", "there is an end to the tips");
const [far, close] = [
  { night: true, d: 900 },
  { night: false, d: 50 },
];
ok(
  g.tipBeats(far, close) && !g.tipBeats(close, far) && g.tipBeats({ night: true, d: 100 }, far),
  "a night tip beats a nearer other one, then the nearest wins",
);
{
  const pace = new g.TipPace();
  const [fresh, old] = [{}, {}];
  pace.play(fresh, 5);
  pace.arriving();
  pace.play(fresh, 60);
  pace.tipped();
  pace.play(fresh, 240);
  ok(pace.turn(true) === "night", "a new character's nights get quick tips");
  pace.play(old, 5);
  ok(pace.turn(true) === "none", "an old character picked next starts its own two minutes");
  pace.play(old, 120);
  ok(pace.turn(true) === "any", "then hears its first tip");
  pace.tipped();
  pace.play(old, 240);
  ok(pace.turn(true) === "none", "and waits ten minutes, not four, for the next");
}
ok(g.atNight(23) && g.atNight(3) && !g.atNight(12), "night is the evening and the small hours");

const c = ctx();
ok(/net to borrow/.test(row("net").tip(c, "1 km north")), "a player without a net hears of it");
c.s.fishnet = { set: 20_000, lifted: 0 };
ok(row("net").tip(c, "1 km north") === null, "one whose net is in the water does not");
c.s.fishnet = { set: null, lifted: 1 };
ok(!row("ski").done(ctx({ downhillM: () => 60 })), "a few metres by the hut are not a day on the slopes");
ok(row("ski").done(ctx({ downhillM: () => 1600 })), "one run down the fell counts as downhill skiing");
ok(row("net").done(c), "a lifted net counts");
ok(row("cabin").done(ctx({ ach: (id) => id === "cabin" })), "a bought cabin counts");

const jonna = { x: 0, z: 0, reach: 3 };
const beside = { x: 8, z: 0 };
ok(g.atMark({ x: 0, z: 0 }, beside, false) && !g.atMark(jonna, beside, false), "a place counts as reached from further off than a person");
ok(!g.atMark(jonna, { x: 1, z: 0 }, true) && g.atMark(jonna, { x: 1, z: 0 }, false), "a person out in the open is not reached from inside a house");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

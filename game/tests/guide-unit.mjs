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
      `export { ENTRIES, GROUPS, arrivedText, atMark } from "./src/guide/catalogue.ts";`,
      `export { atNight, tipTurn, tipBeats, TipPace } from "./src/guide/tipRules.ts";`,
      `export { seasonFrame } from "./src/season/index.ts";`,
      `export { pickTonight, minutesLeft } from "./src/guide/evening.ts";`,
      `export { pickWork } from "./src/guide/work.ts";`,
      `export { pickPassing } from "./src/guide/passing.ts";`,
      `export { markTinCast } from "./src/newyeartin/castMark.ts";`,
      `export { WANTED_TIMES, wantedOn } from "./src/pressphoto/rules.ts";`,
      `export { shiftKey } from "./src/sim/crime.ts";`,
      `export { onlyKeyHints } from "./src/ui/touchWords.ts";`,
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
const stored = new Map();
globalThis.localStorage = { getItem: (k) => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v), removeItem: (k) => stored.delete(k) };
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
  crawlBest: () => 0,
  coldNight: () => false,
  weather: () => null,
  ach: (id) => (asked.add(id), false),
  pb: () => false,
  ...over,
});
const row = (id) => g.ENTRIES.find((e) => e.id === id);

const ids = g.ENTRIES.map((e) => e.id);
ok(new Set(ids).size === ids.length, "every row has its own id");
ok(
  g.ENTRIES.every((e) => g.GROUPS.some((q) => q.id === e.group)),
  "every row is in a group",
);

for (const id of ["dayrun", "race", "lesson", "net", "heli", "fort", "delivery", "cabin", "hut", "crawl", "shift", "press", "driveways"]) {
  const e = row(id);
  ok(!!e, `${id} is in the guide`);
  if (!e) continue;
  if (e.done) ok(e.done(ctx()) === false, "  and is not done by a new player");
}
ok(row("press").done({ ...ctx(), s: { ...ctx().s, press: { roll: [], sold: {}, sales: 1 } } }), "selling a picture to the paper counts as done");
const onPage = (e) => [e.pitch, e.where, e.when, e.price, e.how].filter(Boolean);
const keyed = g.ENTRIES.map((e) => g.touchText(e.how ?? "")).filter(g.namesKey);
ok(!keyed.length, `no row names a keyboard key on a touch screen${keyed.length ? `: ${keyed}` : ""}`);
const hidden = g.ENTRIES.filter((e) => g.onlyKeyHints(g.arrivedText(e))).map((e) => e.id);
ok(!hidden.length, `a touch screen shows every arrival message${hidden.length ? `, but not ${hidden}` : ""}`);
const words = (e) =>
  onPage(e)
    .join(" ")
    .split(/\s+/)
    .filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
const wordy = g.ENTRIES.filter((e) => words(e) > 42 || words({ pitch: e.pitch }) > 16).map((e) => `${e.id} ${words(e)}`);
ok(!wordy.length, `every row stays short${wordy.length ? `: ${wordy.join(", ")}` : ""}`);
ok(
  g.ENTRIES.every((e) => !e.where || !e.at),
  "a row with a place of its own leaves the where to the map",
);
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
ok(night.map((e) => e.id).join() === "tour.aurora,crawl,karaoke,club,gig", "five things are pointed out at night");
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
  { passing: false, job: false, night: true, d: 900 },
  { passing: false, job: false, night: false, d: 50 },
];
ok(g.tipBeats(far, close) && !g.tipBeats(close, far) && g.tipBeats({ ...far, d: 100 }, far), "a night tip beats a nearer other one, then the nearest wins");
const work = { passing: false, job: true, night: false, d: 2000 };
ok(g.tipBeats(work, far) && !g.tipBeats(far, work) && g.tipBeats({ ...work, d: 90 }, work), "paid work beats both, the nearest first");
ok(
  g.ENTRIES.filter((e) => e.job)
    .map((e) => e.id)
    .join() === "lesson,press,shift",
  "the three jobs nobody finds are the ones pushed",
);
{
  const drives = [
    { key: "drive:a", x: -1450, z: -1760 },
    { key: "drive:b", x: 900, z: 900 },
    { key: "drive:bare", x: -1460, z: -1770 },
  ];
  const weapons = [
    { w: "shovel", key: "w:a", x: -1455, z: -1750 },
    { w: "shovel", key: "w:b", x: 905, z: 900 },
    { w: "chair", x: -1460, z: -1771 },
  ];
  const on = (day, hour, over = {}) => {
    const s = g.newState();
    s.time = (day - 1) * 1440 + hour * 60;
    s.crime = { taken: {} };
    return ctx({ s, hour, newsStand: () => ({ x: 8, z: 9 }), crime: { driveways: drives, weapons, busk: [] }, ...over });
  };
  const work = (c) => g.pickWork(g.ENTRIES, c, (e) => e.at(c));
  const days = [1, 2, 3, 4, 5].map((d) => work(on(d, 12)).id);
  ok(new Set(days).size === 5, `five days name five jobs (${days.join(", ")})`);
  ok(
    [1, 2, 3, 4, 5].map((d) => work(on(d, 23)).id).every((id) => id && id !== "lesson"),
    "the closed ski school is not named at night",
  );
  ok(row("lesson").work(on(1, 18.5)) && !row("lesson").work(on(1, 20)), "nor when it closes before the player is there");
  ok(!row("lesson").work(on(1, 12, { weather: () => "blizzard" })), "nor in a blizzard");
  ok(
    [1, 2, 3, 4, 5].every((d) => work(on(d, 12, { weather: () => "powder" })).id === "driveways"),
    "after a storm it is the snow, whatever the day",
  );
  ok(row("driveways").work(on(1, 12, { weather: () => "blizzard" })) === null, "but not while the storm lasts");
  ok(row("driveways").at(on(1, 12)).x === -1450, "at the nearest driveway that has a shovel by it");
  const lent = on(1, 12);
  lent.s.crime.taken["w:a"] = lent.s.time + 100;
  ok(row("driveways").at(lent).x === 900, "not where the shovel is gone");
  lent.s.crime.weapon = { id: "shovel", dur: 5 };
  ok(row("driveways").at(lent).x === -1460, "with a shovel in hand, simply the nearest");
  ok(row("driveways").daily, "it moves on, so it is not among the big map's fixed marks");
  const cleared = on(1, 12, { weather: () => "powder" });
  cleared.s.crime.taken["drive:a"] = cleared.s.time + 100;
  ok(work(cleared).x === 900 && row("driveways").done(cleared), "a cleared driveway is passed over for the next");
  cleared.s.crime.taken["drive:b"] = cleared.s.time + 100;
  ok(work(cleared).id !== "driveways", "and with none left it is another job");

  const isDid = (id) => ["delivery"].includes(id);
  ok(
    [1, 2, 3, 4, 5].every((d) => work(on(d, 12, { ach: isDid })).id !== "delivery"),
    "what the player never did comes first",
  );
  const boards = [1, 2, 3].map((d) => row("delivery").work(on(d, 12)));
  ok(new Set(boards.map((b) => b.title)).size === 3 && new Set(boards.map((b) => b.at.x)).size === 3, "each board has its day, at its own door");

  const press = on(2, 12);
  ok(g.WANTED_TIMES === 3 && /triple.*€\d+/.test(row("press").work(press).line), "the paper's picture of the day pays triple");
  press.s.press = { roll: [{ key: g.wantedOn(2), title: "", pay: 9 }], sold: {}, sales: 0 };
  ok(row("press").work(press) === null, "and is not asked for once it is taken");
  press.s.press = { roll: [], sold: {}, sales: 1, wishDay: 2 };
  ok(row("press").work(press) === null, "nor once it is sold");

  const shift = on(1, 12);
  ok(!!row("shift").work(shift), "a bar needs somebody");
  for (const v of features.venues) shift.s.crime.taken[g.shiftKey(v.id)] = shift.s.time + 10;
  ok(row("shift").work(shift) === null, "but not right after a shift there");
  const banned = on(1, 12);
  banned.s.brawl = { bans: Object.fromEntries(features.venues.map((v) => [v.id, banned.s.time + 10])) };
  ok(row("shift").work(banned) === null, "nor in a bar that threw the player out");
  ok(
    g.pickWork([], on(1, 12), () => null) === null &&
      g.pickWork(g.ENTRIES, on(1, 12, { world: { features: { venues: [] }, stats: { square } } }), () => null) === null,
    "no work to be found, no suggestion",
  );
}
{
  const at = (hour, bars = [], over = {}) => {
    const s = g.newState();
    s.time = (hour < 6 ? 2880 : 1440) + hour * 60;
    s.stats.money = 500;
    [s.player.x, s.player.z] = square;
    s.achv = { v: 1, seen: {}, night: { g: 1, bars } };
    return ctx({ s, hour, tourSpot: () => ({ x: 7, z: 8 }), coldPost: () => ({ x: 1, z: 1 }), ...over });
  };
  const crawl = (c) => row("crawl").evening(c)?.n ?? null;
  const been = (n) => features.venues.slice(0, n).map((v) => v.id);
  ok(g.minutesLeft(18) === 720 && g.minutesLeft(3) === 180 && g.minutesLeft(6) === 1440, "a night ends at six");
  ok(crawl(at(18)) === 10 && crawl(at(23.5)) === 6 && crawl(at(3)) === 3 && crawl(at(5)) === null, "the bar crawl asks for what the night has time for");
  ok(crawl(at(2, been(7))) === 10 && crawl(at(20, been(10))) === null, "places already visited count, and ten is the end of it");
  const stale = at(18, been(9));
  stale.s.achv.night.g = 0;
  ok(row("crawl").evening(stale).v === 0, "last night's places do not count");
  const poor = at(18);
  poor.s.stats.money = 5;
  ok(crawl(poor) === null && row("tour.aurora").evening(poor) === null, "nothing that cannot be paid is asked for");
  const spot = (c) => row("crawl").at(c);
  const old = features.venues.find((v) => v.id === "v28");
  const by = (hour, bars, v) => {
    const c = at(hour, bars);
    [c.s.player.x, c.s.player.z] = v.door;
    return c;
  };
  ok(spot(by(20, [], old)).x === old.door[0] && spot(by(20, ["v28"], old)).x !== old.door[0], "the marker goes on to a place not visited tonight");
  const disco = features.venues.find((v) => v.id === "v18");
  ok(spot(by(3, [], disco)).x === disco.door[0] && spot(by(4, [], disco)).x !== disco.door[0], "and to no club after closing time");
  ok(row("cold").evening(at(20)) === null && !!row("cold").evening(at(20, [], { coldNight: () => true })), "the cold hollow only on a still night");
  ok(row("tour.aurora").evening(at(23)) && !row("tour.aurora").evening(at(12)), "the aurora hunt only while it runs");
  const tonight = (c) => g.pickTonight(g.ENTRIES, c, (e) => e.at(c))?.id ?? null;
  const still = { coldNight: () => true };
  const on = (day, over) => {
    const c = at(20, [], over);
    c.s.time += day * 1440;
    return tonight(c);
  };
  const didAll = { crawlBest: () => 10, pb: (b) => b === "town.cold", ach: () => true };
  ok(new Set([on(0, still), on(1, still), on(2, still)]).size === 3, "another thing comes first every night");
  ok(new Set([0, 1, 2].map((d) => on(d, { ...still, ...didAll }))).size === 3, "also when all have been done before");
  const noCold = { crawlBest: () => 10, ach: () => true };
  ok(
    [0, 1, 2].every((d) => on(d, { ...noCold, ...still }) === "cold"),
    "what was never done comes before the rest",
  );
  ok(
    [0, 1, 2].every((d) => ["crawl", "tour.aurora"].includes(on(d, noCold))),
    "but not when it cannot be done tonight",
  );
  ok(tonight(at(23, [], still)) !== null && tonight(at(23, [], still)) === tonight(at(1, [], still)), "midnight does not change the goal");
  ok(tonight(at(17.9)) === null && tonight(at(18)) !== null && tonight(at(12)) === null, "there is no evening goal by day");
  const sledMoney = at(20);
  sledMoney.s.stats.money = 30;
  ok(
    row("tour.aurora").evening(sledMoney) === null && row("tour.aurora").evening(at(20)).line.includes("€35"),
    "the aurora hunt asks what the marked sled costs",
  );
  ok(row("crawl").tip(at(20), "x") && row("crawl").tip(at(12), "x") === null, "the bar crawl is tipped at night only");
  g.seasonFrame(Date.UTC(2026, 11, 24, 10), 1);
  ok(crawl(at(18)) === null && row("crawl").open(at(18)) === false, "no bar crawl on Christmas Eve");
  g.seasonFrame(Date.UTC(2027, 0, 20, 10), 1);
  ok(
    row("shift").done(ctx({ s: { crime: { taken: { "bar:v28": 5 } } } })) && !row("shift").done(ctx({ s: { crime: { taken: { "wallet:1": 5 } } } })),
    "a worked bar shift counts",
  );
}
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
ok(g.tipBeats({ ...close, passing: true, d: 3000 }, work) && !g.tipBeats(work, { ...close, passing: true }), "what is gone in a few days beats even paid work");
{
  const here = (y, m, d, over = {}) => {
    g.seasonFrame(Date.UTC(y, m - 1, d, 10), 1);
    const c = ctx({ ls: (key) => !!localStorage.getItem(key), ...over });
    return g.pickPassing(
      g.ENTRIES.filter((e) => e.on !== false),
      c,
      (e) => e.at(c),
    );
  };
  const tin = here(2026, 12, 27);
  ok(
    tin?.id === "newyeartin" && tin.when === "Until 6 January" && tin.line && Number.isFinite(tin.x),
    "the New Year's tin is named with its place and its last day",
  );
  ok(!here(2026, 12, 26) && here(2027, 1, 6) && !here(2027, 1, 7), "from 27 December to 6 January only");
  ok(row("newyeartin").tip(ctx(), "200 m north").includes("200 m north"), "its tip says how far it is");
  g.seasonFrame(Date.UTC(2026, 11, 30, 10), 1);
  g.markTinCast();
  const promised = { s: { ...ctx().s, promise: { v: 1, winter: 2026, kind: 0, held: 5, state: 1, tries: 1 } } };
  ok(here(2026, 12, 31)?.id === "promises" && here(2027, 1, 3)?.id === "promises", "who has cast tin hears of the promise board instead");
  ok(!here(2026, 12, 31, promised) && !here(2027, 1, 3, promised), "nothing to who has done both, also after the year has changed");
  ok(here(2027, 12, 28), "and again the next winter");
}
ok(row("net").done(c), "a lifted net counts");
ok(row("cabin").done(ctx({ ach: (id) => id === "cabin" })), "a bought cabin counts");

const jonna = { x: 0, z: 0, reach: 3 };
const beside = { x: 8, z: 0 };
ok(g.atMark({ x: 0, z: 0 }, beside, false) && !g.atMark(jonna, beside, false), "a place counts as reached from further off than a person");
ok(!g.atMark(jonna, { x: 1, z: 0 }, true) && g.atMark(jonna, { x: 1, z: 0 }, false), "a person out in the open is not reached from inside a house");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

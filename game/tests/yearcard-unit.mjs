import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: [
      `export * from "./src/yearcard/book.ts";`,
      `export * from "./src/yearcard/lines.ts";`,
      `export { AchEngine, cleanChar, freshChar, METRICS } from "./src/achievements/engine.ts";`,
      `export { seasonAt } from "./src/season/calendar.ts";`,
      `export { renderRecap } from "./src/recap/model.ts";`,
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
installStorageStub();
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const lifts = (n) => Array.from({ length: n }, (_, i) => `lift${i}`);
const of = (m, n = 0) => M.countsOf({ m, s: { lifts: lifts(n) } });
const december = { km_down: 37_420, km_xc: 6_310, crashes: 19, fish: 7, drinks: 12, arrests: 1, "b:ski.speed": 83.2, "b:ski.jump": 24.6 };
const later = { ...december, km_down: 50_000, crashes: 20, "b:ski.speed": 90 };
const turnedShown = (shown, to) => M.turnTo({ y: 2028 === shown ? 2028 : 2026, ends: {}, shown }, to, {}).shown;
const plus = (book, year, m, n) => M.turnTo(book, year, of(m, n));

{
  ok(
    M.KEPT.every((k) => M.METRICS.has(k)),
    `the achievements save every count the card reads: ${M.KEPT.filter((k) => !M.METRICS.has(k)).join(", ") || "all"}`,
  );
  const e = new M.AchEngine(M.freshChar(), { lifts: 27, venues: 40 });
  e.add("km_down", 1200);
  e.put("lifts", "a");
  e.put("lifts", "b");
  const y = M.yearIn(M.cleanBook(undefined), 2026, M.countsOf(e.c));
  ok(y.down === 1200 && y.lifts === 2, "what is counted in play is what the card shows");
}

{
  const book = M.cleanBook(undefined);
  const y = M.yearIn(book, 2026, of(december, 9));
  ok(y.down === 37_420 && y.lifts === 9 && y.speed === 83.2, "an old save without a book shows all it had counted in 2026");

  const turned = plus(book, 2027, december, 9);
  const back = M.cleanChar(JSON.parse(JSON.stringify({ v: 1, m: later, year: turned }))).year;
  ok(same(M.yearIn(back, 2026, of(later, 14)), y), "in January, saved and brought to another device, the card still shows 2026 as it ended");
  const next = M.yearIn(back, 2027, of(later, 14));
  ok(next.down === 12_580 && next.lifts === 5 && next.falls === 1 && next.drinks === 0, "2027 counts from its own first day");
  ok(next.speed === 90 && next.jump === null, "a best is this year's only when it was beaten this year");
  ok(M.linesOf(next).find((l) => l.label === "Longest jump").value === "", "a best that is not known is left empty, not called nothing");

  ok(M.yearIn(back, 2025, of(later, 14)) === null && M.yearIn(plus(back, 2029, later), 2028, of(later, 14)) === null, "a year that nobody kept has no card");
  const again = plus(plus(plus(book, 2027, december), 2030, december), 2026, later);
  ok(M.yearIn(again, 2026, of(later, 14)).down === 50_000 && again.y === 2026, "a clock that ran years ahead in December and is put right loses nothing");
  const ahead = plus(plus(back, 2028, later), 2027, later);
  ok(same(M.yearIn(ahead, 2026, of(later, 14)), y) && M.yearIn(ahead, 2027, of(later, 14)).down === 12_580, "nor does one that ran a year ahead in January");
  const right = plus(plus(book, 2028, december), 2027, december);
  ok(M.yearIn(right, 2027, of(later, 14)).down === 12_580, "nor one that is put right only in the next year");
  let old = book;
  for (let year = 2027; year < 2036; year++) old = plus(old, year, later);
  ok(Object.keys(old.ends).length === 3, "the book does not grow with the years");
  ok(turnedShown(2028, 2026) === undefined && turnedShown(2026, 2027) === 2026, "a card shown under a wrong clock is shown again in its own year");
  ok(plus(back, 2027, later) === back, "the same year is not turned twice");
}

{
  const wrong = [null, 7, "x", [], { y: "2027" }, { y: 2026, ends: { 2026: {}, x: 4 }, shown: {} }];
  ok(
    wrong.every((w) => same(M.cleanBook(w), { y: 2026, ends: {} })),
    "a damaged book is read as an empty one",
  );
  const harmed = M.cleanBook({ y: 2027, ends: { 2026: { km_down: "9", crashes: -2, drinks: Number.NaN, fish: 3 } } });
  ok(same(harmed.ends, { 2026: { fish: 3 } }), "and a damaged count as none");
  ok(!("year" in M.cleanChar({ v: 1, m: december })), "a record without a book gets none by being read");
}

{
  const y = { ...M.yearIn(M.cleanBook(undefined), 2026, of({})), y: 2026 };
  ok(!M.hasAny(y) && !M.worthOpening(y), "a character who has done nothing gets no card");
  for (const [km, step, crossed] of [
    [0.9, 1, 0],
    [43.7, 1, 43],
    [100, 1, 100],
    [100.1, 2, 50],
    [430, 5, 86],
    [1234, 20, 61],
    [9999, 100, 99],
  ])
    ok(same(M.boxesOf(km), { step, crossed }), `${km} km crosses ${crossed} boxes of ${step} km`);
  const near = { ...y, down: 3_290, xc: 1_290 };
  const [a, b] = M.linesOf(near);
  ok(a.value === "3.2" && b.value === "1.2" && M.totalKm(near) === 4.4, "the two distances on the card add up to its total");

  const some = { ...y, down: 20_000, xc: 5_000, falls: 3, drinks: 2 };
  const cases = {
    new: { down: 0, xc: 0 },
    falls: { falls: 26 },
    arrests: { arrests: 3 },
    drinks: { drinks: 26 },
    clean: { falls: 0 },
    xc: { xc: 30_000 },
    noXc: { xc: 0 },
    plain: {},
  };
  const said = Object.values(cases).map((c) => M.remarkOf({ ...some, ...c }));
  ok(new Set(said).size === said.length, "each kind of year gets its own remark");
  ok(
    said.every((t) => t.length <= 29),
    "every remark fits its line",
  );
  ok(M.spoken("Aino", some).includes("Falls: 3") && !M.spoken("Aino", some).includes("Lifts"), "a screen reader hears the numbers and not the empty lines");
}

{
  const on = (iso) => {
    const s = M.seasonAt(Date.parse(iso));
    return M.cardYear(s, Number(s.dateKey.slice(0, 4)));
  };
  ok(on("2026-12-26T12:00:00Z") === null && on("2026-12-28T12:00:00Z") === 2026, "the card comes with the New Year season");
  ok(
    on("2026-12-31T21:59:00Z") === 2026 && on("2026-12-31T22:01:00Z") === 2026 && on("2027-01-06T12:00:00Z") === 2026,
    "before and after midnight it is the same year's card",
  );
  ok(on("2027-01-08T12:00:00Z") === null, "and goes with the season");
  const day = { day: 3, skiedM: 900, drinks: 0, crashes: 0, money: 0 };
  ok(
    M.renderRecap(day, "Day 3", true).includes("Your year") && !M.renderRecap(day, "Day 3").includes("Your year"),
    "Day so far leads to it only while there is one",
  );
}

process.exit(bad ? 1 : 0);

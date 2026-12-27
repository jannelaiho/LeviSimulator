import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { BLOCK, blockItems, LIBRARY } from "./src/radio/station.ts"; export { EMPTY_WORLD, scriptFor } from "./src/radio/scripts.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const load = (tag) => import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}#${tag}`);
const M = await load("first");

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DAY = 96;
const dayOf = (date) => Math.floor(Date.parse(`${date}T00:00:00Z`) / 1000 / M.BLOCK);
const programme = (first) => Array.from({ length: DAY }, (_, i) => M.blockItems(first + i)).flat();
const jokes = (it) =>
  it.kind === "ad" && !["bar", "safari"].includes(it.ad)
    ? M.scriptFor(it, M.EMPTY_WORLD).map((l) => l.text)
    : it.kind === "link"
      ? [M.scriptFor(it, M.EMPTY_WORLD).at(-2).text]
      : [];

for (const [season, date] of [
  ["an ordinary day", "2027-02-02"],
  ["a day in December", "2026-12-10"],
  ["the day after Christmas Day", "2026-12-26"],
  ["New Year's Eve", "2026-12-31"],
  ["the third of January", "2027-01-03"],
]) {
  const items = programme(dayOf(date));
  const holes = items.filter((it, i) => i && Math.abs(items[i - 1].start + items[i - 1].dur - it.start) > 0.01);
  ok(!holes.length && items.every((it) => it.dur > 0), `${season}: no silence and nothing on top of anything`);

  const last = new Map();
  let soonest = Infinity;
  for (const it of items) {
    if (it.kind !== "song") continue;
    if (last.has(it.song)) soonest = Math.min(soonest, (it.start - last.get(it.song)) / 60);
    last.set(it.song, it.start);
  }
  ok(soonest > 20, `${season}: no record comes back within 20 minutes (${soonest.toFixed(0)})`);

  const festive = items.filter((it) => it.kind === "song" && M.LIBRARY[it.song].xmas).length / items.filter((it) => it.kind === "song").length;
  ok(date < "2027-01-07" ? festive > 0.3 && festive < 0.37 : festive === 0, `${season}: ${Math.round(festive * 100)} % Christmas records`);

  const wrong = items.filter((it, i) => it.next !== undefined && items.slice(i + 1).find((n) => n.kind !== "ad")?.song !== it.next);
  ok(!wrong.length, `${season}: the record that is announced is the one that plays`);

  let run = 0;
  let most = 0;
  for (const it of items) most = Math.max(most, (run = it.kind === "ad" ? run + 1 : 0));
  ok(most <= 3, `${season}: at most three adverts in a row (${most})`);

  const said = new Map();
  let again = Infinity;
  for (const it of items)
    for (const text of jokes(it)) {
      if (said.has(text)) again = Math.min(again, (it.start - said.get(text)) / 60);
      said.set(text, it.start);
    }
  ok(again > 25, `${season}: a joke rests for a while (${again.toFixed(0)} minutes)`);
}

const first = dayOf("2026-12-10");
const heard = new Map();
const told = new Map();
let soonest = { gap: Infinity };
let joke = { gap: Infinity };
for (let k = first; k < first + 400 * DAY; k++)
  for (const it of M.blockItems(k)) {
    for (const text of jokes(it)) {
      const gap = (it.start - (told.get(text) ?? -Infinity)) / 60;
      if (gap < joke.gap) joke = { gap, at: new Date(it.start * 1000).toISOString(), text };
      told.set(text, it.start);
    }
    if (it.kind !== "song") continue;
    const gap = (it.start - (heard.get(it.song) ?? -Infinity)) / 60;
    if (gap < soonest.gap) soonest = { gap, at: new Date(it.start * 1000).toISOString() };
    heard.set(it.song, it.start);
  }
ok(soonest.gap > 20, `no record comes back within 20 minutes in 400 days, midnights too (${soonest.gap.toFixed(1)} at ${soonest.at})`);

ok(joke.gap > 20, `nor does a joke or an advert's line (${joke.gap.toFixed(1)} at ${joke.at}: ${joke.text})`);

const late = dayOf("2026-12-10") + 70;
const other = await load("second");
ok(JSON.stringify(other.blockItems(late)) === JSON.stringify(M.blockItems(late)), "somebody who tunes in late hears the same programme");

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);

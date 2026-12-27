import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { BLOCK, COUNTDOWN, blockItems, LIBRARY, seasonAt } from "./src/radio/station.ts"; export { EMPTY_WORLD, scriptFor } from "./src/radio/scripts.ts"; export { timeSignal } from "./src/radio/voice.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const NYE = { ...M.EMPTY_WORLD, season: "nye" };
const helsinki = (stamp) => Date.parse(`${stamp}:00+02:00`) / 1000;
const between = (from, to) => {
  const items = [];
  for (let k = Math.floor(helsinki(from) / M.BLOCK); k * M.BLOCK < helsinki(to); k++)
    for (const it of M.blockItems(k)) if (it.start >= helsinki(from) && it.start < helsinki(to)) items.push(it);
  return items;
};
const talks = (from, to) =>
  between(from, to)
    .filter((it) => it.special === "newyear")
    .map((it) => ({ at: it.start, lines: M.scriptFor(it, NYE).map((l) => l.text) }));
const day = (date) =>
  talks(
    `${date}T00:00`,
    `${date}T24:00`.replace(/(\d\d)T24:00/, (_, d) => `${d}T23:59`),
  );

ok(M.seasonAt(helsinki("2026-12-26T23:59")) === "xmas" && M.seasonAt(helsinki("2026-12-27T00:00")) === "nye", "the New Year programme starts with 27 December");
ok(M.seasonAt(helsinki("2027-01-06T23:59")) === "nye" && M.seasonAt(helsinki("2027-01-07T00:00")) === "plain", "and ends with Epiphany");
ok(!talks("2026-12-26T00:00", "2026-12-26T23:59").length && !talks("2027-01-07T02:00", "2027-01-08T00:00").length, "no New Year talk before or after");

const HEAD = {
  "2026-12-27": "The year in Sirkka.",
  "2026-12-28": "The year in Sirkka.",
  "2026-12-29": "The year in Sirkka.",
  "2026-12-30": "The year in Sirkka.",
  "2026-12-31": "New Year's Eve.",
  "2027-01-01": "New Year's Day.",
  "2027-01-02": "The new year so far.",
  "2027-01-03": "The new year so far.",
  "2027-01-04": "The new year so far.",
  "2027-01-05": "The new year so far.",
  "2027-01-06": "Epiphany.",
};
let fewest = Infinity;
let soonest = { gap: Infinity };
const said = new Map();
for (const [date, head] of Object.entries(HEAD)) {
  const t = day(date);
  fewest = Math.min(fewest, t.length);
  const wrong = t.filter((x) => !x.lines[0].startsWith(head) || x.lines.length !== 3);
  ok(t.length > 0 && !wrong.length, `${date}: ${t.length} talks, all "${head}"${wrong[0] ? ` (but: ${wrong[0].lines[0]})` : ""}`);
  for (const x of t) {
    const gap = (x.at - (said.get(x.lines[1]) ?? -Infinity)) / 60;
    if (gap < soonest.gap) soonest = { gap, text: x.lines[1] };
    said.set(x.lines[1], x.at);
  }
}
ok(fewest >= 40, `at least 40 talks a day (${fewest})`);
ok(soonest.gap > 60, `no talk comes back within an hour (${soonest.gap.toFixed(0)} minutes: ${soonest.text})`);

const eve = talks("2026-12-31T00:00", "2026-12-31T23:59");
const leftAt = (hour) => eve.find((x) => new Date((x.at + 7200) * 1000).getUTCHours() === hour)?.lines[0];
ok(leftAt(9) === "New Year's Eve." && leftAt(18) === "New Year's Eve. Less than 6 hours of the year left.", "the eve counts the hours from noon");
ok(leftAt(23) === "New Year's Eve. Less than an hour of the year left.", "and stops counting in the last hour");
const hourOf = (x) => new Date((x.at + 7200) * 1000).getUTCHours();
const first = day("2027-01-01");
ok(
  first.filter((x) => hourOf(x) < 6).every((x) => !/Good morning|bakery|first light|sauna/.test(x.lines.join(" "))),
  "nothing about the morning is said in the small hours of 1 January",
);
ok(new Set(first.filter((x) => hourOf(x) >= 6 && hourOf(x) < 12).map((x) => x.lines[1])).size >= 5, "the morning of 1 January has its own talk");

const midnight = helsinki("2027-01-01T00:00");
const lastBlock = M.blockItems(midnight / M.BLOCK - 1);
const count = lastBlock.at(-1);
const lines = M.scriptFor(count, NYE);
ok(
  count.special === "countdown" && Math.abs(count.start + count.dur - midnight) < 1e-6 && Math.abs(count.dur - M.COUNTDOWN) < 1e-6,
  "the year's last block ends with the countdown, on the second",
);
ok(
  lastBlock.filter((it) => it.special === "countdown").length === 1 &&
    lastBlock.every((it, i) => !i || Math.abs(lastBlock[i - 1].start + lastBlock[i - 1].dur - it.start) < 0.01),
  "nothing else in that block moves over it or leaves a hole",
);
const ten = lines.find((l) => l.text.startsWith("Ten"));
const one = lines.find((l) => l.text.endsWith("one…"));
ok(
  ten && Math.abs(count.dur - ten.at - 10) < 1e-6 && one && count.dur - one.at === 3,
  "ten is said ten seconds before midnight and three, two, one in the last three",
);
ok(lines.every((l, i) => !i || l.at > lines[i - 1].at) && lines.at(-1).at < count.dur, "the countdown's lines are in order and inside it");
const opening = M.blockItems(midnight / M.BLOCK);
ok(
  opening[0].kind === "ident" && M.scriptFor(opening[0], NYE)[0].text.startsWith("Hyvää uutta vuotta") && M.scriptFor(opening[0], NYE)[0].at < 1,
  "the greeting comes at midnight",
);
ok(M.scriptFor(opening[1], NYE)[0].text.startsWith("Midnight. The first news of the year"), "then the first news of the year, which gives no game clock");
ok(M.scriptFor(M.blockItems(midnight / M.BLOCK + 1)[1], NYE)[0].text.startsWith("12:00. The news"), "which is the first only once");
const oneHit = M.scriptFor({ kind: "special", special: "traffic", seed: 1, dur: 25, presenter: "teuvo", nth: 0, start: 0 }, { ...M.EMPTY_WORLD, deerHits: 1 });
ok(
  oneHit.some((l) => l.text.includes("there has been a reindeer collision")),
  "one reindeer collision is said in the singular",
);

let counts = 0;
let greetings = 0;
const k0 = Math.floor(helsinki("2026-12-10T00:00") / M.BLOCK);
for (let k = k0; k < k0 + 400 * 96; k++)
  for (const it of M.blockItems(k)) {
    if (it.special === "countdown") counts++;
    if (it.kind === "ident" && M.scriptFor(it, M.EMPTY_WORLD)[0].text.startsWith("Hyvää")) greetings++;
  }
ok(counts === 2 && greetings === 2, `400 days with two New Year's Eves have two countdowns and two greetings (${counts}, ${greetings})`);

const reminders = new Set(
  between("2026-12-28T00:00", "2026-12-28T12:00")
    .filter((it) => it.kind === "news")
    .map((it) => M.scriptFor(it, NYE).at(-1).text),
);
ok(reminders.size === 3, `the news ends with one of three reminders (${reminders.size})`);
const eveReminders = new Set(
  between("2026-12-31T06:00", "2026-12-31T23:59")
    .filter((it) => it.kind === "news")
    .map((it) => M.scriptFor(it, NYE).at(-1).text),
);
ok(eveReminders.size === 2 && [...eveReminders].every((t) => /midnight/i.test(t)), "on the eve the reminders are about midnight");

const jokes = between("2026-12-29T00:00", "2026-12-29T23:59")
  .filter((it) => it.kind === "link")
  .map((it) => M.scriptFor(it, NYE).find((l, i, a) => i === a.length - (it.next !== undefined ? 2 : 1)).text);
ok(new Set(jokes).size === 16, `presenters take turns between the usual jokes and eight of the season (${new Set(jokes).size})`);

const pipsFrom = (from) => {
  const pips = [];
  const param = () => ({ value: 0, setValueAtTime() {}, linearRampToValueAtTime() {} });
  const node = () => ({ connect: (to) => to, disconnect() {} });
  const ctx = {
    createGain: () => ({ ...node(), gain: param() }),
    createOscillator: () => {
      const pip = { ...node(), frequency: param(), start: (t) => (pip.at = t), stop: (t) => (pip.end = t) };
      pips.push(pip);
      return pip;
    },
  };
  M.timeSignal(ctx, node(), 100, from);
  return pips.map((pip) => [pip.at, +(pip.end - pip.at).toFixed(2)]);
};
ok(JSON.stringify(pipsFrom(0).map(([at]) => at)) === "[95,96,97,98,99,100]", "the time signal is six pips a second apart, the last on the hour");
ok(
  pipsFrom(0).every(([at, len]) => (at === 100 ? len > 0.5 : len < 0.15)),
  "five short pips and a long one",
);
ok(JSON.stringify(pipsFrom(97.5).map(([at]) => at)) === "[98,99,100]", "tuning in during the pips gives only those still to come");

ok(M.LIBRARY.filter((s) => s.xmas).length === 4, "there are four Christmas records, as the Epiphany talk says");

const all = between("2026-12-27T00:00", "2027-01-06T23:59")
  .filter((it) => it.kind !== "song")
  .flatMap((it) => M.scriptFor(it, NYE));
const long = all.filter((l) => l.text.length > 150);
ok(!long.length, `no line is longer than the others on the radio${long[0] ? `: ${long[0].text}` : ""}`);

console.log(bad ? `${bad} FAILED` : "ALL PASSED");
process.exit(bad ? 1 : 0);

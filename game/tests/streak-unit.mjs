import { build } from "esbuild";
import { memStorage } from "./helpers/browser.mjs";

globalThis.localStorage = memStorage();

const out = await build({
  stdin: {
    contents: `export * from "./src/daily/streak.ts"; export * from "./src/daily/book.ts"; export * from "./src/daily/gen.ts"; export { cashFor } from "./src/daily/cash.ts";`,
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
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const D = 20_800;
const play = (days, from = M.freshStreak()) => days.reduce((s, d) => M.keepDay(s, D + d) ?? s, from);

ok(play([0, 1, 2]).n === 3, "three days in a row are a streak of three");
ok(play([0, 0]).n === 1, "a day counts once");
ok(play([0, 1, 3]).n === 3 && play([0, 1, 3]).forgiven === D + 2, "one missed day is forgiven, and does not count itself");
ok(play([0, 1, 4]).n === 1, "two missed days in a row start again");
ok(play([0, 2, 4]).n === 1 && play([0, 2, 4]).best === 2, "a second missed day in the week starts again, the best stays");
ok(play([0, 2, 3, 4, 5, 6, 7, 9]).n === 8, "a week after the first missed day another is forgiven");
ok(play([0, 2, 3, 4, 5, 6, 8]).n === 1, "a day short of a week it is not");

const missed = play([0, 1]);
ok(M.streakOn(missed, D + 2) === 2 && M.streakOn(missed, D + 3) === 2 && M.streakOn(missed, D + 4) === 0, "the streak waits through the forgiven day only");
const back = M.viewStreak(missed, D + 3);
ok(back.forgiven && !back.kept && !back.spare && M.streakTag(back) === "streak 2, yesterday forgiven", "the day after shows that it was forgiven");
ok(M.streakRule(back, true) === "Yesterday is forgiven. All three or the Run of the day today will keep your streak.", "and says how to keep the streak");
const saved = M.viewStreak(play([0, 1, 3]), D + 3);
ok(saved.kept && M.streakResult(saved) === "Daily streak: 3 days. Yesterday was forgiven.", "the finished day says so too");
ok(!M.viewStreak(play([0, 1, 3, 4]), D + 4).forgiven, "two days later it is no longer mentioned");
ok(/used/.test(M.streakRule(M.viewStreak(play([0, 1, 3, 4]), D + 5), false)), "the player is told when the free day is used");
for (const days of [
  [0, 1],
  [0, 2],
  [0, 2, 3, 4, 5, 6],
  [0, 2, 3, 4, 5, 6, 7],
]) {
  const s = play(days);
  const last = days.at(-1);
  const v = M.viewStreak(s, D + last);
  ok(v.spare === M.streakOn(s, D + last + 2) > 0, `the promise about the next missed day is kept after days ${days}`);
}

const old = { v: 1, top: D, cur: null, streak: 6, best: 9, lastAll: D - 1, hist: [], owed: [] };
const store = new M.StreakStore(["a", "b"], M.oldStreak(old));
ok(store.view("a", D).n === 6 && store.view("b", D).n === 6 && store.view("a", D).best === 9, "an old save keeps its streak for every character");
ok(store.keep("a", D).n === 7 && store.keep("a", D) === null && store.view("b", D).n === 6, "then each character has its own");
ok(new M.StreakStore(["a", "c"], M.oldStreak(old)).view("a", D).n === 7, "the old save is read only once");
ok(new M.StreakStore(["c"], M.oldStreak(old)).peek("c") === undefined, "a new character starts from nothing");
ok(M.oldStreak(null).n === 0 && M.oldStreak({ streak: "x", lastAll: -1 }).last === 0, "a missing or broken old save is no streak");

const tab = new M.StreakStore([], M.freshStreak());
store.keep("b", D);
tab.keep("d", D);
ok(new M.StreakStore([], M.freshStreak()).view("b", D).n === 7, "two tabs do not wipe each other's streaks");

const travels = JSON.parse(JSON.stringify(store.peek("a")));
tab.adopt("moved", travels, D);
ok(tab.view("moved", D + 1).n === 7, "a moved character brings its streak along");
tab.adopt("moved", { n: 2, best: 2, last: D, forgiven: 0 }, D);
ok(tab.view("moved", D + 1).n === 7, "a smaller streak from another device does not replace it");
tab.adopt("moved", { n: 1, best: 1, last: D + 9, forgiven: 0 }, D + 9);
ok(tab.view("moved", D + 9).n === 1 && tab.peek("moved").best === 9, "an ended streak does not come back, only the best");
tab.adopt("broken", { n: "9", last: Number.NaN }, D);
ok(tab.view("broken", D).n === 0, "a broken record is no streak");

const met = (a, b) => M.mergeStreaks({ best: a.n, forgiven: 0, ...a }, { best: b.n, forgiven: 0, ...b });
const joined = met({ n: 10, last: D - 2 }, { n: 1, last: D });
ok(joined.n === 11 && joined.forgiven === D - 1 && M.keepDay(joined, D + 2).n === 1, "joining two devices counts the late day and uses up the forgiven one");
ok(met({ n: 10, last: D - 1 }, { n: 1, last: D }).n === 11 && met({ n: 3, last: D - 1 }, { n: 4, last: D }).n === 4, "a day is counted once when they join");

const shared = met({ n: 10, last: D - 2 }, { n: 2, last: D });
ok(shared.n === 11 && shared.forgiven === 0, "days the other device played are not taken for missed ones");
ok(
  met({ n: 10, last: D - 3 }, { n: 2, last: D }).n === 11 && met({ n: 10, last: D - 3 }, { n: 2, last: D }).forgiven === D - 2,
  "nor is the missed one forgotten",
);
ok(
  met({ n: 5, last: D - 1 }, { n: 6, last: D }).n === 6 && met({ n: 5, last: D - 9 }, { n: 2, last: D }).n === 2,
  "one history seen twice stays as it is, and an ended one stays ended",
);

let changed = 0;
for (let played = 1; played < 1 << 12; played++) {
  const days = Array.from({ length: 12 }, (_, i) => i).filter((i) => played & (1 << i));
  const whole = play(days);
  for (let i = 1; i < days.length; i++) if (JSON.stringify(M.mergeStreaks(play(days.slice(0, i)), whole)) !== JSON.stringify(whole)) changed++;
}
ok(changed === 0, "a device that fell behind takes over the newer streak exactly, whatever days were missed");

const ahead = { n: 4, best: 4, last: D + 30, forgiven: D + 29 };
ok(!M.viewStreak(ahead, D).kept && M.viewStreak(ahead, D).n === 4, "a clock that ran ahead does not freeze the streak");
ok(/start a streak/.test(M.streakRule(M.viewStreak(M.freshStreak(), D), true)), "without a streak it says how to start one");

const wrong = { n: 1, best: 1, last: D + 30, forgiven: 0 };
const long = { n: 10, best: 10, last: D, forgiven: 0 };
for (const [first, second] of [
  [wrong, long],
  [long, wrong],
]) {
  const s = M.joinStreaks(first, second, D);
  ok(s.n === 10 && s.last === D && M.viewStreak(s, D).kept, "a day dated far ahead does not replace a longer streak when two devices join");
}
const both = (a, b, day) => {
  const s = M.joinStreaks(a, b, day);
  return JSON.stringify(s) === JSON.stringify(M.joinStreaks(b, a, day)) ? s : { n: "depends on the order" };
};
for (const last of [D - 6, D - 5, D - 4]) {
  const s = both({ n: 4, best: 4, last, forgiven: 0 }, long, D - 5);
  ok(s.n === 10 && s.last === D, `a device whose own clock is behind takes over the longer streak as it is (own day ${last - D})`);
}
ok(both({ ...long, last: D - 2 }, wrong, D).n === 10, "a day dated far ahead does not count as one more day");
ok(both({ ...long, last: D - 4 }, { ...wrong, n: 3, best: 3 }, D).n === 3, "nor does it bring back an ended streak");
ok(both({ ...long, best: 12 }, { ...wrong, best: 30 }, D).best === 30, "the best of the two stays");
ok(both({ ...long, last: D + 3 }, wrong, D).n === 1, "with both dated ahead, the clock here is taken for the wrong one");

const fair = new M.StreakStore([], M.freshStreak());
const none = () => false;
const ranOn =
  (...days) =>
  (id, day) =>
    id === "x" && days.includes(day);
ok(fair.credit("x", D, false, none).length === 0, "a day with nothing done is not credited");
ok(
  fair.credit("x", D, false, ranOn(D))[0].n === 1 && fair.credit("x", D, true, ranOn(D)).length === 0,
  "the run keeps the day, and the three do not count it again",
);
const night = fair.credit("x", D + 2, true, ranOn(D + 1));
ok(night.length === 2 && night[1].n === 3 && !night[1].forgave, "a run finished after midnight counts for its own day");
ok(fair.credit("x", D + 4, true, none)[0].forgave, "coming back after a missed day tells that it was forgiven");
ok(fair.credit("y", D + 4, true, ranOn(D))[0].n === 1, "another character of the browser gets the day of the three, not the runs");

globalThis.localStorage = memStorage();
const early = new M.StreakStore([], M.freshStreak());
for (const d of [D - 1, D]) early.credit("x", d, false, ranOn(d));
early.credit("x", D + 1, true, none);
ok(early.credit("x", D, false, ranOn(D - 1, D)).length === 0 && early.peek("x").n === 3, "a clock a day ahead does not count the days before it again");
early.adopt("z", { ...ahead }, D);
ok(early.keep("z", D).last === D, "a day can be kept after a clock that ran far ahead");
early.adopt("w", wrong, D);
early.adopt("w", long, D);
ok(early.view("w", D).n === 10, "the store corrects it too");

const full = {
  ...globalThis.localStorage,
  setItem: () => {
    throw new Error("full");
  },
};
const room = globalThis.localStorage;
globalThis.localStorage = { ...full, getItem: () => null };
const warn = console.warn;
console.warn = () => {};
const kept = new M.StreakStore(["a"], M.oldStreak(old));
console.warn = warn;
globalThis.localStorage = room;
ok(!kept.saved && kept.peek("a").n === 6 && store.saved, "a full browser storage is noticed, so the old streak is kept");

const book = new M.DailyBook(M.cleanData(old), new M.DailyGen({}));
book.roll(D);
for (const p of book.d.cur.picks) p.n = 0;
ok(book.check().filter((e) => e.e === "all").length === 1 && book.check().length === 0, "the three challenges finish once");
ok(book.milestone(7).money === 200 && book.d.owed.at(-1).money === 200 && book.milestone(8) === null, "a week pays its reward");

process.exit(bad ? 1 : 0);

import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/villagefeed/posts.ts"; export { seasonAt } from "./src/season/calendar.ts"; export { FEED_PLACE_MAX } from "./src/net/feedProto.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { NEW_YEAR_POSTS, villagePosts, villagePostsOnClock, newerUntil, seasonAt, FEED_PLACE_MAX } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const finnish = (y, mo, d, h = 0, mi = 0) => Date.UTC(y, mo - 1, d, h - 2, mi);
const CAPTION_MAX = 90;

ok(villagePosts(finnish(2026, 12, 27, 10, 14)).length === 0, "nothing before the first post on 27 December");
ok(villagePosts(finnish(2026, 12, 27, 10, 15)).length === 1, "the first post arrives at its minute");
ok(villagePosts(finnish(2026, 12, 26, 23, 59)).length === 0, "nothing on 26 December");
ok(villagePosts(finnish(2027, 1, 6, 23, 59)).length === NEW_YEAR_POSTS.length, "every post is there at the end of 6 January");
ok(villagePosts(finnish(2027, 1, 7, 0, 0)).length === 0, "nothing from 7 January");
ok(villagePosts(finnish(2027, 1, 20, 12)).length === 0, "nothing on an ordinary winter day");
ok(villagePosts(finnish(2027, 7, 1, 12)).length === 0, "nothing in summer");
ok(villagePosts(finnish(2027, 12, 31, 12)).length > 0 && villagePosts(finnish(2028, 1, 2, 12)).length > 0, "the posts come back the next winter");

const night = villagePosts(finnish(2027, 1, 1, 0, 30));
ok(night[0].cap.startsWith("Happy New Year"), "half past midnight on 1 January the newest post is the greeting");
ok(night.at(-1).ts === finnish(2026, 12, 27, 10, 15), "in January the December posts are dated in the year before");
ok(
  night.every((p, i) => i === 0 || p.ts < night[i - 1].ts),
  "newest first, no two at the same minute",
);
ok(
  night.every((p) => p.ts <= finnish(2027, 1, 1, 0, 30)),
  "no post from the future",
);

const all = villagePosts(finnish(2027, 1, 6, 23, 59));
const days = new Map();
for (const p of all) {
  const d = new Date(p.ts + 2 * 3_600_000).toISOString().slice(5, 10);
  days.set(d, (days.get(d) ?? 0) + 1);
}
const wanted = ["12-27", "12-28", "12-29", "12-30", "12-31", "01-01", "01-02", "01-03", "01-04", "01-05", "01-06"];
ok(
  wanted.every((d) => days.get(d) >= 2) && days.size === wanted.length,
  "every day from 27 December to 6 January has at least two posts, no other day has any",
);
ok(
  all.every((p) => seasonAt(p.ts).id === "nye"),
  "every post falls in the New Year season of the calendar",
);
ok(seasonAt(finnish(2027, 1, 7, 0, 0)).id !== "nye", "the calendar's New Year season ends with 6 January too");
ok(
  NEW_YEAR_POSTS.every(
    (p, i) =>
      i === 0 ||
      finnish(p[0] === 12 ? 2026 : 2027, p[0], p[1], p[2], p[3]) > finnish(NEW_YEAR_POSTS[i - 1][0] === 12 ? 2026 : 2027, ...NEW_YEAR_POSTS[i - 1].slice(0, 4)),
  ),
  "the list is written in the order of time",
);
for (const p of all) {
  if (p.cap.length > CAPTION_MAX || p.cap.length === 0) ok(false, `caption of 1 to ${CAPTION_MAX} characters: "${p.cap}" (${p.cap.length})`);
  if (!p.nick || p.nick.length > 28) ok(false, `a name of at most 28 characters: "${p.nick}"`);
  if (!p.place || p.place.length > FEED_PLACE_MAX) ok(false, `a place of at most ${FEED_PLACE_MAX} characters: "${p.place}"`);
  if (!(p.col >= 0 && p.col <= 0xffffff)) ok(false, `a colour: ${p.nick}`);
  if (/\b[A-Z]\b to |press|tap /i.test(p.cap)) ok(false, `no key or touch hint in a post: "${p.cap}"`);
}
ok(new Set(all.map((p) => p.cap)).size === all.length, "no caption twice");
const cols = new Map(all.map((p) => [p.nick, p.col]));
ok(new Set(cols.values()).size === cols.size, "each villager has their own colour");

const real = finnish(2026, 12, 27, 15, 0);
const shifted = villagePostsOnClock(finnish(2027, 1, 1, 0, 30), real);
ok(shifted.length === night.length, "a game date ahead of the real clock shows that date's posts");
ok(shifted[0].ts === real - 10 * 60_000, "and a post written ten minutes before that date's time is ten real minutes old");
ok(
  villagePostsOnClock(real, real).every((p, i) => p.ts === villagePosts(real)[i].ts),
  "with no date set the times are untouched",
);

const feed = (photos) => {
  const out = [];
  let at = 0;
  const lay = (ts) => {
    const end = newerUntil(night, at, ts);
    while (at < end) out.push(`v${night[at++].ts}`);
  };
  for (const page of photos) {
    for (const ts of page) {
      lay(ts);
      out.push(`p${ts}`);
    }
  }
  lay(Number.NEGATIVE_INFINITY);
  return out;
};
const [v0, v1, v2] = night.map((p) => p.ts);
const laid = feed([[v0 + 5, v0 - 5], [v1 - 5, v1 - 6], [v2 - 5]]);
ok(
  laid.slice(0, 8).join() === [`p${v0 + 5}`, `v${v0}`, `p${v0 - 5}`, `v${v1}`, `p${v1 - 5}`, `p${v1 - 6}`, `v${v2}`, `p${v2 - 5}`].join(),
  "villagers' posts stand between photos by time, also over three pages",
);
ok(
  laid.filter((x) => x[0] === "v").length === night.length && new Set(laid).size === laid.length,
  "each villager post is laid once, the oldest after the last photo",
);
ok(feed([]).length === night.length, "a feed without photos holds the villagers' posts alone");
ok(newerUntil(night, 0, v0) === 0, "a photo of the same moment goes first");

if (bad) {
  console.error(`${bad} failed`);
  process.exit(1);
}
console.log("villagefeed-unit OK");

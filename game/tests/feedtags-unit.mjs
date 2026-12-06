// Node unit checks for Frostagram tags and post banners: the tag cleaning the Worker applies (cleanTags), the stored
// tag column (old rows have ""), the feed database migrated from one written before tags (Node's SQLite), the new-post push read by new and old clients from new and old servers, whom a post
// tells and how (postNotice), the tag picker's order and cap, and the banner queue (merging, priority, dropping).
//   node tests/feedtags-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";
import { DatabaseSync } from "node:sqlite";

const out = await build({
  stdin: {
    contents: `export * from "./src/net/feedProto.ts"; export * from "./src/feedtags/rules.ts"; export * from "./src/ui/notifQueue.ts"; export * from "./worker/feedDb.ts";`,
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
const { cleanTags, tagsToColumn, tagsFromColumn, postPush, readPostPush, FEED_TAG_MAX, postNotice, tagCandidates, toggleTag, TAG_PICK_MAX } = M;
const { readFeedToken, rosterFor, chipStep, chipRefuge } = M;
const { migrateFeed, LIST_SQL, postFromRow } = M;
const { enqueue, pickBanner, takeBanner, postQuiet, tagTells, FEED_NOTIFY_GAP_MS, FEED_TAG_GAP_MS } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// ---- what the Worker accepts as tags
ok(FEED_TAG_MAX === 3, "at most 3 tags a post");
ok(same(cleanTags(["Kalle", "Liisa"], "Aino"), ["Kalle", "Liisa"]), "two plain nicks stay");
ok(same(cleanTags(["Kalle", "kalle", "KALLE"], "Aino"), ["Kalle"]), "the same nick in another case counts once");
ok(same(cleanTags(["aino", "Kalle"], "Aino"), ["Kalle"]), "the author cannot tag themselves");
ok(
  same(
    cleanTags(
      ["a", "b", "c", "d", "e"].map((x) => x + "xx"),
      "Aino",
    ),
    ["axx", "bxx", "cxx"],
  ),
  "a fourth tag is cut",
);
ok(same(cleanTags("Kalle", "Aino"), []) && same(cleanTags(null, "Aino"), []) && same(cleanTags({ 0: "Kalle" }, "Aino"), []), "anything but a list is no tags");
ok(same(cleanTags([42, "", "x", "<b>Kalle</b>"], "Aino"), ["bKalleb"]), "non-strings, too-short nicks and markup are cleaned like nicks");
ok(cleanTags(["Kalle".repeat(10)], "Aino")[0].length === 16, "a long nick is clipped like a nick");
ok(same(cleanTags(["x1", "", "", "", "", "", "y1"], "Aino"), ["x1"]), "only the first few entries are looked at");

// ---- the stored column
ok(tagsToColumn([]) === "" && same(tagsFromColumn(""), []), "no tags = an empty column, as every row from before tags");
ok(same(tagsFromColumn(tagsToColumn(["Kalle", "Liisa"])), ["Kalle", "Liisa"]), "tags round-trip through the column");
ok(same(tagsFromColumn(null), []) && same(tagsFromColumn(undefined), []) && same(tagsFromColumn(7), []), "a missing or odd column reads as no tags");
ok(same(tagsFromColumn("Kalle <x> Liisa"), ["Kalle", "Liisa"]), "a garbled word in the column is skipped");

// ---- a feed database written before tags existed: migrated in place, its rows listed with no tags
{
  const db = new DatabaseSync(":memory:");
  const exec = (sql, ...args) => {
    const st = db.prepare(sql);
    return st.columns().length ? st.all(...args) : (st.run(...args), []);
  };
  // the tables exactly as worker/feed.ts created them before tags
  exec(`CREATE TABLE posts(
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL, col INTEGER NOT NULL,
      cap TEXT NOT NULL, filter TEXT NOT NULL, place TEXT NOT NULL, gtime TEXT NOT NULL, img BLOB NOT NULL,
      likes INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0)`);
  exec(`CREATE TABLE likes(post INTEGER NOT NULL, who TEXT NOT NULL, PRIMARY KEY(post, who))`);
  exec(`CREATE TABLE flags(post INTEGER NOT NULL, who TEXT NOT NULL, kind INTEGER NOT NULL, PRIMARY KEY(post, who))`);
  exec(`CREATE TABLE ratelog(who TEXT NOT NULL, ts INTEGER NOT NULL)`);
  exec(`CREATE TABLE rooms(name TEXT PRIMARY KEY, t INTEGER NOT NULL)`);
  const oldInsert = `INSERT INTO posts(ts, who, nick, col, cap, filter, place, gtime, img) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`;
  exec(oldInsert, 1000, "k1", "Aino", 0x3366cc, "Kaamos", "Raw", "Levi", "Day 1 · 12:00", Buffer.from([0xff, 0xd8]));
  const hasTags = () => exec(`PRAGMA table_info(posts)`).some((c) => c.name === "tags");
  ok(!hasTags(), "the old database has no tag column");
  migrateFeed(exec);
  migrateFeed(exec);
  ok(hasTags(), "migrating adds the tag column (and running it again is harmless)");
  const list = () => exec(LIST_SQL, "me", "me", 0, 0, "me", 10).map(postFromRow);
  const old = list()[0];
  ok(old?.nick === "Aino" && old.cap === "Kaamos" && !("tags" in old), "a post written before tags lists, with no tags field");
  exec(
    `INSERT INTO posts(ts, who, nick, col, cap, filter, place, gtime, img, tags) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
    2000,
    "k2",
    "Kalle",
    1,
    "",
    "Raw",
    "Levi",
    "",
    Buffer.from([0xff, 0xd8]),
    tagsToColumn(["Aino", "Liisa"]),
  );
  ok(same(list()[0].tags, ["Aino", "Liisa"]), "a tagged post written after lists its tags");
  // rolled back: the code from before tags inserts without naming the column
  exec(oldInsert, 3000, "k3", "Pekka", 1, "", "Raw", "Levi", "", Buffer.from([0xff, 0xd8]));
  ok(list()[0].nick === "Pekka" && !("tags" in list()[0]), "a post written by the old code after the migration lists, with no tags");
  ok(
    ["tagnotes", "notelog"].every((t) => exec(`SELECT name FROM sqlite_master WHERE name = ?`, t).length === 1),
    "the new limit tables exist",
  );
}

// ---- the push: new server -> new client, old server -> new client, new server -> old client
const pushed = postPush(41, "Aino", ["Kalle"], false);
ok(same(pushed, ["p", 41, "Aino", ["Kalle"], 0]), "new server pushes [p, id, nick, tags, quiet]");
ok(
  JSON.stringify(["F", ...postPush(999999999, "x".repeat(16), ["y".repeat(16), "z".repeat(16), "w".repeat(16)], true)]).length < 256,
  "the largest push fits the room relay's 256-character limit",
);
ok(same(readPostPush(pushed), { id: 41, nick: "Aino", tags: ["Kalle"], quiet: false }), "new client reads a new push");
ok(
  same(readPostPush(["p", 41, "Aino"]), { id: 41, nick: "Aino", tags: [], quiet: false }),
  "new client reads an old server's [p, id, nick]: no tags, not quiet",
);
ok(readPostPush(postPush(41, "Aino", [], true)).quiet === true, "quiet is read");
ok(same(readPostPush(["p", 41, "Aino", "Kalle", "yes"]), { id: 41, nick: "Aino", tags: [], quiet: false }), "malformed trailing fields are ignored");
ok(same(readPostPush(["p", 41, "Aino", ["Kalle", 5, "<x>", "aa", "bb", "cc", "dd"]]).tags, ["Kalle", "aa", "bb"]), "bad tags are dropped, at most 3 read");
ok(
  readPostPush(["l", 41, "Aino", 3]) === null && readPostPush(["p", "41", "Aino"]) === null && readPostPush(["p", -1, "Aino"]) === null,
  "likes and bad ids are not posts",
);
{
  // the client from before tags: `m[0] === "p" && typeof m[1] === "number"`, then m[2] as the nick
  const old = (m) => (m[0] === "p" && typeof m[1] === "number" && typeof m[2] === "string" ? `${m[2]} posted #${m[1]}` : null);
  ok(old(pushed) === "Aino posted #41", "an old client reads the new push's first three fields as before");
}

// ---- the feed token: only the player on the author's connection can tag in the author's name
{
  const tok = "abcdefghijklmnopqrstuvwx";
  const room = [{ nick: "Aino", ft: tok }, { nick: "Kalle", ft: "zzzzzzzzzzzzzzzzzzzzzzzz" }, { nick: "OldClient" }];
  ok(
    readFeedToken(tok) === tok && readFeedToken("short") === "" && readFeedToken(undefined) === "" && readFeedToken(tok.toUpperCase()) === "",
    "a token is 24 lower-case letters or digits",
  );
  ok(same(rosterFor(room, tok, "aino"), ["Aino", "Kalle", "OldClient"]), "the author's own token (any case of the nick): the whole room");
  ok(same(rosterFor(room, tok, "Kalle"), []), "Aino's token in Kalle's name: nothing");
  ok(same(rosterFor(room, "zzzzzzzzzzzzzzzzzzzzzzzz", "Aino"), []), "Kalle's token in Aino's name: nothing");
  ok(
    same(rosterFor(room, "", "OldClient"), []) && same(rosterFor(room, "x", "Aino"), []),
    "no or a malformed token (an old client, an old Room's welcome): nothing",
  );
  ok(same(rosterFor([{ nick: "Aino" }], tok, "Aino"), []), "a connection from before tokens can never be matched");
}

// ---- the server's limits per author: by key, by nick and by network, so a fresh key per post gets round none
{
  const now = 10_000_000;
  const ago = (ms) => now - ms;
  ok(!postQuiet([], [], [], now), "a first post rings");
  ok(postQuiet([ago(60_000)], [], [], now), "the same key a minute ago: quiet");
  ok(postQuiet([], [ago(60_000)], [], now), "a fresh key, the same nick a minute ago: quiet");
  ok(!postQuiet([], [], [ago(60_000)], now), "one other post from the network: still rings (friends on one wifi)");
  ok(postQuiet([], [], [ago(60_000), ago(30_000)], now), "a fresh key and nick, but the network rang twice: quiet");
  ok(
    !postQuiet([ago(FEED_NOTIFY_GAP_MS + 1)], [ago(FEED_NOTIFY_GAP_MS + 1)], [ago(FEED_NOTIFY_GAP_MS + 1), ago(FEED_NOTIFY_GAP_MS + 2)], now),
    "older than the gap: rings again",
  );
  ok(tagTells([], [], now), "a first tag tells");
  ok(!tagTells([ago(60_000)], [], now), "the same author (key or nick) told that nick a minute ago: not again");
  ok(tagTells([], [ago(60_000)], now) && !tagTells([], [ago(60_000), ago(30_000)], now), "the network may tell a nick twice, not three times");
  ok(tagTells([ago(FEED_TAG_GAP_MS + 1)], [], now), "older than the tag gap: tells again");
}

// ---- whom a post tells
const viewer = (extra = {}) => ({ nick: "Kalle", mine: () => false, muted: () => false, seen: 0, viewOpen: false, ...extra });
const P = (extra = {}) => ({ id: 50, nick: "Aino", tags: [], quiet: false, ...extra });
ok(postNotice(P(), viewer()) === "post", "someone else's post: the plain line");
ok(postNotice(P({ tags: ["kalle"] }), viewer()) === "tag", "tagged (any case): the tag line");
ok(postNotice(P({ tags: ["Liisa"] }), viewer()) === "post", "someone else tagged: the plain line");
ok(postNotice(P({ nick: "Kalle" }), viewer()) === null, "my own post (my nick): nothing");
ok(postNotice(P(), viewer({ mine: (id) => id === 50 })) === null, "my own post (my id, renamed since): nothing");
ok(postNotice(P(), viewer({ muted: (n) => n === "Aino" })) === null, "a muted author: nothing");
ok(postNotice(P({ tags: ["Kalle"] }), viewer({ muted: (n) => n === "Aino" })) === null, "a muted author cannot reach me by tagging");
ok(postNotice(P({ quiet: true }), viewer()) === null, "a post the server marked quiet: no plain line");
ok(postNotice(P({ quiet: true, tags: ["Kalle"] }), viewer()) === "tag", "a quiet post still tells the tagged");
ok(postNotice(P(), viewer({ viewOpen: true })) === null, "the feed is open (its pill says it): no plain line");
ok(postNotice(P({ tags: ["Kalle"] }), viewer({ viewOpen: true })) === "tag", "the feed is open: the tag line still waits for later");
ok(postNotice(P(), viewer({ seen: 50 })) === null, "a post already seen in the feed: nothing");

// ---- the picker
const room = [
  { nick: "Far", x: 500, z: 0 },
  { nick: "Kalle", x: 0, z: 0 },
  { nick: "Near", x: 3, z: 4 },
  { nick: "Mid", x: 30, z: 40 },
];
ok(same(tagCandidates(room, 0, 0, "kalle"), ["Near", "Mid", "Far"]), "nearest first, never myself");
const crowd = Array.from({ length: 12 }, (_, i) => ({ nick: `P${i}`, x: i, z: 0 }));
ok(tagCandidates(crowd, 0, 0, "Me").length === TAG_PICK_MAX && TAG_PICK_MAX === 6, "the picker offers at most 6");
{
  const picked = [];
  ok(toggleTag(picked, "A") && toggleTag(picked, "B") && toggleTag(picked, "C") && same(picked, ["A", "B", "C"]), "three tags pick");
  ok(!toggleTag(picked, "D") && same(picked, ["A", "B", "C"]), "a fourth is refused");
  ok(toggleTag(picked, "B") && same(picked, ["A", "C"]), "picking again unpicks");
}

// ---- Tab among the tag chips: disabled chips (three already picked) cannot take focus; -1 = the caption
{
  // six chips, 2, 3 and 5 picked: the rest are disabled
  const en = [false, true, true, false, true, false];
  ok(chipStep(en, 1, 1) === 2 && chipStep(en, 2, 1) === 4, "Tab skips a disabled chip to the next picked one");
  ok(chipStep(en, 4, 1) === -1, "Tab past the last enabled chip goes to the caption, not a disabled chip");
  ok(chipStep(en, 4, -1) === 2 && chipStep(en, 1, -1) === -1, "Shift+Tab skips back, and from the first enabled chip reaches the caption");
  ok(chipStep([true, true], 0, 1) === 1 && chipStep([true, true], 1, 1) === -1, "with nothing disabled: chip to chip, then the caption");
  // focus on chip 1, then 2, 3 and 4 picked: chip 1 is disabled under the focus
  ok(chipRefuge([false, true, true, true, false, false], 0) === 1, "a focused chip disabled by a number key hands focus to the next enabled chip");
  ok(chipRefuge([true, true, true, false, false, false], 5) === 2, "... or the previous one when none follows");
  ok(chipRefuge([false, false], 0) === -1, "... or the caption when no chip can take it");
}

// ---- the banner queue
const cd = () => 0;
{
  const q = new Map();
  enqueue(q, { app: "feed", key: "feed.post", text: "Aino posted a photo", many: (n) => `${n} new photos`, item: 1 }, 0, 1);
  enqueue(q, { app: "feed", key: "feed.post", text: "Liisa posted a photo", many: (n) => `${n} new photos`, item: 2 }, 500, 2);
  enqueue(q, { app: "feed", key: "feed.post", text: "Pekka posted a photo", many: (n) => `${n} new photos`, item: 3 }, 1000, 3);
  ok(q.size === 1 && q.get("feed.post").text === "3 new photos" && q.get("feed.post").item === 3, "three posts in a moment are one line, opening the newest");
  ok(pickBanner(q, 1200, new Map(), cd, 1500) === null, "still gathering: no banner yet");
  ok(pickBanner(q, 2600, new Map(), cd, 1500)?.key === "feed.post", "gathered: the one line shows");
  ok(pickBanner(q, 2600, new Map([["feed.post", 0]]), () => 45_000, 1500) === null, "a key's cooldown holds its next banner back");
}
{
  const q = new Map();
  enqueue(q, { app: "feed", key: "feed.post", text: "Liisa posted a photo", item: 7 }, 0, 1);
  enqueue(q, { app: "scores", key: "scores", text: "New record" }, 100, 2);
  enqueue(q, { app: "feed", key: "feed.tag", text: "Aino tagged you in a photo", item: 8, prio: 1, drops: "feed.post" }, 5000, 3);
  const first = pickBanner(q, 9000, new Map(), cd, 1500);
  ok(first?.key === "feed.tag", "the tag line goes before older waiting lines");
  takeBanner(q, first);
  ok(!q.has("feed.tag") && !q.has("feed.post") && q.has("scores"), "showing it drops the waiting plain post line (never two lines about posts), not others");
  ok(pickBanner(q, 9000, new Map(), cd, 1500)?.key === "scores", "the rest still show in order");
}
{
  const q = new Map();
  enqueue(q, { app: "a", key: "a", text: "a" }, 0, 1);
  enqueue(q, { app: "b", key: "b", text: "b" }, 10, 2);
  ok(pickBanner(q, 5000, new Map(), cd, 1500)?.key === "a", "equal priority: the oldest first (as before)");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

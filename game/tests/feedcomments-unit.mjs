// Node unit checks for Frostagram comments: the text cleaning and limits the Worker applies (cleanComment,
// commentRefusal), the live ["c", …] push both ways round, and the comment tables on a database from before them.
import { build } from "esbuild";
import { DatabaseSync } from "node:sqlite";

const out = await build({
  stdin: {
    contents: `export * from "./src/net/feedProto.ts"; export * from "./worker/feedDb.ts";`,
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
const { cleanComment, commentRefusal, commentPush, readCommentPush, readPostPush } = M;
const { FEED_COMMENT_MAX, FEED_COMMENTS_PER_POST, FEED_COMMENT_GAP_MS, FEED_COMMENTS_PER_HOUR, FEED_COMMENT_PAGE } = M;
const { migrateFeed, LIST_SQL, postFromRow, COMMENTS_SQL, COMMENT_COUNT_SQL, commentFromRow, dropComments } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

ok(cleanComment("  Nice   snow!  ") === "Nice snow!", "spaces are squeezed and trimmed");
ok([...cleanComment("ä".repeat(500))].length === FEED_COMMENT_MAX, `a long comment is cut to ${FEED_COMMENT_MAX} characters`);
ok(cleanComment(42) === "" && cleanComment(null) === "" && cleanComment("   ") === "", "nothing to say is an empty comment");

const now = 10_000_000;
ok(commentRefusal([], 0, now) === "", "a first comment goes up");
ok(/one comment at a time/i.test(commentRefusal([now - FEED_COMMENT_GAP_MS + 1], 0, now)), "a second comment right away is refused");
ok(commentRefusal([now - FEED_COMMENT_GAP_MS], 0, now) === "", "... and allowed once the gap has passed");
{
  const hour = Array.from({ length: FEED_COMMENTS_PER_HOUR }, (_, i) => now - 60_000 - i * 1000);
  ok(/this hour/.test(commentRefusal(hour, 0, now)), `${FEED_COMMENTS_PER_HOUR} comments within the hour: no more`);
  ok(
    commentRefusal(
      hour.map((t) => t - 3_600_000),
      0,
      now,
    ) === "",
    "comments older than an hour do not count",
  );
}
ok(/enough comments/.test(commentRefusal([], FEED_COMMENTS_PER_POST, now)), `a post with ${FEED_COMMENTS_PER_POST} comments takes no more`);

const pushed = commentPush(41, "Aino", 3);
ok(same(pushed, ["c", 41, "Aino", 3]), "a comment is pushed as [c, post, nick, count]");
ok(JSON.stringify(["F", ...commentPush(999999999, "x".repeat(16), FEED_COMMENTS_PER_POST)]).length < 256, "the largest push fits the room relay's limit");
ok(same(readCommentPush(pushed), { post: 41, nick: "Aino", count: 3 }), "a new client reads it");
ok(
  readCommentPush(["c", "41", "Aino", 3]) === null && readCommentPush(["c", 41, "Aino", -1]) === null && readCommentPush(["c", 0, "Aino", 1]) === null,
  "bad ids or counts are dropped",
);
ok(readCommentPush(["c", 41, "<b>Aino</b>", 1]).nick === "bAinob", "the nick is cleaned like a nick");
ok(readCommentPush(["p", 41, "Aino"]) === null && readCommentPush(["l", 41, "Aino", 3]) === null, "posts and likes are not comments");
ok(readPostPush(pushed) === null, "the post reader ignores a comment push");
{
  // the feed client before comments: only "p" and "l" pushes did anything
  const old = (m) => (m[0] === "p" && typeof m[1] === "number" ? "post" : m[0] === "l" && typeof m[1] === "number" && typeof m[3] === "number" ? "like" : null);
  ok(old(pushed) === null, "an old client ignores a comment push");
}

{
  const db = new DatabaseSync(":memory:");
  const exec = (sql, ...args) => {
    const st = db.prepare(sql);
    return st.columns().length ? st.all(...args) : (st.run(...args), []);
  };
  // a database as written before comments (and before tags)
  exec(`CREATE TABLE posts(
      id INTEGER PRIMARY KEY AUTOINCREMENT, ts INTEGER NOT NULL, who TEXT NOT NULL, nick TEXT NOT NULL, col INTEGER NOT NULL,
      cap TEXT NOT NULL, filter TEXT NOT NULL, place TEXT NOT NULL, gtime TEXT NOT NULL, img BLOB NOT NULL,
      likes INTEGER NOT NULL DEFAULT 0, reports INTEGER NOT NULL DEFAULT 0, hidden INTEGER NOT NULL DEFAULT 0)`);
  exec(`CREATE TABLE likes(post INTEGER NOT NULL, who TEXT NOT NULL, PRIMARY KEY(post, who))`);
  exec(`CREATE TABLE flags(post INTEGER NOT NULL, who TEXT NOT NULL, kind INTEGER NOT NULL, PRIMARY KEY(post, who))`);
  const insertPost = (who, nick) =>
    exec(
      `INSERT INTO posts(ts, who, nick, col, cap, filter, place, gtime, img) VALUES(?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      1000,
      who,
      nick,
      1,
      "",
      "Raw",
      "Levi",
      "",
      Buffer.from([0xff, 0xd8]),
    );
  insertPost("k1", "Aino");
  insertPost("k2", "Kalle");
  migrateFeed(exec);
  migrateFeed(exec);
  ok(
    ["comments", "cflags", "commentlog"].every((t) => exec(`SELECT name FROM sqlite_master WHERE name = ?`, t).length === 1),
    "migrating adds the comment tables (twice is harmless)",
  );
  const list = () => exec(LIST_SQL, "me", "me", 0, 0, "me", 10).map(postFromRow);
  ok(
    list().every((p) => !("comments" in p)),
    "posts without comments list with no comments field, as before",
  );
  const add = (post, who, nick, text) =>
    exec(`INSERT INTO comments(post, ts, who, nick, col, text) VALUES(?, ?, ?, ?, ?, ?)`, post, 2000, who, nick, 0x3366cc, text);
  add(1, "me", "Liisa", "first");
  add(1, "k2", "Kalle", "second");
  add(2, "k1", "Aino", "on Kalle's");
  const byId = Object.fromEntries(list().map((p) => [p.id, p]));
  ok(byId[1].comments === 2 && byId[2].comments === 1, "the feed lists each post's comment count");
  const thread = (post, who = "me") => exec(COMMENTS_SQL, who, post, who).map(commentFromRow).reverse();
  ok(
    same(
      thread(1).map((c) => c.text),
      ["first", "second"],
    ),
    "a thread reads oldest first",
  );
  ok(thread(1)[0].mine && !thread(1)[1].mine && thread(1)[0].nick === "Liisa" && thread(1)[0].col === 0x3366cc, "my own comment is marked mine");
  exec(`INSERT INTO cflags(comment, who) VALUES(?, ?)`, 2, "me");
  ok(
    same(
      thread(1).map((c) => c.text),
      ["first"],
    ),
    "a comment I reported is gone for me",
  );
  ok(
    same(
      thread(1, "k9").map((c) => c.text),
      ["first", "second"],
    ),
    "... but not for others",
  );
  exec(`UPDATE comments SET hidden = 1 WHERE id = 2`);
  ok(Number(exec(COMMENT_COUNT_SQL, 1)[0].n) === 1 && list().find((p) => p.id === 1).comments === 1, "a comment hidden by reports leaves the count");
  for (let i = 0; i < FEED_COMMENT_PAGE + 5; i++) add(2, "k1", "Aino", `n${i}`);
  const long = thread(2);
  ok(
    long.length === FEED_COMMENT_PAGE && long.at(-1).text === `n${FEED_COMMENT_PAGE + 4}`,
    `a long thread shows its newest ${FEED_COMMENT_PAGE}, oldest of them first`,
  );
  dropComments(exec, 1, true);
  ok(thread(1).length === 0 && exec(`SELECT * FROM cflags`).length === 0 && thread(2).length > 0, "deleting a post drops its comments and their reports only");
  dropComments(exec, 2, false);
  ok(exec(`SELECT * FROM comments`).length === 0, "rotating old posts out drops their comments");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

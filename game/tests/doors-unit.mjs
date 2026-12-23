import { clock, endlessBody, loadWorker, memorySql, surroundings } from "./helpers/worker.mjs";

const W =
  await loadWorker(`export { Feed } from "./worker/feed.ts"; export { netLimits } from "./worker/feedLimits.ts"; export { DEFAULT_ROOM } from "./src/net/protocol.ts"; export { FEED_REPORT_HIDE } from "./src/net/feedProto.ts";
  export * from "./worker/scores.ts"; export { Saves, NEW_PER_DAY } from "./worker/saves.ts"; export { default as worker } from "./worker/index.ts";
  export { fbOver } from "./worker/stats.ts"; export { liveWeather } from "./worker/liveWeather.ts"; export { packRun } from "./src/ghost/proto.ts";
  export { Buckets, netOf, readCapped } from "./worker/limits.ts"; export { Quota, DAY_MS } from "./worker/quota.ts"; export { RoomBook, ROOMS_TOLD } from "./worker/roomBook.ts";
  export { migrateFeed, POST_REPORTS_SQL, UNCOUNTED } from "./worker/feedDb.ts"; export { COURSES } from "./src/dayrun/plan.ts"; export { dayOf } from "./src/daily/clock.ts";
  export { default as pistes } from "./worker/ghost-pistes.json"; export { VISITS_DAY_MAX } from "./src/hut/proto.ts";`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
// a network is kept as 16 bits of a salted hash: a random salt lets two of this test's addresses share a count now and then
let salts = 0;
crypto.randomUUID = () => `doors-${salts++}`;
const time = clock(Date.UTC(2026, 11, 28, 9));
const HOUR = 3_600_000;
const key = (n) => `k${String(n).padStart(31, "0")}`;
const count = (list, status) => list.filter((r) => r.status === status).length;

{
  const { netOf } = W;
  ok(netOf("192.0.2.7") === "192.0.2.7" && netOf("::ffff:192.0.2.7") === "192.0.2.7" && netOf(null) === "local", "an IPv4 address is its own network");
  ok(
    netOf("2001:db8:1:2:aaaa::1") === netOf("2001:db8:1:2:bbbb:1:2:3") && netOf("2001:db8:1:2::1") === netOf("2001:DB8:1:fe::9"),
    "one home's IPv6 addresses are one network",
  );
  ok(
    netOf("2001:db8:1:200::1") !== netOf("2001:db8:1:100::1") && netOf("2001:db8::1") !== netOf("2001:db9::1") && netOf("::1") !== netOf("1::"),
    "different homes are not",
  );
}

{
  const b = new W.Buckets(100);
  const all = Array.from({ length: 5 }, () => b.take("a", 3, 1000, 0));
  ok(all.join() === "true,true,true,false,false" && !b.take("a", 3, 1000, 999) && b.take("a", 3, 1000, 2000), "a bucket empties and fills again with time");
  ok(b.take("b", 1, 1000, 0, 0) && b.take("b", 1, 1000, 0) && !b.take("b", 1, 1000, 0, 0), "asking whether something is left uses nothing");
  b.take("busy", 1, 1e9, 5000);
  for (let i = 0; i < 300; i++) {
    b.take(`other${i}`, 1, 1e9, 5000);
    b.take("busy", 1, 1e9, 5000);
  }
  ok(b.size === 100 && !b.take("busy", 1, 1e9, 5000), "many others do not make a busy one forgotten");
}

{
  const { body, at } = endlessBody();
  const got = await W.readCapped(new Request("https://x/", { method: "POST", body, duplex: "half" }), 100_000);
  ok(got === null && at.read < 300_000, `a body that does not say its length is dropped at the limit (${at.read} bytes read)`);
  const fine = await W.readCapped(new Request("https://x/", { method: "POST", body: "päivää" }), 100);
  ok(fine === "päivää", "a small one arrives whole");
}

{
  const { sql, db } = memorySql();
  const exec = (q, ...a) => sql.exec(q, ...a).toArray();
  const from = (ip) => new Request("https://x/", { headers: { "cf-connecting-ip": ip } });
  const q = new W.Quota(exec);
  const tag = await q.tag(from("192.0.2.7"), "photos");
  ok(/^[0-9a-f]{4}$/.test(tag) && tag !== (await q.tag(from("192.0.2.7"), "comments")), "a network is kept as four hex digits, others for each use");
  const now = Date.now();
  ok(q.spend("photos", tag, 2, now) && q.spend("photos", tag, 2, now) && !q.spend("photos", tag, 2, now), "a day's count runs out");
  const woken = new W.Quota(exec);
  ok((await woken.tag(from("192.0.2.7"), "photos")) === tag && !woken.spend("photos", tag, 2, now + HOUR), "and is still run out after the object has slept");
  ok(woken.spend("photos", tag, 2, now + W.DAY_MS + 1), "the next day it starts again");
  woken.spend("photos", "ffff", 2, now + 3 * W.DAY_MS);
  ok(db.prepare("SELECT COUNT(*) AS n FROM quota").get().n === 1, "old counts are thrown away");
}

{
  const { sql, count: did } = memorySql();
  const exec = (q, ...a) => sql.exec(q, ...a).toArray();
  const book = new W.RoomBook(exec);
  const now = Date.now();
  book.seen(W.DEFAULT_ROOM, "home", now);
  const first = did.writes;
  for (let i = 0; i < 50; i++) book.seen(W.DEFAULT_ROOM, "home", now + i * 1000);
  ok(first === 1 && did.writes === 1, "looking again and again writes the room down once");
  new W.RoomBook(exec).seen(W.DEFAULT_ROOM, "home", now + 60_000);
  ok(did.writes === 1, "also after the object has slept");
  for (let i = 0; i < 100; i++) book.seen(`made-up-${i}`, "elsewhere", now + 2000 + i);
  ok(
    book.told(now + 3000).length < W.ROOMS_TOLD && book.told(now + 3000)[0] === W.DEFAULT_ROOM,
    "one network names a few rooms, and the common room always hears first",
  );
  book.seen(W.DEFAULT_ROOM, "home", now + 30 * 60_000);
  ok(did.writes > 1 && book.told(now + 2.2 * HOUR).join() === W.DEFAULT_ROOM, "a room somebody still plays in stays, the others go after two hours");
}

const JPEG = (() => {
  const b = new Uint8Array(400);
  b.set([0xff, 0xd8, 0xff, 0xc0, 0, 17, 8, 1, 0, 1, 0, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1, 0xff, 0xd9]);
  return Buffer.from(b).toString("base64");
})();

function feedAt() {
  const at = surroundings();
  let feed = new W.Feed(at.ctx, at.env);
  const call = async (method, path, { k = 1, ip = "192.0.2.1", body, room = "levi" } = {}) => {
    const res = await feed.fetch(
      new Request(`https://x/api/feed${path}?room=${room}`, {
        method,
        headers: { "x-feed-key": key(k), "cf-connecting-ip": ip },
        body: body && JSON.stringify(body),
      }),
    );
    return { status: res.status, ...(await res.json().catch(() => ({}))) };
  };
  const photo = (o) => call("POST", "/", { ...o, body: { img: JPEG, nick: `Aino${o?.k ?? ""}`, cap: "", filter: "Raw" } });
  return { ...at, call, photo, sleep: () => (feed = new W.Feed(at.ctx, at.env)) };
}

{
  const f = feedAt();
  const { post } = await f.photo({ k: 1 });
  const report = (k, ip) => f.call("POST", `/${post.id}/flag`, { k, ip, body: { kind: "report" } });
  let last;
  for (let k = 2; k < 8; k++) last = await report(k, "192.0.2.9");
  ok(last.status === 200 && !last.hidden, "many reports from one network count as one");
  await report(20, "2001:db8:1:2::1");
  ok(!(await report(21, "2001:db8:1:2:ffff::9")).hidden, "also when the address changes inside one home's range");
  ok((await report(22, "198.51.100.4")).hidden, `${W.FEED_REPORT_HIDE} networks hide a photo`);
  ok((await f.call("GET", "/", { k: 50 })).posts.length === 0, "and then nobody sees it");
  const own = (await f.photo({ k: 60, ip: "198.51.100.60" })).post;
  const theirs = await f.call("DELETE", `/${own.id}`, { k: 61, ip: "198.51.100.61" });
  ok(theirs.status === 404 && (await f.call("GET", "/", { k: 50 })).posts.length === 1, "nobody can delete another player's photo");
  const mine = await f.call("DELETE", `/${own.id}`, { k: 60, ip: "198.51.100.60" });
  ok(mine.status === 200 && (await f.call("GET", "/", { k: 50 })).posts.length === 0, "the one who took it can");
  const flags = f.db.prepare("SELECT net FROM flags").all();
  ok(
    flags.every((r) => /^[0-9a-f]{4}$/.test(r.net)),
    "no address is kept",
  );
}

{
  const f = feedAt();
  const { post } = await f.photo({ k: 1 });
  const { comment } = await f.call("POST", `/${post.id}/comments`, { k: 2, body: { text: "hei", nick: "Pasi" } });
  const report = (k, ip) => f.call("POST", `/${post.id}/comments/${comment.id}/flag`, { k, ip });
  let last;
  for (let k = 3; k < 9; k++) last = await report(k, "192.0.2.9");
  ok(last.status === 200 && !last.hidden, "comments: many reports from one network count as one");
  ok((await f.call("GET", `/${post.id}/comments`, { k: 3 })).comments.length === 0, "who reported does not see it any more");
  await report(20, "192.0.2.10");
  ok((await report(21, "192.0.2.11")).hidden, "three networks hide it for all");
}

{
  const f = feedAt();
  const lim = W.netLimits({});
  const ids = [];
  for (let i = 0; i < 4; i++) {
    ids.push((await f.photo({ k: 1, ip: "192.0.2.1" })).post.id);
    time.pass(31_000);
  }
  const likes = [];
  for (let k = 100; k < 130; k++) {
    likes.push(await f.call("POST", `/${ids[0]}/like`, { k, ip: "192.0.2.9" }));
    time.pass(2100);
  }
  ok(count(likes, 200) === lim.ipLikesPerPost && likes.at(-1).status === 429, "one network gives a photo ten likes, not more");
  ok((await f.call("POST", `/${ids[0]}/like`, { k: 200, ip: "192.0.2.10" })).liked === true, "the next network still can");
  f.told.length = 0;
  for (let i = 0; i < 6; i++) {
    await f.call("POST", `/${ids[1]}/like`, { k: 300, ip: "192.0.2.11" });
    time.pass(2100);
  }
  ok(f.told.length === 1, "liking on and off is told once");
  const burst = [];
  for (let k = 400; k < 460; k++) burst.push(await f.call("POST", `/${ids[2]}/flag`, { k, ip: "192.0.2.12", body: { kind: "hide" } }));
  ok(count(burst, 200) === lim.ipActs && count(burst, 429) === 60 - lim.ipActs, "new keys do not get around the limit on actions");
}

{
  const f = feedAt();
  const lim = W.netLimits({});
  const all = [];
  for (let k = 1; k <= 90; k++) {
    all.push(await f.photo({ k }));
    time.pass(5 * 60_000);
    f.sleep();
  }
  ok(count(all, 201) === lim.ipPerDay, `one network fills ${lim.ipPerDay} of the 200 photos a day, also when the object sleeps in between`);
  ok(/today/.test(all.at(-1).error) && (await f.photo({ k: 500, ip: "192.0.2.2" })).status === 201, "it hears why, and others can still post");
  const g = feedAt();
  const same = await Promise.all(Array.from({ length: 8 }, () => g.photo({ k: 1 })));
  ok(count(same, 201) === 1, "photos sent at the same moment count one after the other");
  const { body } = endlessBody();
  const res = await new W.Feed(g.ctx, g.env).fetch(
    new Request("https://x/api/feed/", { method: "POST", headers: { "x-feed-key": key(9) }, body, duplex: "half" }),
  );
  ok(res.status === 413, "a photo without an end is refused");
}

{
  const f = feedAt();
  const lim = W.netLimits({});
  const { post } = await f.photo({ k: 1 });
  const all = [];
  for (let k = 1; k <= 60; k++) {
    all.push(await f.call("POST", `/${post.id}/comments`, { k, body: { text: `hei ${k}`, nick: "Pasi" } }));
    time.pass(2100);
  }
  ok(count(all, 201) === lim.ipCommentsPerPost && /Leave some room/.test(all.at(-1).error), "one network cannot fill a photo's comments");
  const said = new Set();
  for (let p = 0; p < 8; p++) {
    const other = (await f.photo({ k: 70 + p, ip: `198.51.100.${p}` })).post.id;
    for (let k = 1; k <= 42; k++) {
      const r = await f.call("POST", `/${other}/comments`, { k: 1000 + p * 100 + k, body: { text: "hei", nick: "Pasi" } });
      if (r.error) said.add(r.error);
      time.pass(31_000);
    }
  }
  ok(said.has("Lots of comments from your network today. Try again tomorrow."), "and after 300 in a day it is told to come back tomorrow");
}

{
  const { db, sql } = memorySql();
  const exec = (q, ...a) => sql.exec(q, ...a).toArray();
  db.exec(`CREATE TABLE flags(post INTEGER NOT NULL, who TEXT NOT NULL, kind INTEGER NOT NULL, PRIMARY KEY(post, who));
    CREATE TABLE cflags(comment INTEGER NOT NULL, who TEXT NOT NULL, PRIMARY KEY(comment, who));
    INSERT INTO flags VALUES(1, 'a', 1), (1, 'b', 1);`);
  W.migrateFeed(exec);
  W.migrateFeed(exec);
  db.exec(`INSERT INTO flags(post, who, kind) VALUES(1, 'c', 0); INSERT INTO cflags(comment, who) VALUES(1, 'a')`);
  ok(db.prepare(W.POST_REPORTS_SQL).get(1).n === 2, "older reports still count, and the older server can still write");
}

function scoresAt() {
  const at = surroundings();
  let scores = new W.Scores(at.ctx, at.env);
  const call = async (method, path, { k = 1, ip = "192.0.2.1", body, q = "" } = {}) => {
    const res = await scores.fetch(
      new Request(`https://x/api/scores${path}?c=c1${q}`, {
        method,
        headers: { "x-score-key": key(k), "cf-connecting-ip": ip },
        body: body && JSON.stringify(body),
      }),
    );
    return { status: res.status, ...(await res.json()) };
  };
  return { ...at, call, sleep: () => (scores = new W.Scores(at.ctx, at.env)) };
}

{
  const s = scoresAt();
  const run = s.sql.exec;
  let scans = 0;
  s.sql.exec = (q, ...a) => {
    if (/^DELETE FROM scores WHERE period/.test(q)) scans++;
    return run(q, ...a);
  };
  const put = (v) => s.call("POST", "/", { body: { nick: "Aino", c: "c1", s: [["ski.speed", v, ""]] } });
  const periods = () =>
    s.db
      .prepare("SELECT period FROM scores ORDER BY period")
      .all()
      .map((r) => r.period);
  await put(90);
  const first = scans;
  const old = periods();
  for (let i = 1; i <= 5; i++) {
    time.pass(3 * HOUR);
    s.sleep();
    ok((await put(90 + i)).res[0].ok, `a record after sleep ${i} is taken`);
  }
  ok(first === 2 && scans === first, "waking up does not look through all the records again");
  time.pass(20 * 24 * HOUR);
  s.sleep();
  await put(99);
  ok(scans === 2 * first, "more than a day later it does");
  ok(
    old.length === 3 &&
      periods()
        .filter((p) => old.includes(p))
        .join() === "a",
    "days and weeks that are over are still thrown away",
  );
}

{
  const s = scoresAt();
  const put = (k, v, ip) => s.call("POST", "/", { k, ip, body: { nick: "Aino", c: "c1", s: [["ski.speed", v, ""]] } });
  await put(1, 90, "192.0.2.50");
  const all = [];
  for (let k = 100; k < 230; k++) {
    all.push(await put(k, 200));
    time.pass(4000);
  }
  ok(count(all, 200) === W.NET_NAMES_PER_DAY && /new names/.test(all.at(-1).error), "one network brings a few new names a day to the boards");
  const board = await s.call("GET", "/board", { k: 1, q: "&b=ski.speed&p=a" });
  ok(board.me?.value === 90, "so it cannot push the others off");
  ok((await put(100, 210)).status === 200, "a name that is already there goes on");
  const quick = [];
  for (let k = 300; k < 380; k++) quick.push(await put(k, 100, "192.0.2.60"));
  ok(/in a bit/.test(quick.at(-1).error), "new keys do not get around the limit on records");
}

const PISTE = "piste33513164";
const LEN = W.pistes[PISTE];
const ride = (metres, seconds, from = 0) => {
  const n = Math.ceil(seconds * 4) + 1;
  const at = (i) => from + ((metres - from) * i) / (n - 1);
  return { t: seconds, r: W.packRun({ time: seconds, d: Array.from({ length: n }, (_, i) => [0, at(i), 0, at(i), 0, 0]).flat() }) };
};

{
  const s = scoresAt();
  const send = (k, run, ip) => s.call("POST", "/ghost", { k, ip, body: { p: PISTE, nick: "Aino", ...run } });
  ok((await send(1, ride(LEN, LEN / 40))).ok === true, `a run down the whole ${LEN} m is taken`);
  ok((await send(2, ride(120, 6))).status === 400, "a run that ends far above the bottom is not");
  ok((await send(3, ride(LEN, LEN / 50))).status === 400, "nor one that is faster than skis go");
  time.pass(60_000);
  ok((await send(4, ride(LEN, 30, 100))).status === 400, "nor one that starts 100 m down");
  const all = [];
  for (let k = 10; k < 30; k++) {
    all.push(await send(k, ride(LEN, 16.9 - (k - 10) * 0.05), "192.0.2.9"));
    time.pass(6000);
  }
  ok(count(all, 200) === W.NET_GHOSTS_PER_PISTE, "one network keeps a few ghosts on a piste, not all ten");
  ok(
    (await s.call("GET", "/ghost", { k: 1, q: `&p=${PISTE}` })).rows.some((r) => r[4] === 1),
    "the first skier is still there",
  );
  const better = [];
  for (let i = 0; i < 6; i++) {
    better.push(await send(10, ride(LEN, 15.8 - i * 0.05), "192.0.2.9"));
    time.pass(21_000);
  }
  ok(
    better.every((r) => r.ok),
    "who already has a ghost there goes on improving it",
  );
  time.pass(W.DAY_MS);
  for (let i = 0; i < 12; i++) await send(50 + i, ride(LEN, 15.5 - i * 0.02), `198.51.100.${i}`);
  const slow = await send(70, ride(LEN, 60), "198.51.100.70");
  ok(slow.status === 200 && slow.ok === false && slow.rank === 0, "a run slower than all ten is answered and not kept");
}

{
  const s = scoresAt();
  const course = W.COURSES.find((c) => c.rule === "time");
  const run = ride(course.m, 40);
  const all = [];
  for (let k = 1; k <= 80; k++) {
    all.push(await s.call("POST", "/dayrun", { k, body: { d: W.dayOf(Date.now()), k: course.id, v: 40, nick: "Aino", ...run } }));
    time.pass(6000);
  }
  ok(count(all, 200) === W.NET_DAYRUNS_PER_DAY && all.at(-1).status === 429, "one network cannot fill the table of the day's run");
  time.pass(60_000);
  const again = await s.call("POST", "/dayrun", { k: 1, body: { d: W.dayOf(Date.now()), k: course.id, v: 40, nick: "Aino", ...run } });
  ok(again.status === 200 && again.me.score === 40, "a run sent twice is answered all the same");
}

{
  const s = scoresAt();
  const hut = (k, body) => s.call("POST", "/hut", { k, body: { nick: "Aino", ...body } });
  for (let k = 200; k < 260; k++) {
    await hut(k, { a: "sign", line: 9999 });
    time.pass(2100);
  }
  ok((await hut(1, { a: "stack", n: 1 })).done === 1, "acts that do nothing use up no visits");
  const all = [];
  for (let k = 2; k <= 60; k++) {
    time.pass(2100);
    all.push(await hut(k, k % 2 ? { a: "stack", n: 1 } : { a: "light" }));
  }
  const visits = s.db.prepare("SELECT COUNT(*) AS n FROM hut WHERE who <> 'warden'").get().n;
  ok(visits <= W.NET_HUT_PER_DAY && W.NET_HUT_PER_DAY < W.VISITS_DAY_MAX / 2, `one network cannot fill the hut's book (${visits} rows)`);
}

{
  const s = scoresAt();
  const put = (k, v, ip) => s.call("POST", "/", { k, ip, body: { nick: "Aino", c: "c1", s: [["ski.speed", v, ""]] } });
  for (let k = 0; k < 100; k++) await put(1000 + k, 150, `198.51.100.${k}`);
  for (let i = 0; i < 60; i++) {
    await put(1, 50 + i / 10);
    time.pass(6000);
  }
  ok((await put(2, 160)).res[0].r.a === 1, "somebody who never gets on a full board uses up no names");
}

{
  const f = feedAt();
  const lim = W.netLimits({});
  const now = Date.now();
  const add = f.db.prepare("INSERT INTO posts(ts, who, nick, col, cap, filter, place, gtime, img) VALUES(?, 'x', 'Pasi', 0, '', 'Raw', '', '', x'00')");
  for (let i = 0; i < 25; i++) add.run(now);
  f.db.exec("INSERT INTO comments(post, ts, who, nick, col, text) SELECT id, ts, who, nick, 0, 'hei' FROM posts WHERE id <= 2");
  for (let id = 1; id <= 25; id++) {
    await f.call("POST", `/${id}/flag`, { k: 1, body: { kind: "hide" } });
    await f.call("POST", `/${id}/flag`, { k: 1, body: { kind: "report" } });
    time.pass(5000);
  }
  ok(f.db.prepare("SELECT SUM(kind) AS n FROM flags").get().n === lim.ipReportsPerDay, "hide first and report later counts, up to a network's day");
  await f.call("POST", "/1/comments/1/flag", { k: 1 });
  ok(f.db.prepare("SELECT net FROM cflags").get().net === W.UNCOUNTED, "past that a comment is hidden for its reporter only");
  time.pass(W.DAY_MS);
  await f.call("POST", "/1/comments/1/flag", { k: 1 });
  ok(f.db.prepare("SELECT net FROM cflags").get().net !== W.UNCOUNTED, "and can be reported the next day");
}

{
  const f = feedAt();
  for (let i = 0; i < 25; i++) {
    time.pass(1000);
    await f.call("GET", "/", { k: 2, ip: `198.51.100.${i}`, room: `room-${i}` });
  }
  f.told.length = 0;
  await f.call("POST", "/", { k: 1, room: "ours", body: { img: JPEG, nick: "Aino" } });
  ok(f.told.length === W.ROOMS_TOLD && f.told.some(([room]) => room === "ours"), "the sender's own room always hears the news, however many others there are");
}

{
  const at = surroundings();
  let saves = new W.Saves(at.ctx, at.env);
  const ABC = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
  const code = (n) => `${ABC[n >> 5]}${ABC[n & 31]}`.padStart(20, "0");
  const put = async (n, { ip = "192.0.2.1", base = 0, body } = {}) => {
    const init = body ? { body, duplex: "half" } : { body: JSON.stringify({ base, data: "abc", sum: "0".repeat(32) }) };
    const res = await saves.fetch(new Request("https://x/api/save", { method: "PUT", headers: { "x-save-key": code(n), "cf-connecting-ip": ip }, ...init }));
    return { status: res.status, ...(await res.json()) };
  };
  const all = [];
  for (let n = 1; n <= 60; n++) {
    all.push(await put(n));
    time.pass(7 * 60_000);
    saves = new W.Saves(at.ctx, at.env);
  }
  ok(count(all, 200) === W.NEW_PER_DAY && all.at(-1).status === 429, "one network makes 40 new backups a day, also when the object sleeps in between");
  ok((await put(1, { base: 1 })).rev === 2 && (await put(99, { ip: "192.0.2.2" })).rev === 1, "backups that exist go on, and so do others' new ones");
  ok((await put(98, { ip: "192.0.2.3", body: endlessBody().body })).status === 413, "a backup without an end is refused");
  const get = async (n) =>
    (await saves.fetch(new Request("https://x/api/save", { headers: { "x-save-key": code(n), "cf-connecting-ip": "192.0.2.5" } }))).json();
  const newer = { base: 1, data: "newer", sum: "1".repeat(32) };
  await put(99, { ip: "192.0.2.2", body: JSON.stringify(newer) });
  const stored = await get(99);
  ok(stored.rev === 2 && stored.data === "newer" && stored.sum === newer.sum, "a restore gets the newest backup");
  const old = await put(99, { ip: "192.0.2.2", base: 1 });
  ok(old.stale && old.rev === 2 && (await get(99)).data === "newer", "one made from an older copy does not replace it");
  at.sql.databaseSize = 9e8;
  ok(
    (await put(97, { ip: "192.0.2.4" })).status === 507 && (await put(1, { base: 2, ip: "192.0.2.4" })).rev === 3,
    "when the store is full only new backups are refused",
  );
  const kept = () =>
    at.db
      .prepare("SELECT id FROM saves")
      .all()
      .map((r) => r.id);
  time.pass(200 * 24 * HOUR);
  const before = kept().length;
  await put(1, { base: 3, ip: "192.0.2.4" });
  const [{ id }] = at.db.prepare("SELECT id FROM saves ORDER BY at DESC LIMIT 1").all();
  time.pass(201 * 24 * HOUR);
  const refused = await put(96, { ip: "192.0.2.5" });
  ok(refused.status === 507 && before > 1 && kept().join() === id, "a refused new backup clears out those unused for over a year, and no other");
}

{
  const sent = [];
  const box = { idFromName: (n) => n, get: () => ({ fetch: async (r) => (sent.push(r), new Response("{}")) }) };
  const env = { FEED: box, SCORES: box, SAVES: box, ROOMS: box };
  const ask = (path, { ip = "192.0.2.1", origin, method = "GET", ...rest } = {}) => {
    const headers = new Headers({ "cf-connecting-ip": ip, ...rest.headers });
    if (origin) headers.set("origin", origin);
    return W.worker.fetch(new Request(`https://game.test${path}`, { method, headers }), env, { waitUntil() {} });
  };
  const all = [];
  for (let i = 0; i < 400; i++) all.push(await ask(["/api/feed", "/api/scores/summary", "/api/save"][i % 3]));
  ok(
    sent.length === 300 && all.at(-1).status === 429 && /network/.test((await all.at(-1).json()).error),
    "past 300 quick questions the network waits, and the stores are left alone",
  );
  ok((await ask("/api/feed", { ip: "192.0.2.2" })).status === 200, "the others do not");
  for (const path of ["/api/feed", "/api/scores/board", "/api/save"]) {
    const theirs = await ask(path, { ip: "192.0.2.3", origin: "https://elsewhere.test" });
    const ours = await ask(path, { ip: "192.0.2.3", origin: "https://game.test" });
    const first = await ask(path, { ip: "192.0.2.3", origin: "https://game.test", method: "OPTIONS" });
    ok(
      theirs.status === 403 && ours.status === 200 && ours.headers.get("access-control-allow-origin") === "https://game.test",
      `${path}: only our own page may ask`,
    );
    ok(first.status === 204 && /x-(feed|score|save)-key/.test(first.headers.get("access-control-allow-headers")), `${path}: and is told how`);
  }
  const socket = () => ask("/api/ws?room=levi", { ip: "192.0.2.5", headers: { upgrade: "websocket" } });
  const opened = [];
  for (let i = 0; i < 100; i++) opened.push(await socket());
  ok(count(opened, 429) === 20, "one network opens 80 connections at once, not more");
  time.pass(5000);
  ok((await socket()).status === 200, "and soon again");
}

{
  const env = { STATS_KEY: "right", ROOMS: { idFromName: (n) => n, get: () => ({ fetch: async () => Response.json({}) }) } };
  crypto.subtle.timingSafeEqual ??= (a, b) => Buffer.from(a).equals(Buffer.from(b));
  const ask = (k, ip) =>
    W.worker.fetch(new Request("https://game.test/api/stats", { headers: { authorization: `Bearer ${k}`, "cf-connecting-ip": ip } }), env, {});
  const own = [];
  for (let i = 0; i < 30; i++) own.push(await ask("right", "192.0.2.1"));
  ok(count(own, 200) === 30, "the owner may open the page as often as they like");
  const tries = [];
  for (let i = 0; i < 20; i++) tries.push(await ask(`wrong${i}`, "192.0.2.2"));
  ok(count(tries, 401) === 10 && count(tries, 429) === 10 && (await ask("right", "192.0.2.2")).status === 429, "guessing the key stops after ten tries");
}

{
  const all = Array.from({ length: 100 }, () => (time.pass(10 * 60_000), W.fbOver("192.0.2.1", Date.now())));
  const through = all.filter((over) => !over).length;
  ok(through >= 12 && through <= 24, `one network sends about a dozen words of feedback a day (${through} in 17 hours)`);
}

{
  let asked = 0;
  let up = false;
  const real = globalThis.fetch;
  globalThis.fetch = async () => {
    asked++;
    if (!up) throw new Error("down");
    return Response.json({ current: { temperature_2m: -12 } });
  };
  globalThis.caches = { default: { match: async () => undefined, put: async () => {} } };
  const ctx = { waitUntil() {} };
  const many = [];
  for (let i = 0; i < 20; i++) many.push(await W.liveWeather(ctx));
  ok(asked === 1 && many.every((r) => r.status === 204), "while the weather service is down it is asked once a minute, not by every player");
  up = true;
  time.pass(61_000);
  ok((await (await W.liveWeather(ctx)).json()).tempC === -12 && (await W.liveWeather(ctx)).status === 200 && asked === 2, "and the weather comes back");
  globalThis.fetch = real;
}

time.stop();
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

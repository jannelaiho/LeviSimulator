import { build } from "./helpers/build.mjs";
import { DatabaseSync } from "node:sqlite";
import { readFileSync } from "node:fs";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();

const out = await build({
  stdin: {
    contents: `export * from "./src/hut/proto.ts"; export * from "./src/hut/lines.ts"; export * from "./src/hut/rules.ts"; export * from "./src/hut/place.ts";
      export * from "./src/hut/layout.ts"; export * from "./src/hut/book.ts"; export * from "./worker/hutDb.ts"; export { HutClient } from "./src/hut/client.ts"; export { tickStats } from "./src/sim/stats.ts";
      export { CHOP_EMOTE, CHOP_S, HIT_AT, lifted } from "./src/hut/pose.ts"; export { remoteEmote, remoteEmoteFor, emoteToBits } from "./src/player/emotes.ts";
      export { newState, serialize, deserialize } from "./src/sim/state.ts"; export { applyCommand } from "./src/sim/commands.ts";
      export { makeCollider } from "./src/interiors/layout.ts"; export { dayOf } from "./src/daily/clock.ts"; export { Scores } from "./worker/scores.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  plugins: [
    {
      name: "cloudflare",
      setup(b) {
        b.onResolve({ filter: /^cloudflare:workers$/ }, (a) => ({ path: a.path, namespace: "cf" }));
        b.onLoad({ filter: /.*/, namespace: "cf" }, () => ({
          contents: "export class DurableObject { constructor(ctx, env) { this.ctx = ctx; this.env = env; } }",
        }));
      },
    },
  ],
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

function openDb() {
  const file = new DatabaseSync(":memory:");
  const exec = (q, ...a) => file.prepare(q).all(...a);
  M.migrateHut(exec);
  return exec;
}

const DAY = 20_800;
const T0 = 1_000_000_000;
let now = T0;
let day = DAY;
let db = openDb();
let book = new M.HutBook(db);
const newBook = () => {
  db = openDb();
  book = new M.HutBook(db);
};
const act = (who, a) => book.act(a, { who, nick: who, day, now: (now += 1000) });
const read = (who = "") => book.read(who, day, now);
const light = { a: "light" };
const stack = (n) => ({ a: "stack", n });
const PROUD = M.linesFor(true)[0];
const EXCUSE = M.linesFor(false)[0];
const sign = (line) => ({ a: "sign", line });

{
  const r = read("aino");
  ok(
    r.wood === M.WARDEN_LOGS && r.from === "The warden" && r.rows.length === 1 && r.since === null,
    "a new hut has the warden's wood and one line in the book",
  );
  ok(act("aino", light) === 1 && read("aino").wood === M.WARDEN_LOGS - M.FIRE_LOGS, "a fire burns three logs");
  ok(act("bert", light) === 0 && read().lit === "aino", "a burning stove cannot be lit again");
  ok(act("aino", sign(PROUD)) === 0 && act("aino", sign(EXCUSE)) === 1, "without leaving wood only an excuse can be signed");
  ok(act("aino", stack(6)) === 6 && act("aino", stack(6)) === 6 && act("aino", stack(1)) === 0, "one player leaves at most twelve logs a day");
  ok(
    act("aino", sign(0)) === 0 && act("aino", sign(999)) === 0 && act("aino", sign(PROUD)) === 1,
    "after leaving wood the proud lines open, the warden's never",
  );
  now += M.FIRE_MS;
  day++;
  ok(read().fire === 0, "the fire goes out by itself");
  ok(act("bert", light) === 1, "the next visitor lights the stove");
  now += M.FIRE_MS;
  ok(act("bert", light) === 1, "and once more");
  now += M.FIRE_MS;
  ok(act("bert", light) === 0, "but not a third time the same day");
  const a = read("aino");
  ok(a.since.n === 1 && a.since.wood === 0 && a.since.warmed === "bert", "the first player hears who came and that their wood was burned");
  const seen = read("carla").rows;
  const unsigned = seen.find((r) => r[2] === M.NO_LINE);
  ok(unsigned && unsigned[1] === "" && unsigned[4] === 6, "someone who did not sign is shown without a name");
  ok(
    seen.every((r) => r[5] === 0 && r[6] === "") && a.rows.some((r) => r[5] === 1 && r[6] === "bert"),
    "only the player who left the wood reads who burned it",
  );
  act("aino", sign(EXCUSE));
  ok(read("aino").since.n === 0, "after signing again the news starts afresh");
  day += M.BOOK_DAYS + 1;
  ok(read("aino").wood === M.WARDEN_LOGS && read("aino").rows.length === 1, "when nobody has come for a month the warden has been there");
  act("dora", stack(1));
  ok(
    db("SELECT day FROM hut").every((r) => r.day >= day - M.BOOK_DAYS),
    "old pages are thrown away",
  );
}

{
  newBook();
  let given = 0;
  for (const who of ["a", "b", "c", "d"]) for (let i = 0; i < 3; i++) given += act(who, stack(6));
  ok(read().wood === M.BOX_MAX && given === M.BOX_MAX - M.WARDEN_LOGS, "the box never holds more than it can");
  newBook();
  for (let i = 0; i < M.VISITS_DAY_MAX + 5; i++) act(`v${i}`, sign(EXCUSE));
  ok(db("SELECT COUNT(*) AS n FROM hut")[0].n === M.VISITS_DAY_MAX && read().rows.length === M.BOOK_ROWS, "a crowded day stops at the row limit");
  ok(act("late", sign(EXCUSE)) === null, "and says that the book is full, not that the act failed");
  day++;
  for (let i = 0; i < M.VISITS_DAY_MAX; i++) act(`w${i}`, sign(EXCUSE));
  ok(read().wood === M.WARDEN_LOGS, "pages that still hold wood are kept");
  ok(db("SELECT COUNT(*) AS n FROM hut")[0].n <= M.PAGES_MAX + 1, "the whole book stays small, as every row read counts on the free plan");
}

{
  newBook();
  act("a", stack(1));
  act("b", stack(1));
  act("c", stack(4));
  db("UPDATE hut SET remain = 0 WHERE who = 'warden'");
  ok(act("b", light) === 1, "a fire can take logs from several visitors");
  const row = (who) => db("SELECT remain, warmed FROM hut WHERE who = ?", who)[0];
  ok(row("a").remain === 0 && row("a").warmed === "b" && row("c").warmed === "b", "each of them is thanked");
  ok(row("b").warmed === "" && row("a").remain + row("b").remain + row("c").remain === 3, "but nobody for their own wood");
  day++;
  act("b", stack(1));
  act("c", stack(1));
  day++;
  act("c", sign(EXCUSE));
  const seen = read("a");
  ok(seen.since.n === 2 && seen.since.wood === 2, "a visitor who came on two days is one visitor");
  ok(seen.rows.every((q, i) => !i || seen.rows[i - 1][0] >= q[0]) && seen.rows[0][0] === day, "the newest page is first");
}

{
  newBook();
  let looks = 0;
  const counted = new M.HutBook((...a) => {
    if (/ORDER BY ts DESC, who/.test(a[0])) looks++;
    return db(...a);
  });
  for (let i = 0; i < 20; i++) counted.read("a", day, now);
  counted.act(stack(2), { who: "z", nick: "Z", day, now: now + 1 });
  ok(counted.read("a", day, now).wood === M.WARDEN_LOGS + 2 && looks === 2, "readers share one look at the table until somebody does something");
}

ok(
  [null, {}, { a: "stack", n: 0 }, { a: "stack", n: 7 }, { a: "stack", n: 1.5 }, { a: "sign", line: "1" }, { a: "burn" }].every((b) => M.cleanAct(b) === null),
  "acts the hut does not know are refused",
);

{
  const file = new DatabaseSync(":memory:");
  const sql = {
    exec(q, ...a) {
      const rows = file.prepare(q).all(...a);
      return { toArray: () => rows, one: () => rows[0], [Symbol.iterator]: () => rows[Symbol.iterator]() };
    },
  };
  const scores = new M.Scores({ storage: { sql, transactionSync: (fn) => fn() } }, { FEED_DEBUG: "1" });
  const call = async (method, key, body) => {
    const headers = { "x-score-key": key.padStart(32, "0"), "content-type": "application/json" };
    const res = await scores.fetch(new Request("https://x/api/scores/hut?c=abcdef123456", { method, headers, body: body && JSON.stringify(body) }));
    return { status: res.status, ...(await res.json()) };
  };
  const put = await call("POST", "1", { a: "stack", n: 4, nick: "Aino" });
  ok(put.status === 200 && put.done === 4 && put.me.left === 4 && M.readableHut(put), "the server takes the wood and answers with the hut");
  const got = await call("GET", "2");
  ok(got.status === 200 && got.wood === M.WARDEN_LOGS + 4 && got.me.left === 0 && got.day === M.dayOf(Date.now()), "another device sees it");
  ok(
    (await call("POST", "2", { a: "burn" })).status === 400 && (await call("POST", "3", { a: "light", nick: "x".repeat(600) })).status === 413,
    "bad and big messages are refused",
  );
  const many = await Promise.all(Array.from({ length: 9 }, () => call("POST", "4", { a: "light", nick: "Eki" })));
  ok(many.some((r) => r.status === 429) && many.filter((r) => r.done === 1).length === 1, "a hurry is slowed down, and only one of them lights the stove");
}

{
  const me = (over) => ({ left: 0, took: 0, line: M.NO_LINE, ...over });
  const reply = (over = {}) => ({ day: DAY, wood: 6, from: "", fire: 0, lit: "", me: me(), rows: [], since: null, ...over });
  const setup = (answers) => {
    const asked = [];
    const heard = [];
    const at = { who: "one", online: true };
    const call = async (method) => {
      asked.push(method);
      return (await answers.shift()) ?? null;
    };
    const link = { uploads: true, online: () => at.online, nick: () => "Aino", call };
    return { asked, heard, at, client: new M.HutClient({ link, who: () => at.who, day: () => DAY, heard: (q) => heard.push(q) }) };
  };
  const held = () => {
    let give;
    const answer = new Promise((done) => (give = done));
    return { answer, give };
  };
  const s = M.newState({ hour: 12 });

  {
    const late = held();
    const { client, heard } = setup([reply(), late.answer, reply({ fire: M.FIRE_MS, done: 1 })]);
    await client.read();
    const old = client.read(0);
    await client.act({ a: "light" });
    late.give(reply({ wood: 99 }));
    await old;
    ok(client.now(s).fire === M.FIRE_MS && heard.length === 2, "a read that started before an act does not overwrite its result");
    ok(client.fireChange(client.now(s), s) === M.FIRE_MS / 1000 && client.fireChange(reply(), s) === null, "the save hears of the fire only when it changed");
  }
  {
    const after = reply({ me: me({ left: 4 }), wood: 10 });
    const { client, asked } = setup([reply(), null, after, null, after]);
    await client.read();
    const got = await client.act({ a: "stack", n: 4 });
    ok(got?.done === 4 && asked.join() === "GET,POST,GET", "when the answer is lost the client looks whether the wood arrived");
    ok((await client.act({ a: "stack", n: 4 })) === null, "and says that nothing happened when it did not");
    const night = setup([reply({ me: me({ left: 6 }) }), null, reply({ day: DAY + 1, me: me({ left: 4 }) })]);
    await night.client.read();
    ok((await night.client.act({ a: "stack", n: 4 }))?.done === 4, "also when midnight passed in between");
  }
  {
    const { client, asked } = setup([{ error: "busy", status: 429 }, null, reply()]);
    await client.read();
    await client.read();
    ok(asked.length === 1 && client.now(s) === null, "after a failure it waits before asking again");
    await client.read(0);
    ok(asked.length === 2, "unless the player asks");
  }
  {
    const { client, at, asked } = setup([{ error: "no", status: 404 }]);
    ok(client.shared(), "online the hut is shared");
    await client.read();
    await client.read(0);
    ok(!client.shared() && client.now(s).wood === M.WARDEN_LOGS && asked.length === 1, "with an older server the player has their own hut");
    at.online = false;
    ok(client.fireChange(reply({ fire: 5000 }), s) === null, "a shared fire never touches the player's own stove");
  }
  {
    const late = held();
    const { client, at } = setup([late.answer, reply({ wood: 3 })]);
    const first = client.read();
    at.who = "two";
    ok(client.known() === null, "another character does not see the first one's page");
    const second = client.read(0);
    late.give(reply({ wood: 1 }));
    await Promise.all([first, second]);
    ok(client.known()?.wood === 3, "a read asked for during another one is done after it, for whoever plays now");
  }
  {
    const late = held();
    const { client, asked } = setup([reply(), late.answer]);
    await client.read();
    const one = client.act({ a: "light" });
    ok(client.busy && (await client.act({ a: "light" })) === null && asked.length === 2, "one act at a time");
    late.give(reply({ done: 1 }));
    ok((await one).done === 1 && !client.busy, "and the first goes through");
  }
}

const hut = (s, cmd) => M.applyCommand(s, { type: "hut", cmd }, {});
{
  const s = M.newState({ hour: 12 });
  ok(M.roomWarmth(s) > 0 && !M.stoveBurns(s), "other rooms are as warm as before");
  s.interior = { id: M.HUT_ID };
  s.player.mode = "inside";
  const gained = (fire) => {
    M.hutOf(s).fire = fire;
    s.stats.warmth = 50;
    M.tickStats(s, {}, 1);
    return s.stats.warmth - 50;
  };
  ok(gained(0) <= 0 && gained(100) > 0, "only the stove brings warmth back in the hut");
  delete s.hut;
  ok(M.roomWarmth(s) === 0, "the hut is cold until somebody lights the stove");
  for (let i = 0; i < 9; i++) hut(s, { a: "chop" });
  ok(M.armful(s) === M.ARMS_MAX, "arms hold six logs");
  hut(s, { a: "stack", n: 4, first: true });
  ok(M.armful(s) === 2 && s.deeds?.hutwood === 1, "stacked logs leave the arms and count as one day");
  hut(s, { a: "stack", n: 9, first: false });
  ok(M.armful(s) === 0 && s.deeds.hutwood === 1, "a second armful the same day does not count again");
  hut(s, { a: "fire", s: 100 });
  M.tickHut(s, 40);
  ok(s.hut.fire === 60 && M.roomWarmth(s) > 0, "the stove warms the room and burns down in real seconds");
  hut(s, { a: "fire", s: 1e9 });
  ok(s.hut.fire === M.FIRE_MS / 1000, "a wrong answer cannot make it burn for ever");
}
{
  const s = M.newState({ hour: 12 });
  const own = () => M.ownReply(s, DAY, "Aino");
  ok(own().wood === M.WARDEN_LOGS && !s.hut, "offline, looking at the hut writes nothing in the save");
  hut(s, { a: "ownLight", day: DAY });
  ok(own().wood === M.WARDEN_LOGS - M.FIRE_LOGS && own().fire === M.FIRE_MS, "offline the player has a hut of their own");
  hut(s, { a: "ownSign", day: DAY, line: PROUD });
  ok(own().me.line === M.NO_LINE, "and the same rule about proud lines");
  hut(s, { a: "chop" });
  hut(s, { a: "ownStack", day: DAY });
  hut(s, { a: "ownSign", day: DAY, line: PROUD });
  hut(s, { a: "ownLight", day: DAY });
  ok(own().wood === M.WARDEN_LOGS - M.FIRE_LOGS + 1, "offline too a burning stove is not lit again");
  ok(own().me.left === 1 && own().me.line === PROUD && own().rows[0][5] === 1, "wood and signature stand in the book");
  const next = M.ownReply(s, DAY + 1, "Aino");
  ok(next.me.line === M.NO_LINE && next.wood === own().wood, "the next day the wood is still there and the page is new");
  const back = M.deserialize(M.serialize(s));
  M.cleanHut(back);
  ok(JSON.stringify(back.hut) === JSON.stringify(s.hut), "it survives a save");
  ok(!M.hutSigned(M.serialize(s)), "a signature only in the player's own book asks the server nothing");
  hut(back, { a: "signed", day: DAY });
  ok(M.hutSigned(M.serialize(back)), "a signature in the shared one does");
  back.hut = { v: 1, logs: 99, fire: "x", own: null };
  M.cleanHut(back);
  ok(back.hut.logs === 0 && back.hut.fire === 0 && back.hut.own.wood === M.WARDEN_LOGS, "a broken save is mended");
}

{
  const html = M.renderBook({ ...new M.HutBook(openDb()).read("", DAY, T0), rows: [[DAY, "<b>x", 999, 0, 3, 1, "<b>y"]] }, null, true);
  ok(!html.includes("<b>") && html.includes(M.lineText(999)) && html.includes('data-a="sign"'), "a name is escaped and a line from a newer game is readable");
  ok(M.newsText(null) === null && M.newsText({ n: 2, wood: 1, warmed: "Bert" }).includes("Bert got warm on your logs"), "the news names who got warm");
  ok(
    M.BOOK_LINES.every((l) => l.text.length <= 70 && l.short.length <= 18),
    "every line fits its row and the wheel",
  );
}

{
  const lay = M.hutLayout(9, true);
  const col = M.makeCollider(lay);
  const free = (q) => {
    for (let a = 0; a < 32; a++)
      for (const r of [0.2, 0.5, 0.8, 1.05]) {
        const at = { x: q.x + Math.sin(a / 5.09) * r, z: q.z + Math.cos(a / 5.09) * r };
        if (
          r <= q.r &&
          !lay.solids.some((b) => at.x > b.x0 - 0.28 && at.x < b.x1 + 0.28 && at.z > b.z0 - 0.28 && at.z < b.z1 + 0.28) &&
          Math.abs(at.x) < 1.92 &&
          Math.abs(at.z) < 1.52
        )
          return true;
      }
    return false;
  };
  ok(!!col && [M.STOVE_AT, M.BOX_AT, M.BOOK_AT, lay.spawn].every((q) => free({ r: 0.3, ...q })), "stove, box and book can be reached on foot");
}

{
  const w = JSON.parse(readFileSync(new URL("../public/world/features.json", import.meta.url)));
  const near = (x, z) => Math.hypot(x - M.HUT_AT.x, z - M.HUT_AT.z);
  ok(
    w.buildings.every((b) => b.points.every(([x, z]) => near(x, z) > 500)) && w.lifts.every((l) => l.points.every(([x, z]) => near(x, z) > 500)),
    "the hut stands far from buildings and lifts",
  );
}

{
  ok(M.lifted(0) === 0 && M.lifted(0.4 * M.CHOP_S) > 0.99 && M.lifted(M.HIT_AT * M.CHOP_S) < 0.01, "the axe goes up and comes down on the block");
  const pose = {};
  M.remoteEmote(5, M.emoteToBits(M.CHOP_EMOTE), pose, 0, false, 10);
  ok(pose.shL > 0 && M.remoteEmoteFor(5, M.CHOP_EMOTE, 10.5) === 0.5 && M.remoteEmoteFor(6, M.CHOP_EMOTE, 10.5) === -1, "friends see the chopping");
}

process.exit(bad ? 1 : 0);

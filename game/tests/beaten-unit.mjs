import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { anything, mountFeature } from "./helpers/featureCtx.mjs";
import { clock, loadWorker, surroundings } from "./helpers/worker.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const PISTE = "piste33513164";
{
  const W = await loadWorker(
    `export { Scores } from "./worker/scores.ts"; export { packRun } from "./src/ghost/proto.ts"; export { default as pistes } from "./worker/ghost-pistes.json";`,
  );
  const time = clock(Date.UTC(2026, 11, 28, 9));
  const at = surroundings();
  const server = new W.Scores(at.ctx, at.env);
  let nets = 0;
  const call = async (method, path, k, body, q = "") => {
    time.pass(31_000);
    const headers = { ...(k ? { "x-score-key": `k${String(k).padStart(31, "0")}` } : {}), "cf-connecting-ip": `198.51.100.${nets++}` };
    const res = await server.fetch(new Request(`https://x/api/scores${path}?c=c1${q}`, { method, headers, body: body && JSON.stringify(body) }));
    return { status: res.status, ...(await res.json()) };
  };
  const send = (k, v, board = "ski.speed") => call("POST", "", k, { nick: `P${k}`, c: "c1", s: [[board, v, ""]] });
  const LEN = W.pistes[PISTE];
  const ride = (k, seconds) => {
    const n = Math.ceil(seconds * 4) + 1;
    const p = (i) => (LEN * i) / (n - 1);
    const r = W.packRun({ time: seconds, d: Array.from({ length: n }, (_, i) => [0, p(i), 0, p(i), 0, 0]).flat() });
    return call("POST", "/ghost", k, { p: PISTE, nick: `P${k}`, t: seconds, r });
  };
  const beaten = (k) => call("GET", "/beaten", k);
  const speed = async (k) => (await beaten(k)).boards["ski.speed"];

  await send(9, 120);
  await send(1, 90);
  await send(1, 30, "ski.slalom");
  ok(same(await speed(1), { r: 2, v: 90, by: [["P9", 120, 0]] }), "somebody who was ahead already is marked as such");
  await send(2, 100);
  await send(3, 80);
  await send(4, 95);
  await send(5, 25, "ski.slalom");
  const by = [
    ["P4", 95, 1],
    ["P2", 100, 1],
    ["P9", 120, 0],
  ];
  ok(same(await speed(1), { r: 4, v: 90, by }), "those ahead come the nearest first, the newer ones marked");
  ok(same((await beaten(1)).boards["ski.slalom"], { r: 2, v: 30, by: [["P5", 25, 1]] }), "where less is better, a faster time is ahead");
  await send(1, 98);
  ok(
    (await speed(1)).by.every((x) => !x[2]),
    "after a better result of one's own nobody is newer",
  );
  for (let k = 11; k < 45; k++) await send(k, 100 + k);
  ok((await speed(1)).by.length === 30 && (await speed(1)).r === 37, "thirty names are enough");

  await ride(3, 60);
  await ride(1, 80);
  await ride(2, 70);
  const r = await beaten(1);
  const g = r.pistes[PISTE];
  ok(
    g.r === 3 &&
      g.v === 80 &&
      same(
        g.by.map((x) => x.slice(0, 3)),
        [
          ["P2", 70, 1],
          ["P3", 60, 0],
        ],
      ),
    "a piste has its rivals the same way",
  );
  const run = await call("GET", "/ghost/run", 1, null, `&p=${PISTE}&id=${g.by[0][3]}`);
  ok(run.nick === "P2" && run.time === 70, "and the run to race");
  const { who } = at.db.prepare("SELECT who FROM ghosts WHERE nick = 'P2'").get();
  ok(!JSON.stringify(r).includes(who), "the answer does not give away who a player is");
  ok(same(await beaten(77), { status: 200, boards: {}, pistes: {} }) && same((await beaten(0)).boards, {}), "a new player and one without a key get nothing");
  time.stop();
}

installBrowserStubs();
const out = await build({
  stdin: {
    contents: `export * from "./src/scores/beaten.ts"; export { default as feature } from "./src/scores/beaten.feature.ts"; export { Scores } from "./src/scores/index.ts"; export { Notifier } from "./src/ui/notif.ts"; export { default as today } from "./src/today/today.feature.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
  loader: { ".css": "empty" },
  define: { "import.meta.env.DEV": "false" },
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

const host = (over = {}) => ({ skip: () => false, retaken: () => false, hasPiste: () => true, ...over });
const reply = (boards, pistes = {}) => ({ boards, pistes });
const names = (r, last = {}, over) =>
  M.findBeaten(r, last, host(over))
    .tell.map(([b]) => b.nick)
    .join();
{
  const table = (by, v = 90) => reply({ "ski.speed": { r: by.length + 1, v, by } });
  const leader = ["P9", 97, 1];
  const last = { "ski.speed": { v: 90, by: ["P9"] } };
  ok(names(table([["P4", 92, 1], leader]), last) === "P4", "the one who passed is named, not a leader who did better still");
  ok(
    names(
      table([
        ["P9", 91, 1],
        ["P4", 120, 1],
      ]),
      last,
    ) === "P4",
    "also when the leader is nearer",
  );
  ok(names(table([leader]), last) === "", "a leader who did better still is not news");
  ok(names(table([["P4", 92, 0], leader]), last) === "", "nor is an older result that has only now come into view");
  ok(names(table([["P4", 95, 0], leader], 93), last) === "P4", "unless the player has sent a better one since, and is still behind");
  ok(
    names(
      table([
        ["Old", 99, 0],
        ["New", 98, 1],
      ]),
    ) === "New",
    "with nothing kept from last time, a newer result counts",
  );
  const two = table([
    ["Near", 92, 1],
    ["Far", 99, 1],
  ]);
  ok(names(two, last) === "Near", "of several, the one easiest to catch");
  ok(names(two, last, { skip: (n) => n === "Near" }) === "Far", "a muted player is not named");
  ok(names(two, last, { retaken: () => true }) === "", "one taken back already is not told");
  ok(names(two, last, { retaken: (b) => b.nick === "Near" }) === "Far", "but one further ahead still is");
}
{
  const by = [["X", 1, 1]];
  const { tell, ahead } = M.findBeaten(
    reply(
      { "achv.points": { r: 2, v: 5, by }, "gone.board": { r: 2, v: 5, by }, "ski.jump": { r: 2, v: 5, by }, "ski.trick": { r: 5, v: 5, by } },
      { p1: { r: 4, v: 9, by: [["X", 8, 1, "run"]] }, p2: { r: 2, v: 9, by: [["X", 8, 1, "run"]] } },
    ),
    { "ski.trick": { v: 5, by: [] } },
    host({ hasPiste: (p) => p === "p1" }),
  );
  ok(
    same(
      tell.map(([b]) => b.key),
      ["ski.trick", "ghost:p1", "ski.jump"],
    ),
    "a lost first place comes first, then a piste, then the best place",
  );
  ok(tell[1][0].run === "run", "a piste keeps the run to race");
  ok(same(Object.keys(ahead), ["achv.points", "ski.jump", "ski.trick", "ghost:p1", "ghost:p2"]), "quiet boards and unknown pistes are only remembered");
}

const listeners = {};
document.addEventListener = (type, fn) => (listeners[type] = fn);
const wait = () => new Promise((done) => setTimeout(done, 0));
const answer = reply(
  { "ski.speed": { r: 2, v: 90, by: [["P5", 100, 1]] }, "ski.slalom": { r: 2, v: 30, by: [["P5", 25, 1]] } },
  { [PISTE]: { r: 2, v: 80, by: [["P2", 70, 1, "run2"]] } },
);
const open = (served, { due = false, online = true, pb = {}, own = {}, muted = [], nick = "Me", ahead = {} } = {}) => {
  const chars = { c1: { pb, ahead }, c2: { pb: {}, ahead: {} } };
  const asked = [];
  const touched = [];
  const t = { online, due, char: "c1", over: false, chars, asked, touched, served };
  const scores = {
    uploads: true,
    store: { of: (id) => chars[id], touch: (id) => touched.push(id) },
    link: {
      online: () => t.online,
      char: () => ({ id: t.char, name: "Me" }),
      nick: () => nick,
      call: async (_m, path, _b, q) => (asked.push(`${path} ${q.c}`), t.served()),
    },
  };
  t.scores = scores;
  const m = mountFeature(
    M.feature,
    { player: { x: 0, z: 0, mode: "walk" } },
    {
      own: { ui: { overlayOpen: () => t.over } },
      handles: {
        scores,
        ghost: { courses: [{ id: PISTE, name: "7.3", pts: [[5, 6]] }], own: (id) => own[id] ?? null },
        today: { due: () => t.due },
        net: { mutes: { hasName: (n) => muted.includes(n) } },
        notifier: {},
      },
    },
  );
  return Object.assign(t, {
    news: m.handle,
    toasts: m.toasts,
    async play(s, over) {
      for (let i = 0; i < s; i++) {
        m.run(1, 1, over);
        await wait();
      }
    },
  });
};
{
  const t = open(() => answer, { due: true });
  await t.play(3);
  ok(same(t.asked, ["/beaten c1"]), "it asks once, for the character");
  ok(
    t.news.list().length === 3 && !t.toasts.length && !Object.keys(t.chars.c1.ahead).length,
    "while the Today card is on its way nothing is said or remembered",
  );
  t.news.told();
  t.due = false;
  await t.play(3);
  ok(
    !t.toasts.length && same(t.chars.c1.ahead["ski.slalom"], { v: 30, by: ["P5"] }) && t.touched.includes("c1"),
    "the card has told it, so there is no second message",
  );
  const lines = t.scores.awayNews();
  ok(lines.length === 3 && lines[0].text === "P2 beat you on Piste 7.3: 1:10.0, yours 1:20.0.", `the phone has them all (${lines[0]?.text})`);
  ok(
    lines[1].board === "ski.speed" && same(t.scores.awayNews(), []) && !t.news.onPhone() && t.news.list().length === 3,
    "once, and the card can still be opened",
  );
  t.char = "c2";
  await t.play(1);
  ok(t.asked.at(-1) === "/beaten c2", "another character is asked for too");
}
{
  const t = open(() => answer, { due: true });
  await t.play(1);
  ok(t.scores.awayNews().length === 3 && t.chars.c1.ahead["ski.speed"], "a phone opened before the card tells it");
  t.due = false;
  await t.play(2);
  ok(!t.toasts.length && !t.news.list().length, "and neither a message nor the card repeats it");
}
{
  const t = open(() => new Promise((done) => (t.answer = done)));
  await t.play(1);
  t.char = "c2";
  await t.play(1);
  t.answer(answer);
  await wait();
  ok(!t.news.list().length && !Object.keys(t.chars.c2.ahead).length, "a late answer about one character says nothing to the next");
}
{
  const t = open(() => answer, { pb: { "ski.slalom": { v: 24 }, "ski.speed": { v: 90 } }, own: { [PISTE]: { time: 60 } }, muted: ["P5"] });
  await t.play(2);
  ok(t.news.list().length === 0 && !t.toasts.length && t.chars.c1.ahead["ski.speed"], "nothing is said about results taken back or muted players");
  const me = open(() => reply({ "ski.speed": { r: 2, v: 90, by: [["Me", 100, 1]] } }), {});
  await me.play(2);
  ok(!me.toasts.length, "nor about the player's own name");
}
{
  const t = open(() => answer);
  t.over = true;
  await t.play(2);
  ok(!t.toasts.length, "nothing is said behind a menu");
  t.over = false;
  await t.play(2);
  ok(t.toasts.length === 1 && t.toasts[0] === "P2 beat you on Piste 7.3, and 2 more.", "without the card one message says it");
}
{
  const t = open(() => reply({ "ski.speed": { r: 1, v: 90, by: [] } }), { ahead: { "ski.speed": { v: 80, by: ["X"] } } });
  await t.play(2);
  delete t.chars.c1.ahead["ski.speed"];
  t.scores.onPlaced("ski.speed", "c1");
  await t.play(5);
  ok(t.asked.length === 1, "a better result does not ask at once");
  const saves = t.touched.length;
  await t.play(7);
  ok(
    t.asked.length === 2 && t.touched.length > saves && same(t.chars.c1.ahead["ski.speed"], { v: 90, by: [] }),
    "but soon, so that whoever was passed is news again when they come back",
  );
  t.served = () => reply({ "ski.speed": { r: 2, v: 90, by: [["X", 95, 1]] } });
  const real = Date.now;
  document.hidden = true;
  listeners.visibilitychange();
  Date.now = () => real() + 2 * 3600_000;
  document.hidden = false;
  listeners.visibilitychange();
  Date.now = real;
  await t.play(2);
  ok(t.toasts[0] === "X beat you on Top speed on skis.", "a page left open and come back to asks again");
}
{
  const t = open(() => answer, { due: true });
  await t.play(1);
  delete t.chars.c1.ahead["ski.speed"];
  t.scores.onPlaced("ski.speed", "c1");
  t.news.told();
  ok(!t.chars.c1.ahead["ski.speed"] && t.chars.c1.ahead["ski.slalom"], "an answer from before a better result is not remembered");
}
{
  const pb = {};
  const t = open(
    () =>
      reply({
        "ski.speed": {
          r: 3,
          v: 90,
          by: [
            ["Near", 92, 1],
            ["Far", 99, 1],
          ],
        },
      }),
    { due: true, pb },
  );
  await t.play(1);
  pb["ski.speed"] = { v: 95 };
  ok(t.news.list()[0]?.nick === "Far", "with the nearest caught, the next one is still ahead");
  t.served = () => reply({ "ski.speed": { r: 2, v: 95, by: [["Far", 99, 0]] }, "ski.jump": { r: 2, v: 9, by: [["New", 10, 1]] } });
  delete t.chars.c1.ahead["ski.speed"];
  t.scores.onPlaced("ski.speed", "c1");
  await t.play(12);
  ok(same(t.chars.c1.ahead, { "ski.speed": { v: 95, by: ["Far"] } }), "only the table with the better result is looked at anew");
  t.news.told();
  ok(same(t.chars.c1.ahead["ski.speed"].by, ["Far"]), "and what is told later does not undo that");
  t.scores.onPlaced("ski.speed", "c2");
  await t.play(12);
  ok(t.asked.length === 2, "a result of the character played before does not ask");
}
{
  const t = open(() => answer);
  await t.play(3, { state: { interior: { id: "airport" } } });
  ok(!t.toasts.length, "nothing is said in the arrival hall");
  document.hidden = true;
  listeners.visibilitychange();
  document.hidden = false;
  listeners.visibilitychange();
  await t.play(3);
  ok(t.asked.length === 1 && t.toasts.length === 1, "a short look away does not ask again");
}
{
  const t = open(() => ({ error: "Not found", status: 404 }));
  await t.play(100);
  ok(t.asked.length === 1 && !t.toasts.length, "an older server is asked once");
  const down = open(() => null, { online: false });
  await down.play(20);
  ok(!down.asked.length, "offline nothing is asked");
  down.online = true;
  await down.play(20);
  ok(down.asked.length === 1, "a server that does not answer is given time");
  await down.play(200);
  ok(down.asked.length === 3 && !down.toasts.length, "and is asked three times");
}

{
  location.search = "?debug&scoretest";
  location.hostname = "localhost";
  const seen = { "ski.jump": { a: 1 }, "ski.speed": { a: 1 } };
  const told = [];
  const o = {
    net: { client: { isOnline: true, room: "r" }, id: { nick: "Me" }, remotes: { serverDate: () => Date.now() } },
    toast() {},
    char: () => ({ id: played, name: "Me" }),
  };
  let played = "c1";
  const s = new M.Scores(o);
  const c = s.store.of("c1");
  Object.assign(c.seen, seen);
  c.ahead["ski.speed"] = { v: 1, by: ["X"] };
  c.ahead["ski.jump"] = { v: 1, by: ["X"] };
  s.onPlaced = (key, who) => told.push(`${who} ${key}`);
  globalThis.fetch = async () => ({
    ok: true,
    status: 200,
    json: async () =>
      (played = "c2") && {
        res: [
          { b: "ski.speed", ok: true, r: { a: 2 }, up: ["d", "a"], took: {} },
          { b: "ski.jump", ok: true, r: { a: 2 }, up: ["d"], took: {} },
        ],
      },
  });
  s.report("ski.speed", 90);
  s.report("ski.jump", 20);
  c.ahead = JSON.parse(JSON.stringify(c.ahead));
  await s.flush();
  played = "c1";
  ok(
    same(told, ["c1 ski.speed"]) && !c.ahead["ski.speed"] && c.ahead["ski.jump"],
    "an all-time best makes the game look anew at who is ahead, another result does not",
  );
  Object.assign(c.seen, { "ski.jump": { a: 1 }, "ski.speed": { a: 1 } });
  delete c.ahead;
  ok(same(s.store.of("c1").ahead, {}), "a save from before this gets an empty list");
  s.awayNews = () => [{ board: "ski.jump", text: "X beat you" }];
  const me = { top: { a: ["X", 50] }, me: { a: [2, 20] } };
  const lines = s.news({ boards: { "ski.jump": me, "ski.speed": me } });
  ok(lines.length === 2 && lines[0] === "X beat you" && /Top speed/.test(lines[1]), "the phone puts it first and says it once");
}

{
  const b = { key: `ghost:${PISTE}`, piste: PISTE, run: "run2" };
  const board = { key: "ski.speed", def: { how: "Fast." } };
  const did = [];
  let list = [b, board];
  let here = true;
  let phoneHas = true;
  const root = [];
  document.head = { append() {} };
  document.createElement = () => anything({ innerHTML: "", replaceChildren() {} });
  const m = mountFeature(
    M.today,
    { time: 600, player: { x: 0, z: 0, mode: "walk" } },
    {
      own: { hud: { root: { append: (el) => root.push(el) } }, ui: { overlayOpen: () => false } },
      handles: {
        beaten: { list: () => list, line: () => ({ nick: "P2", title: "T", value: "1", mine: "2" }), told: () => did.push("told"), onPhone: () => phoneHas },
        ghost: { courses: [{ id: PISTE, pts: [[50, 60]] }], race: async (piste, run) => (did.push(`race ${piste} ${run}`), here) },
        guide: { isMarked: () => false, setWaypoint: (e, p) => did.push(`mark ${e.id} ${p.x} ${p.z}`), taxi() {} },
        quests: { nearestGiver: () => null, sections: [] },
        events: { rules: { around: () => [], plan: () => [] } },
        phone: { openAt: (app, item) => did.push(`open ${app} ${item}`) },
      },
    },
  );
  const [card] = root;
  const press = (a, id) => card.onclick({ target: { closest: () => ({ dataset: { a, id } }) } });
  m.handle.show(false);
  ok(/P2 beat you/.test(card.innerHTML) && /1 more on your phone/.test(card.innerHTML) && did.join() === "told", "the card says it, and that it has");
  press("map", b.key);
  ok(same(did.slice(1), [`race ${PISTE} run2`, `mark ${b.key} 50 60`]), "its button marks the top and picks their ghost");
  await wait();
  ok(!m.toasts.length, "which came");
  here = false;
  phoneHas = false;
  m.handle.show(false);
  ok(/P2 beat you/.test(card.innerHTML) && !/more on your phone/.test(card.innerHTML), "what the phone has shown already is not promised there again");
  press("taxi", b.key);
  await wait();
  ok(/ghost did not come/.test(m.toasts[0]), "a ghost that does not come is said");
  list = [board];
  m.handle.show(false);
  press("board", "ski.speed");
  ok(did.at(-1) === "open scores ski.speed|a", "a board opens at its all-time table");
}

{
  document.getElementById = () => ({});
  const { items } = new M.Notifier({ hudRoot: anything(), open() {}, phoneOpen: () => false, covered: () => false });
  const one = open(() => reply({ "ski.speed": answer.boards["ski.speed"] }));
  await one.play(2);
  ok(
    !one.toasts.length && items[0].text === "P5 beat you on Top speed on skis" && items[0].item === "ski.speed|a",
    "the phone's message opens the board at its all-time table",
  );
  await open(() => reply({ "ski.speed": answer.boards["ski.speed"], "ski.slalom": answer.boards["ski.slalom"] })).play(2);
  ok(items[1].item === undefined, "one about several opens the list");
}

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);

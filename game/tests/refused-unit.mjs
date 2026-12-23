import { build } from "./helpers/build.mjs";
import { DatabaseSync } from "node:sqlite";
import { installBrowserStubs } from "./helpers/browser.mjs";

installBrowserStubs();
let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

let now = 1000;
performance.now = () => now;
let timers = [];
const after = (f, ms) => {
  const t = { f, at: now + ms };
  timers.push(t);
  return t;
};
const pass = (ms) => {
  for (const end = now + ms; ; ) {
    const next = timers.filter((t) => t.at <= end).sort((a, b) => a.at - b.at)[0];
    if (!next) return void (now = end);
    timers.splice(timers.indexOf(next), 1);
    now = next.at;
    next.f();
  }
};
const every = (f, ms) => {
  const t = after(() => (f(), t.off || timers.push(Object.assign(t, { at: now + ms }))), ms);
  return t;
};
const cancel = (t) => (timers = timers.filter((x) => x !== t));
globalThis.window = { setTimeout: after, setInterval: every, addEventListener() {} };
globalThis.clearTimeout = cancel;
globalThis.clearInterval = (t) => t && ((t.off = true), cancel(t));
globalThis.document = { addEventListener() {}, visibilityState: "visible" };
globalThis.location = { search: "", protocol: "https:", host: "levi.test" };
let serve = () => {};
const urls = [];
const sockets = [];
globalThis.WebSocket = class {
  static OPEN = 1;
  readyState = 1;
  constructor(url) {
    urls.push(url);
    sockets.push(this);
    after(() => serve(this), 1);
  }
  send(m) {
    if (m === "ping" && this.awake) after(() => this.onmessage?.({ data: "pong" }), 1);
  }
  close() {}
  hear(m) {
    this.onmessage?.({ data: JSON.stringify(m) });
  }
  cut(code = 1006, reason = "") {
    this.onclose?.({ code, reason });
  }
};

const out = await build({
  stdin: {
    contents: `export { NetClient } from "./src/net/client.ts"; export { owe, owedNow, refusedForGood, settle } from "./src/scores/owed.ts"; export { boardOf, BOARDS } from "./src/scores/boards.ts"; export { periodsAt, lateBy, SCORES_LATE_MS } from "./src/scores/proto.ts"; export { Scores } from "./worker/scores.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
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

const client = () => {
  const said = [];
  const nc = new M.NetClient({ welcome() {}, notice: (code) => said.push(code), status: (s, why) => said.push(`${s} ${why}`.trim()) }, () => ["P", [0, 0, 0]]);
  return { nc, said };
};
const HOUR = 3_600_000;
const letIn = (ws) => (ws.onopen(), ws.hear(["w", { room: "levi" }]));
const welcome = (ws) => ((ws.awake = true), letIn(ws));
const triesIn = (ms) => {
  const n = urls.length;
  pass(ms);
  return urls.length - n;
};

{
  const now = Date.UTC(2026, 11, 28, 9);
  const kept = (board, values) => {
    const c = { pb: {}, sent: {}, owed: {} };
    for (const v of values) M.owe(c, M.boardOf(board), v, "", now);
    return M.owedNow(c, now).map((o) => o.v);
  };
  const fastest = M.BOARDS.find((b) => b.best === "min").id;
  ok(kept(fastest, [60, 50, 70]).join() === "50", "of three times the shortest waits for the server");
  ok(kept("ski.speed", [60, 90, 70]).join() === "90", "of three speeds the highest does");
}

{
  const { nc } = client();
  serve = (ws) => ws.cut();
  nc.start();
  const early = triesIn(30_000);
  ok(early >= 4 && early <= 6, `a short refusal is tried again quickly (${early} in 30 s)`);
  const hour = triesIn(HOUR) + early;
  ok(hour < 45, `an hour of refusals is a few dozen attempts (${hour})`);
  serve = welcome;
  pass(200_000);
  ok(nc.isOnline, "within about three minutes of the server's return the player is back");
  nc.stop();
}

{
  const { nc } = client();
  serve = (ws) => (welcome(ws), after(() => ws.cut(), 1500));
  nc.start();
  const n = triesIn(HOUR);
  ok(n < 50, `a server that lets the player in and closes again is not called without end (${n} in an hour)`);
  serve = (ws) => (welcome(ws), after(() => ws.cut(), 14_000));
  const silent = triesIn(HOUR);
  ok(silent < 50, `nor one that goes silent after its welcome (${silent} in an hour)`);
  serve = welcome;
  pass(200_000);
  ok(nc.isOnline, "and the player is back once it keeps them");
  nc.switchRoom("levi-2");
  pass(100);
  sockets.at(-1).cut();
  const n2 = urls.length;
  pass(1100);
  ok(urls.length === n2 + 1, "a drop after changing room starts again from a quick retry");
  pass(60_000);
  serve = (ws) => ws.cut();
  const at = urls.length;
  nc.failed("lost");
  pass(1100);
  ok(urls.length === at + 1, "after a steady minute a lost connection is tried again within a second");
  nc.stop();
}

for (const watching of [true, false]) {
  const { nc } = client();
  nc.watch = watching;
  serve = letIn;
  nc.start();
  const n = triesIn(HOUR);
  ok(n > 5 && n < 50, `a ${watching ? "watcher" : "player"} calls a server that lets them in and never speaks again less and less often (${n} in an hour)`);
  nc.start();
  const again = triesIn(60_000);
  ok(again >= 2, `starting anew forgets that (${again} in the first minute)`);
  nc.stop();
}

{
  const { nc } = client();
  nc.start("home");
  serve = (ws) => (ws.onopen(), ws.hear(["f", "x-9"]));
  pass(500);
  ok(nc.status === "offline", "when every room is full the player goes on alone");
  const n = urls.length;
  serve = welcome;
  pass(5000);
  ok(nc.isOnline && urls[n].endsWith("room=home"), "and is taken back to the room they asked for");
  nc.stop();
}

{
  const { nc, said } = client();
  serve = (ws) => (ws.onopen(), ws.hear(["e", "version", "reload"]), ws.cut(4002, "Protocol mismatch"));
  nc.start();
  pass(5000);
  ok(said.at(-1) === "offline version" && triesIn(HOUR) === 0, "an outdated page is told so and does not ask again");
}

const SPEED = M.boardOf("ski.speed");
const day1 = Date.UTC(2026, 11, 21, 12);
const DAY = 86_400_000;
const char = { pb: {}, sent: {}, seen: {}, owed: {} };
ok(M.owe(char, SPEED, 60, "", day1) && !M.owe(char, SPEED, 50, "", day1) && M.owe(char, SPEED, 70, "", day1), "only the day's best waits");
ok(M.owe(char, SPEED, 40, "", day1 + DAY), "the next day's best waits beside it, though it is lower");
const due = M.owedNow(JSON.parse(JSON.stringify(char)), day1 + DAY + 1000);
ok(due.length === 2 && due[0].v === 70 && due[0].age === DAY + 1000 && due[1].v === 40, "both are still there after a reload, with their age");
{
  const c = JSON.parse(JSON.stringify(char));
  const sent = M.owedNow(c, day1 + DAY);
  M.owe(c, SPEED, 45, "", day1 + DAY);
  M.settle(c, sent);
  ok(Object.values(c.owed).length === 1 && Object.values(c.owed)[0][0] === 45, "a better score made while the others were on their way still waits");
  c.sent["ski.speed"] = [M.periodsAt(day1).d, 70];
  ok(!M.owe(c, SPEED, 70, "", day1) && M.owe(c, SPEED, 71, "", day1), "what the server already has that day is not sent again");
}
ok(
  M.refusedForGood({ status: 400, error: "Bad request" }) &&
    !M.refusedForGood({ status: 400 }) &&
    !M.refusedForGood({ status: 429, error: "x" }) &&
    !M.refusedForGood(null),
  "only the scorekeeper's own no drops a score",
);
ok(M.lateBy(1e12) === M.SCORES_LATE_MS && M.lateBy(Infinity) === M.SCORES_LATE_MS && M.lateBy(NaN) === 0, "an age has a limit");

char.owed["gone.board|d2026-12-21"] = [1, "", day1];
char.owed["ski.speed|x"] = "junk";
ok(M.owedNow(char, day1).length === 2 && Object.keys(char.owed).length === 2, "a board that no longer exists is let go");

{
  const db = new DatabaseSync(":memory:");
  const sql = {
    exec: (q, ...args) => {
      const rows = db.prepare(q).all(...args);
      return { toArray: () => rows, one: () => rows[0] };
    },
  };
  const pushes = [];
  const server = new M.Scores(
    { storage: { sql }, waitUntil() {} },
    { SCORES_DEBUG: "1", ROOMS: { idFromName: () => 0, get: () => ({ fetch: async (_url, o) => pushes.push(JSON.parse(o.body).slice(3)) }) } },
  );
  const t = day1 + DAY;
  const send = async (key, s) => {
    const r = await server.fetch(
      new Request(`https://x/api/scores?room=levi&now=${t}`, {
        method: "POST",
        headers: { "x-score-key": key.repeat(24) },
        body: JSON.stringify({ nick: "Aino", c: "c1", s }),
      }),
    );
    return (await r.json()).res;
  };
  const table = async (at, p) =>
    (await (await server.fetch(new Request(`https://x/api/scores/board?b=ski.speed&p=${p}&now=${at}`))).json()).rows.map((r) => r[2]);
  await send(
    "a",
    due.map((q) => [q.def.id, q.v, q.d, q.age]),
  );
  ok((await table(t, "d")).join() === "40" && (await table(day1, "d")).join() === "70", "a score that arrives a day late counts for the day it was made");
  ok((await table(t, "w")).join() === "70" && (await table(t, "a")).join() === "70", "and for its week and all time");
  await send("b", [["ski.speed", 55, ""]]);
  await send("c", [["ski.speed", 56, "", -5e9]]);
  await send("d", [["ski.speed", 57, "", "x"]]);
  ok((await table(t, "d")).join() === "57,56,55,40", "an old page's score without an age, or a nonsense one, counts for today");
  await send("e", [["ski.speed", 66, "", 7 * DAY]]);
  pushes.length = 0;
  await send("f", [["ski.speed", 68, "", 7 * DAY]]);
  ok((await table(day1 - 6 * DAY, "w")).join() === "68,66" && !pushes.length, "a late lead of last week is kept there and announced to nobody");
  await send("g", [["ski.speed", 69, "", 60 * DAY]]);
  ok((await table(t - 13 * DAY, "w")).length === 0 && (await table(t, "a")).includes(69), "a score older than the limit counts for all time only");
  await send("h", [["ski.speed", 90, ""]]);
  ok(pushes.length === 1 && pushes[0].join() === "Aino,90,a", "a new all-time lead is announced");
}
process.exit(bad ? 1 : 0);

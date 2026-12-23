import { readFileSync } from "node:fs";
import vm from "node:vm";
import { clock, loadWorker } from "./helpers/worker.mjs";

const W = await loadWorker(`export { FB_KEEP, FB_SHOW, parseFeedback } from "./worker/stats.ts"; export { default as worker, Room } from "./worker/index.ts";`);
const { FB_KEEP, FB_SHOW, parseFeedback } = W;
crypto.subtle.timingSafeEqual ??= (a, b) => Buffer.from(a).equals(Buffer.from(b));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
ok(parseFeedback(null, 1) === null && parseFeedback({}, 1) === null, "no rating, no feedback");
ok(parseFeedback({ r: 0 }, 1) === null && parseFeedback({ r: 6 }, 1) === null && parseFeedback({ r: "x" }, 1) === null, "ratings outside 1..5 are refused");
const f = parseFeedback({ r: 4, t: "  fun\n\ttimes\u0007  ", v: "abc123", name: "Bob", ip: "1.2.3.4" }, 99);
ok(f && f.r === 4 && f.x === "fun times" && f.v === "abc123" && f.t === 99, "text is cleaned and the fields are the four kept");
ok(Object.keys(f).sort().join() === "r,t,v,x", "nothing else is carried (no name, address or id)");
ok(parseFeedback({ r: 3, t: "x".repeat(5000) }, 1).x.length === 400, "text is capped at 400 characters");
ok(parseFeedback({ r: 3, v: "<script>" }, 1).v === "unknown", "a odd build id becomes unknown");
ok(parseFeedback({ r: 5 }, 1).x === "", "text is optional");

const KEY = "the-owner's-own-key";
const time = clock(Date.UTC(2026, 11, 28, 9));
const kept = new Map();
const storage = {
  get: async (k) => kept.get(k),
  put: async (k, v) => void kept.set(k, v),
  delete: async (ks) => [ks].flat().forEach((k) => kept.delete(k)),
  list: async ({ prefix = "", start = "", end, reverse, limit = Infinity } = {}) => {
    const keys = [...kept.keys()].filter((k) => k.startsWith(prefix) && k >= start && (end === undefined || k < end)).sort();
    return new Map((reverse ? keys.reverse() : keys).slice(0, limit).map((k) => [k, kept.get(k)]));
  },
};
const ctx = {
  storage,
  getWebSockets: () => [],
  setWebSocketAutoResponse() {},
  blockConcurrencyWhile: (fn) => fn(),
  waitUntil() {},
};
globalThis.WebSocketRequestResponsePair ??= class {};
const env = { STATS_KEY: KEY, ROOMS: { idFromName: (n) => n, get: () => ({ fetch: (url, init) => room.fetch(new Request(url, init)) }) } };
const room = new W.Room(ctx, env);
const send = async (n) => {
  time.pass(60_000);
  await room.fetch(new Request("https://stats/stats-fb", { method: "POST", body: JSON.stringify({ r: 1 + (n % 5), x: `message ${n}`, v: "v1.0.1" }) }));
};
const ask = (q = "", key = KEY) =>
  W.worker.fetch(new Request(`https://game.test/api/stats${q}`, { headers: { authorization: `Bearer ${key}`, "cf-connecting-ip": "192.0.2.1" } }), env, {});
const read = async (q) => (await ask(q)).json();

for (let n = 1; n <= FB_SHOW; n++) await send(n);
{
  const p = await read();
  ok(p.feedback.length === FB_SHOW && p.feedback[0].x === `message ${FB_SHOW}` && !p.feedbackMore, "one full page, newest first, and nothing older to ask for");
}
await send(FB_SHOW + 1);
{
  const p = await read();
  const q = await read(`?before=${p.feedback.at(-1).id}`);
  ok(p.feedbackMore && q.feedback.length === 1 && q.feedback[0].x === "message 1" && !q.feedbackMore, "the message that scrolled away is on the next page");
}
const SENT = FB_KEEP + 7;
for (let n = FB_SHOW + 2; n <= SENT; n++) await send(n);
{
  const seen = [];
  let p = await read();
  seen.push(...p.feedback);
  while (p.feedbackMore) {
    if (seen.length === FB_SHOW)
      await room.fetch(new Request("https://stats/stats-fb", { method: "POST", body: JSON.stringify({ r: 5, x: "late", v: "v1.0.1" }) }));
    p = await read(`?before=${seen.at(-1).id}`);
    seen.push(...p.feedback);
  }
  const want = Array.from({ length: FB_KEEP - 1 }, (_, i) => `message ${SENT - i}`);
  ok(seen.map((f) => f.x).join() === want.join(), "paging back reaches every kept message once, also while new ones come in");
}
ok((await ask("?before=", KEY)).status === 400 && (await ask("?before=f:1", KEY)).status === 400, "only the id of a message is taken");
ok((await ask("?before=00000000000000000", "wrong")).status === 401, "older pages need the key too");
{
  const list = storage.list;
  storage.list = async () => {
    throw new Error("storage is down");
  };
  const all = await read();
  ok((await ask("?before=00000000000000000")).status === 503 && all.error && !("feedback" in all), "a list that can't be read is an error, not an empty list");
  storage.list = list;
}
time.stop();

{
  const html = readFileSync(new URL("../worker/stats.html", import.meta.url), "utf8");
  const code = html.slice(html.indexOf("var fbRows = {}"), html.indexOf("var lastJson = null"));
  const els = {};
  const $ = (id) =>
    (els[id] ??= {
      hidden: true,
      classList: { add: () => (els[id].hidden = true), toggle: (_, on) => (els[id].hidden = on) },
      addEventListener: (_, fn) => (els[id].click = fn),
    });
  let answer;
  const asked = [];
  const page = vm.createContext({
    $,
    KEY: "k",
    esc: String,
    sessionStorage: { getItem: () => "" },
    fetch: (url) => {
      asked.push(url);
      return new Promise((done) => (answer = (j) => done({ ok: true, json: async () => j })));
    },
  });
  vm.runInContext(code, page);
  const id = (n) => String(n).padStart(17, "0");
  const upTo = (n) => {
    const from = Math.max(1, n - FB_SHOW + 1);
    return { feedback: Array.from({ length: n - from + 1 }, (_, i) => ({ id: id(n - i), t: 0, r: 5, x: `<${n - i}>`, v: "" })), feedbackMore: from > 1 };
  };
  const shown = () => [...(els.fb.innerHTML.matchAll(/<(\d+)>/g) ?? [])].map((m) => Number(m[1]));
  const run = (hi, lo) => Array.from({ length: hi - lo + 1 }, (_, i) => hi - i).join();
  const settle = () => new Promise((r) => setTimeout(r));
  page.fbLoaded(upTo(200));
  ok(shown().join() === run(200, 151) && !els.fbmore.hidden, "the page shows the newest and offers older ones");
  els.fbmore.click();
  page.fbLoaded(upTo(203));
  answer(upTo(150));
  await settle();
  ok(asked[0].endsWith(id(151)) && shown().join() === run(203, 101), "a refresh while older ones load keeps both, without a gap");
  els.fbmore.click();
  page.fbLoaded(upTo(300));
  answer(upTo(100));
  await settle();
  ok(shown().join() === run(300, 251) && !els.fbmore.hidden, "more new ones than a page: the list starts again and leaves no hole");
  page.fbLoaded({ error: "stats unavailable" });
  ok(shown().length === FB_SHOW && els.fberr.textContent, "a failed refresh keeps the list and says so");
  page.fbLoaded({ feedback: [{ t: 0, r: 5, x: "<1>", v: "" }] });
  ok(shown().length === FB_SHOW && els.fberr.textContent, "so does an answer from a server without ids");
}
process.exit(bad ? 1 : 0);

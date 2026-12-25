import { installBrowserStubs } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";
import { mountFeature } from "./helpers/featureCtx.mjs";
import { clock, loadWorker, surroundings } from "./helpers/worker.mjs";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

const PISTE = "piste33513164";
let answer;
{
  const W = await loadWorker(
    `export { Scores } from "./worker/scores.ts"; export { packRun } from "./src/ghost/proto.ts"; export { default as pistes } from "./worker/ghost-pistes.json";`,
  );
  const time = clock(Date.UTC(2026, 11, 28, 9));
  const at = surroundings();
  const server = new W.Scores(at.ctx, at.env);
  let nets = 0;
  const call = async (method, path, k, body) => {
    time.pass(31_000);
    const headers = { ...(k ? { "x-score-key": `k${String(k).padStart(31, "0")}` } : {}), "cf-connecting-ip": `198.51.100.${nets++}` };
    const res = await server.fetch(new Request(`https://x/api/scores${path}?c=c1`, { method, headers, body: body && JSON.stringify(body) }));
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

  await send(9, 120);
  await send(1, 90);
  await send(1, 30, "ski.slalom");
  let r = await beaten(1);
  ok(same(r.boards["ski.speed"], { r: 2, v: 90, by: [] }), "somebody who was ahead already has not beaten the player");
  await send(2, 100);
  await send(3, 80);
  await send(4, 95);
  await send(5, 25, "ski.slalom");
  r = await beaten(1);
  ok(
    same(r.boards["ski.speed"], {
      r: 4,
      v: 90,
      by: [
        ["P4", 95],
        ["P2", 100],
      ],
    }),
    "those who did better since are named, the newest first",
  );
  ok(same(r.boards["ski.slalom"], { r: 2, v: 30, by: [["P5", 25]] }), "where less is better, a faster time counts");
  await send(1, 98);
  ok(same((await beaten(1)).boards["ski.speed"], { r: 3, v: 98, by: [] }), "a better result of one's own starts over");
  for (const k of [11, 12, 13, 14]) await send(k, 100 + k);
  ok((await beaten(1)).boards["ski.speed"].by.length === 3, "three names are enough");

  await ride(1, 80);
  await ride(2, 70);
  r = await beaten(1);
  const g = r.pistes[PISTE];
  ok(g.r === 2 && g.v === 80 && g.by[0][0] === "P2" && g.by[0][1] === 70 && /^[0-9a-f]{24}$/.test(g.by[0][2]), "a faster ghost comes with its run");
  ok(!JSON.stringify(r).includes(at.db.prepare("SELECT who FROM ghosts WHERE nick = 'P2'").get().who), "the answer does not give away who a player is");
  ok(same(await beaten(77), { status: 200, boards: {}, pistes: {} }) && same((await beaten(0)).boards, {}), "a new player and one without a key get nothing");
  answer = r;
  time.stop();
}

installBrowserStubs();
const out = await build({
  stdin: {
    contents: `export * from "./src/scores/beaten.ts"; export { default as feature } from "./src/scores/beaten.feature.ts"; export { BOARDS } from "./src/scores/boards.ts";`,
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
const told = (r, seen = {}, over) => M.findBeaten(r, seen, host(over));
{
  const r = reply({
    "ski.speed": {
      r: 3,
      v: 90,
      by: [
        ["New", 95],
        ["Old", 130],
      ],
    },
  });
  const one = told(r, { "ski.speed": { a: 2 } });
  ok(one.tell.length === 1 && one.tell[0].nick === "New" && one.tell[0].value === 95, "one place lost names the newest");
  ok(told(r, { "ski.speed": { a: 1 } }).tell[0].nick === "New", "of several, the one easiest to catch");
  ok(same(told(r, { "ski.speed": { a: 3 } }), { tell: [], quiet: [["ski.speed", 3]] }), "the same place as last time is not news");
  ok(told(r).tell.length === 1, "a place never told before is");
  ok(told(r, { "ski.speed": { a: 1 } }, { skip: (n) => n === "New" }).tell[0].nick === "Old", "a muted player is not named");
  ok(told(r, {}, { skip: () => true }).tell.length === 0, "and with nobody left there is no news");
  ok(told(r, {}, { retaken: () => true }).quiet.length === 1, "one taken back already is not told");
}
{
  const by = [["X", 1]];
  const r = reply(
    { "achv.points": { r: 2, v: 5, by }, "gone.board": { r: 2, v: 5, by }, "ski.jump": { r: 2, v: 5, by }, "ski.trick": { r: 5, v: 5, by } },
    { p1: { r: 4, v: 9, by: [["X", 8, "run"]] }, p2: { r: 2, v: 9, by: [["X", 8, "run"]] } },
  );
  const { tell, quiet } = told(r, { "ski.trick": { a: 1 } }, { hasPiste: (p) => p === "p1" });
  ok(
    same(
      tell.map((b) => b.key),
      ["ski.trick", "ghost:p1", "ski.jump"],
    ),
    "a lost first place comes first, then a piste, then the best place",
  );
  ok(
    same(
      quiet.map((q) => q[0]),
      ["achv.points", "ghost:p2"],
    ),
    "quiet boards and unknown pistes are only remembered",
  );
  const seen = { "ski.trick": { a: 1, w: 4 }, "ski.jump": { a: 1 } };
  M.markTold(seen, tell);
  ok(seen["ski.trick"].a === 5 && seen["ski.trick"].w === 4 && seen["ghost:p1"].a === 4, "what was told is remembered");
  ok(seen["ski.jump"].a === 1, "except where the player moved in the meantime");
}

const wait = () => new Promise((done) => setTimeout(done, 0));
const open = (served, { due = false, online = true, pb = {}, own = {}, muted = [] } = {}) => {
  const chars = { c1: { pb, seen: {} } };
  const asked = [];
  const scores = {
    uploads: true,
    store: { of: (id) => chars[id], touch() {} },
    link: {
      online: () => t.online,
      char: () => ({ id: "c1", name: "Me" }),
      nick: () => "Me",
      call: async (_m, path) => (asked.push(path), served()),
    },
  };
  const t = { online, due, seen: chars.c1.seen, asked, scores };
  const m = mountFeature(
    M.feature,
    { player: { x: 0, z: 0, mode: "walk" } },
    {
      handles: {
        scores,
        ghost: { courses: [{ id: PISTE, name: "Etelä", pts: [[5, 6]] }], own: (id) => own[id] ?? null },
        today: { due: () => t.due },
        net: { mutes: { hasName: (n) => muted.includes(n) } },
        notifier: {},
      },
    },
  );
  return Object.assign(t, {
    news: m.handle,
    toasts: m.toasts,
    async play(s) {
      for (let i = 0; i < s; i++) {
        m.run(1);
        await wait();
      }
    },
  });
};
{
  const t = open(() => answer, { due: true });
  ok(t.scores.holdBack(), "new results wait for the answer");
  await t.play(3);
  ok(same(t.asked, ["/beaten"]) && !t.scores.holdBack(), "it asks once");
  ok(t.news.list().length === 3 && !t.toasts.length && !t.seen["ski.slalom"], "while the Today card is on its way nothing is said or remembered");
  ok(same(t.scores.awayNews(), []), "nor on the phone");
  t.news.told();
  t.due = false;
  await t.play(3);
  ok(!t.toasts.length && t.seen["ski.slalom"].a === 2, "the card has told it, so there is no second message");
  const lines = t.scores.awayNews();
  ok(lines.length === 3 && lines[0].text === "P2 beat you on Etelä: 1:10.0, yours 1:20.0.", `the phone has them all (${lines[0]?.text})`);
  ok(same(t.scores.awayNews(), []), "once");
}
{
  const t = open(() => answer, { pb: { "ski.slalom": { v: 24 } }, own: { [PISTE]: { time: 60 } }, muted: ["P11", "P12", "P13", "P14"] });
  await t.play(2);
  ok(t.news.list().length === 0 && !t.toasts.length, "nothing is said about results taken back or muted players");
}
{
  const t = open(() => answer);
  await t.play(2);
  ok(t.toasts.length === 1 && /^P2 beat you on Etelä, and 2 more/.test(t.toasts[0]?.text ?? t.toasts[0]), "without the card one message says it");
}
{
  const t = open(() => ({ error: "Not found", status: 404 }));
  await t.play(100);
  ok(t.asked.length === 1 && !t.toasts.length && !t.scores.holdBack(), "an older server is asked once");
  const down = open(() => null, { online: false });
  await down.play(20);
  ok(!down.asked.length && !down.scores.holdBack(), "offline nothing is asked and results are not held for long");
  down.online = true;
  await down.play(200);
  ok(down.asked.length === 3 && !down.toasts.length, "a server that does not answer is asked three times");
}

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);

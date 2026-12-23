import { clock, loadWorker, surroundings } from "./helpers/worker.mjs";

const W = await loadWorker(
  `export { Scores } from "./worker/scores.ts"; export { default as worker } from "./worker/index.ts"; export { packRun } from "./src/ghost/proto.ts";
  export { COURSES } from "./src/dayrun/plan.ts"; export { dayOf } from "./src/daily/clock.ts"; export { default as pistes } from "./worker/ghost-pistes.json";`,
);
crypto.subtle.timingSafeEqual ??= (a, b) => Buffer.from(a).equals(Buffer.from(b));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const DAY = 86_400_000;
const time = clock(Date.UTC(2026, 11, 28, 9));
const KEY = "the-owner's-own-key";
const at = surroundings();
at.ctx.storage.transactionSync = (fn) => {
  at.db.exec("BEGIN");
  try {
    const out = fn();
    at.db.exec("COMMIT");
    return out;
  } catch (e) {
    at.db.exec("ROLLBACK");
    throw e;
  }
};
const scores = new W.Scores(at.ctx, at.env);
const env = (key) => ({ ...at.env, MODERATION_KEY: key, SCORES: { idFromName: (n) => n, get: () => scores } });

let nets = 0;
const play = async (method, path, k, body, q = "") => {
  time.pass(31_000);
  const headers = { "x-score-key": `k${String(k).padStart(31, "0")}`, "cf-connecting-ip": `198.51.${100 + (nets >> 8)}.${nets++ & 255}` };
  const res = await W.worker.fetch(
    new Request(`https://game.test/api/scores${path}?c=c1${q}`, { method, headers, body: body && JSON.stringify(body) }),
    env(KEY),
    {},
  );
  return { status: res.status, ...(await res.json().catch(() => ({}))) };
};
const own = (method, q = "", { key = KEY, set = KEY, body, ip = "192.0.2.1" } = {}) =>
  W.worker.fetch(
    new Request(`https://game.test/api/moderate/results${q}`, {
      method,
      headers: { ...(key ? { authorization: `Bearer ${key}` } : {}), "cf-connecting-ip": ip },
      body: body && JSON.stringify(body),
    }),
    env(set),
    {},
  );
const found = async (q) => (await (await own("GET", q)).json()).items;
const set = async (it, hide) => (await own("POST", "", { body: { kind: it.kind, place: it.place, who: it.who, value: it.value, hide } })).status;
const send = (k, v, nick = `Aino${k}`, board = "ski.speed") => play("POST", "", k, { nick, c: "c1", s: [[board, v, ""]] });
const board = (p, k = 90, b = "ski.speed") => play("GET", "/board", k, null, `&b=${b}&p=${p}`);
const names = async (p, b) => (await board(p, 90, b)).rows.map((r) => `${r[1]} ${r[2]}`).join();

await send(1, 90);
await send(2, 229, "Cheat");
await send(3, 80);

ok((await own("GET", "", { set: "" })).status === 404, "without the secret there is nothing here");
ok((await own("GET", "", { key: "" })).status === 401 && (await own("GET", "?name=a", { key: "wrong" })).status === 401, "no key or a wrong one is refused");
{
  const [it] = await found("?name=cheat");
  const refused = await own("POST", "", { key: "wrong", body: { kind: it.kind, place: it.place, who: it.who, value: it.value, hide: true } });
  ok(refused.status === 401 && /^Cheat/.test(await names("a")), "and hides nothing");
}
for (const path of ["/results", "/modResult", "/moderate/results"])
  ok((await play("POST", path, 91, { hide: true })).status >= 400, `a player's request to the boards can't reach it (${path})`);

const cheat = (await found("?name=cheat"))[0];
ok(
  cheat.text === "229.0 km/h" && cheat.title === "Top speed on skis" && cheat.when.join() === "all time,today,this week",
  "a player is found by a part of the name",
);
ok((await found("?kind=score&place=ski.speed")).map((i) => i.nick).join() === "Cheat,Aino1,Aino3", "a list shows each result once, the best first");
ok((await set(cheat, true)) === 200, "the owner hides a result");
ok(
  (await names("a")) === "Aino1 90,Aino3 80" && (await names("w")) === "Aino1 90,Aino3 80" && (await names("d")) === "Aino1 90,Aino3 80",
  "it leaves all three boards, the others stay",
);
{
  const s = await play("GET", "/summary", 1);
  ok(s.boards["ski.speed"].top.a[0] === "Aino1" && s.boards["ski.speed"].me.a[0] === 1, "the next player is first");
  const mine = await board("a", 2);
  ok(mine.me === null && mine.total === 2, "and the hidden one has no place");
}
ok((await set(cheat, true)) === 404, "hiding it again says it is gone");
ok((await found("?hidden=1")).map((i) => `${i.nick} ${i.value} ${i.hidden}`).join() === "Cheat 229 true", "it is in the list of hidden ones");
ok((await found("?kind=score&place=ski.speed"))[0].hidden && (await found("?name=cheat"))[0].hidden, "and still found, marked as hidden");
{
  const same = await send(2, 229, "Cheat");
  const more = await send(2, 230, "Cheat");
  ok(
    same.res[0].ok && more.res[0].ok && !more.res[0].up.length && (await names("a")) === "Aino1 90,Aino3 80",
    "sending it again, or a better one, changes nothing",
  );
  time.pass(DAY);
  await send(2, 229, "Cheat");
  ok((await names("d")) === "", "nor on another day");
  await send(2, 85, "Cheat");
  ok((await names("a")) === "Aino1 90,Cheat 85,Aino3 80", "a lesser result by the same player counts");
}
await send(2, 70, "Renamed");
ok((await found("?hidden=1"))[0].nick === "Renamed", "a new name reaches the hidden result too");
ok((await set(cheat, false)) === 200 && (await names("a")) === "Renamed 229,Aino1 90,Aino3 80", "shown again, it is back with the player's best");
ok((await found("?hidden=1")).length === 0 && (await set(cheat, false)) === 404, "and no longer hidden");
{
  const it = (await found("?name=renamed")).find((i) => i.value === 85);
  await set(it, true);
  ok((await found("?hidden=1")).length === 2 && (await names("a")) === "Aino1 90,Aino3 80", "hiding a result takes the player's better ones on that list too");
  await set(it, false);
  ok((await names("d")) === "Renamed 85" && !/229/.test(await names("a")), "shown again, it comes back alone: the better one stays hidden");
  await set((await found("?hidden=1"))[0], false);
  ok(/^Renamed 229/.test(await names("a")) && (await names("d")) === "Renamed 85", "until that one is shown too");
  await set(cheat, true);
  ok((await names("a")) === "Aino1 90,Renamed 85,Aino3 80", "hidden once more, the player's lesser result is there again");
  await set(cheat, false);
}
{
  await send(5, 200, "Twice");
  await set((await found("?name=twice"))[0], true);
  await send(5, 150, "Twice");
  await set(
    (await found("?name=twice")).find((i) => !i.hidden),
    true,
  );
  await send(5, 150, "Twice");
  ok(!/Twice/.test(await names("a")), "a lesser false one can be hidden after the first");
  const lesser = (await found("?name=twice")).find((i) => i.value === 150);
  await set(lesser, false);
  ok(/Twice 150/.test(await names("a")) && (await found("?hidden=1")).some((i) => i.value === 200), "showing the lesser one leaves the better one hidden");
  await set(lesser, true);
  await set(
    (await found("?name=twice")).find((i) => i.value === 200),
    false,
  );
  ok(/Twice 200/.test(await names("a")), "showing the best one brings the best one back");
  ok(
    (await found("?hidden=1")).some((i) => i.value === 150),
    "and leaves the lesser one hidden",
  );
  await set(
    (await found("?name=twice")).find((i) => i.value === 200),
    true,
  );
  ok(!/Twice/.test(await names("a")), "hidden once more, neither is on the list");
}
{
  await send(6, 20, "Quick", "ski.slalom");
  await send(7, 40, "Slow", "ski.slalom");
  await set((await found("?name=quick"))[0], true);
  await send(6, 19, "Quick", "ski.slalom");
  ok((await names("a", "ski.slalom")) === "Slow 40", "where less is better, a faster time stays out");
  await send(6, 45, "Quick", "ski.slalom");
  ok((await names("a", "ski.slalom")) === "Slow 40,Quick 45", "and a slower one counts");
}

const PISTE = "piste33513164";
const ride = (metres, seconds) => {
  const n = Math.ceil(seconds * 4) + 1;
  const p = (i) => (metres * i) / (n - 1);
  return { t: seconds, r: W.packRun({ time: seconds, d: Array.from({ length: n }, (_, i) => [0, p(i), 0, p(i), 0, 0]).flat() }) };
};
const LEN = W.pistes[PISTE];
{
  const ghost = (k, s, nick) => play("POST", "/ghost", k, { p: PISTE, nick, ...ride(LEN, s) });
  const rows = async () => (await play("GET", "/ghost", 90, null, `&p=${PISTE}`)).rows;
  await ghost(1, LEN / 20, "Aino");
  await ghost(2, LEN / 40, "Rocket");
  const id = (await rows())[0][3];
  const it = (await found(`?kind=ghost&place=${PISTE}`))[0];
  ok(it.nick === "Rocket" && (await set(it, true)) === 200, "the owner hides a ghost");
  ok((await rows()).map((r) => r[1]).join() === "Aino" && (await play("GET", "/ghost/index", 90)).pistes[PISTE][0] === "Aino", "it is gone from the piste");
  ok((await play("GET", "/ghost/run", 90, null, `&p=${PISTE}&id=${id}`)).status === 404, "and nobody can load it");
  const again = await ghost(2, LEN / 40, "Rocket");
  ok(again.status === 200 && !again.ok && (await rows()).length === 1, "sent again, it stays out");
  ok((await ghost(2, LEN / 10, "Rocket")).ok && (await rows()).length === 2, "a slower run of the same player is taken");
  await set(it, false);
  ok(
    (await rows())[0][1] === "Rocket" && (await play("GET", "/ghost/run", 90, null, `&p=${PISTE}&id=${id}`)).run === ride(LEN, LEN / 40).r,
    "shown again, the run is whole",
  );
  await set(it, true);
  ok(
    (await rows()).map((x) => x[2]).join() === [LEN / 20, LEN / 10].map((t) => Math.round(t * 100) / 100).join(),
    "hidden once more, the slower run is there again",
  );
}
{
  const c = W.COURSES.find((x) => x.rule === "time");
  const day = W.dayOf(Date.now());
  const post = (k, s, nick) =>
    play("POST", "/dayrun", k, { d: day, k: c.id, v: Math.round((c.m / s) * 100) / 100, nick, ...ride(c.m, Math.round((c.m / s) * 100) / 100) });
  const read = (k) => play("GET", "/dayrun", k, null, `&d=${day}&k=${encodeURIComponent(c.id)}&g=1`);
  await post(1, 15, "Aino");
  await post(2, 40, "Rocket");
  const it = (await found("?name=rocket")).find((i) => i.kind === "day");
  ok((await set(it, true)) === 200, "the owner hides a run of the day");
  const r = await read(90);
  ok(r.n === 1 && r.rows.map((x) => x[1]).join() === "Aino" && r.ghosts.length === 1, "it leaves the table and the ghosts");
  const mine = await post(2, 40, "Rocket");
  ok(
    mine.status === 200 && mine.me.place === 1 && (await read(90)).n === 1,
    "sent again, it stays out, and the sender's game is answered so that it stops asking",
  );
  await set(it, false);
  ok((await read(90)).rows[0][1] === "Rocket" && (await read(90)).ghosts.length === 2, "and it can come back");
  await set(it, true);
}
{
  const lists = await (await own("GET")).json();
  ok(
    lists.map((l) => l.kind).join() === "score,score,day,ghost" && lists.every((l) => l.title && l.place),
    "the lists with something on them: boards, runs of the day, pistes",
  );
}
{
  const kinds = async () => (await found("?hidden=1")).map((i) => i.kind);
  const speed = (await found("?name=aino3"))[0];
  await set(speed, true);
  const before = (await found("?hidden=1")).find((i) => i.nick === "Aino3");
  ok((await kinds()).includes("day") && before.when.length === 3, "hidden: a run of the day, and a result in three periods");
  time.pass(20 * DAY);
  await send(8, 60);
  ok(
    !(await kinds()).includes("day") && (await found("?hidden=1")).find((i) => i.nick === "Aino3").when.join() === "all time",
    "hidden ones are thrown away when their list is",
  );
}
{
  const show = async (v) =>
    set(
      (await found("?name=layers")).find((i) => i.hidden && i.value === v),
      false,
    );
  await send(10, 219, "Layers");
  time.pass(8 * DAY);
  await send(10, 180, "Layers");
  time.pass(DAY);
  await send(10, 150, "Layers");
  await set(
    (await found("?name=layers")).find((i) => i.value === 150),
    true,
  );
  await show(150);
  ok(/Layers 150/.test(await names("a")), "a result shown again also gets the all-time place that the hidden better one held");
  time.pass(20 * DAY);
  await send(8, 62);
  await send(10, 180, "Layers");
  ok(!/Layers/.test(await names("d")), "showing the least of three leaves the bar at the next one, also when its week is over");
  await show(219);
  await send(10, 180, "Layers");
  ok(/Layers 219/.test(await names("a")) && /Layers 180/.test(await names("d")), "with nothing left hidden, everything counts");
  await set(
    (await found("?name=layers")).find((i) => i.value === 219),
    true,
  );
  ok(/Layers 180/.test(await names("a")), "a lesser result made while a false one was first takes the all-time place");
  await show(219);
  time.pass(8 * DAY);
  await send(10, 185, "Layers");
  await set(
    (await found("?name=layers")).find((i) => i.value === 219),
    true,
  );
  ok(/Layers 185/.test(await names("a")), "and the best of several does");
}
{
  await send(9, 220, "Bygone");
  time.pass(7 * DAY);
  await send(9, 150, "Bygone");
  await set(
    (await found("?name=bygone")).find((i) => i.value === 150),
    true,
  );
  time.pass(20 * DAY);
  await send(8, 61);
  await send(9, 150, "Bygone");
  ok(!/Bygone/.test(await names("a")) && !/Bygone/.test(await names("d")), "a hidden result stays out also when its day and week are over");
  await set((await found("?name=bygone"))[0], false);
  await send(9, 150, "Bygone");
  ok(/Bygone 220/.test(await names("a")) && /Bygone 150/.test(await names("d")), "until it is shown again");
}
{
  const { exec } = at.sql;
  const it = (await found("?name=bygone")).find((i) => i.value === 220);
  const all = () => JSON.stringify([exec("SELECT * FROM scores").toArray(), exec("SELECT * FROM hidden").toArray()]);
  const before = all();
  for (const hurt of [/^DELETE FROM scores/, /^INSERT INTO scores/]) {
    at.sql.exec = (q, ...args) => {
      if (hurt.test(q)) throw new Error("the disk is full");
      return exec(q, ...args);
    };
    const failed = await set(it, true).then(
      () => false,
      () => true,
    );
    at.sql.exec = exec;
    ok(failed && all() === before, `a fault half-way leaves everything as it was (${hurt.source})`);
  }
}
{
  const it = { kind: "score", place: "ski.speed", who: "0".repeat(24), value: 1 };
  for (const over of [{ kind: "toString" }, { kind: 1 }, { place: "a b" }, { who: "x" }, { value: "1" }, { hide: "yes" }])
    ok((await own("POST", "", { body: { ...it, hide: true, ...over } })).status === 400, `not a result: ${JSON.stringify(over)}`);
  ok((await own("POST", "", { body: { ...it, hide: true } })).status === 404, "a result that is not there says so");
  ok((await own("GET", "?kind=score&place=%27")).status === 400 && (await own("GET", "?name=%20")).status === 400, "nor every question is one");
  ok((await own("DELETE")).status === 405, "nothing can be deleted here");
}
ok(!/k000|"net"/.test(JSON.stringify(await found("?name=a"))), "no player's key or network is shown");

time.stop();
console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

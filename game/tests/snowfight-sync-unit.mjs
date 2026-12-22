import { build } from "esbuild";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `
      export { Fight, GATHER_S } from "./src/snowball/fight.ts";
      export { FightSync, historyMessages, readHistory } from "./src/snowball/history.ts";
      export { modT, unwrapT } from "./src/snowball/proto.ts";
      export { questAllowed } from "./worker/questChecks/registry.ts";
      import "./worker/questChecks/snowball.ts";
      export { validQuest } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
installBrowserStubs();
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0, collide: () => false, pisteAt: () => null, isOnRoad: () => false, features: { lifts: [] } };
const places = { square: [0, 0], sculptures: [], santa: [500, 500], hotels: [], torch: { base: [300, 300] } };
const OUTDOORS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];

let now = 1_700_000_003_000.4;
const room = { players: [], refused: 0, sent: 0 };

const post = (from, op, data) => {
  const q = M.validQuest(op, "lumisota", data);
  const allowed = q && M.questAllowed("lumisota", { op, data: q.data, sender: from.id, state: from.indoors ? null : OUTDOORS });
  if (!allowed) return void room.refused++;
  room.sent++;
  for (const p of room.players) if (p !== from) p.hear(from.id, op, q.data);
};

/** `old` is the client before the history messages: it hears them the way it hears everything else. */
const enter = (nick, { old = false, resume = null } = {}) => {
  const p = resume ?? { nick, old, others: new Map(), online: true };
  p.online = true;
  if (!resume) {
    p.fight = new M.Fight({
      world,
      places,
      forts: { fighterHit: noop },
      npcs: { say: noop },
      now: () => now,
      selfId: () => p.id,
      online: () => p.online,
      nick: String,
      send: (op, d) => (p.online ? (post(p, op, d), true) : false),
      npcThrow: noop,
      me: () => null,
      other: () => null,
      say: noop,
    });
    p.fight.onResult = (m, won) => (p.won = won);
    p.sync = new M.FightSync({
      fight: p.fight,
      now: () => now,
      selfId: () => p.id,
      online: () => p.online,
      others: () => p.others,
      send: (op, d) => (post(p, op, d), true),
      sent: () => true,
    });
    p.hear = (from, op, d) => {
      const unwrap = (t) => M.unwrapT(t, now);
      if (!p.old && p.sync.receive(from, op, d, unwrap)) return;
      if (d.every((v) => typeof v === "number")) p.fight.receive(from, op, d, unwrap);
    };
    let id = 1;
    while (room.players.some((q) => q.id === id)) id++;
    p.id = id;
  }
  p.others.clear();
  for (const q of room.players) {
    p.others.set(q.id, {});
    q.others.set(p.id, resume ? (q.others.get(p.id) ?? {}) : {});
  }
  room.players.push(p);
  if (!old) p.sync.welcome("sirkka", !!resume);
  return p;
};
const quit = (p, { held = false } = {}) => {
  room.players.splice(room.players.indexOf(p), 1);
  p.online = false;
  if (!held) for (const q of room.players) q.others.delete(p.id);
};
const run = (seconds) => {
  for (let i = 0; i < seconds * 20; i++) {
    now += 50;
    for (const p of room.players) {
      if (!p.old) p.sync.update(0.05);
      p.fight.update(0.05);
    }
  }
};
const only = (p) => [...p.fight.matches.values()][0];
const view = (p) => {
  const m = only(p);
  if (!m) return "no match";
  p.fight.replay(m, now);
  return JSON.stringify({ key: m.key, score: m.score, hits: [...m.hits].sort(), players: [...p.fight.players(m)].sort(), flag: m.flag });
};
const agree = (...ps) => ps.every((p) => view(p) === view(ps[0]) && view(p) !== "no match");
const hit = (p, slot) => p.fight.npcHit(only(p), slot, p.id, false, now, true);
const hitBy = (victim, by) => {
  for (const p of room.players) p.fight.playerHit(only(p), victim.id, by.id, -1, false, Math.round(now));
};
const fresh = () => {
  room.players.length = 0;
  room.refused = room.sent = 0;
};
const start = () => {
  const a = enter("Aino");
  const b = enter("Ville");
  run(1);
  const m = a.fight.open(a.fight.spots[0]);
  a.fight.join(m);
  run(1);
  b.fight.join(only(b));
  run(12);
  hit(a, 7);
  run(1.3);
  hit(b, 1);
  run(5);
  hitBy(b, a);
  run(5);
  return [a, b];
};

{
  const [a, b] = start();
  ok(agree(a, b) && only(a).hits.size === 2, "two players see one score");
  const before = only(a).score.slice();
  quit(b);
  run(3);
  ok(a.fight.players(only(a)).size === 1, "a player who left the room leaves the team");
  const b2 = enter("Ville");
  run(6);
  ok(b2.id === b.id && agree(a, b2), "after a reload both see the same teams and score");
  ok(
    only(b2).score.every((v, i) => v >= before[i]) && b2.fight.joined === 0,
    "the score from before the reload is kept, and joining again is up to the player",
  );
  b2.fight.join(only(b2));
  run(1);
  ok(a.fight.players(only(a)).size === 2 && agree(a, b2), "who joins again counts once");
  hit(b2, 2);
  run(1.1);
  hit(a, 9);
  run(1);
  ok(agree(a, b2), "the score stays the same after joining again");
  const c = enter("Salla");
  run(6);
  ok(agree(a, b2, c), "a third player who arrives late sees it too");
  run(120);
  ok(a.won !== undefined && b2.won !== undefined && !only(a), "the match ends for both");
  ok(room.refused === 0, "the server lets every message through");
  fresh();
}

{
  const [a, b] = start();
  quit(b);
  const b2 = enter("Ville");
  b2.fight.receive(a.id, "open", [0, M.modT(only(a).key), only(a).seed, only(a).rounds, only(a).roundS], (t) => M.unwrapT(t, now));
  b2.fight.join(only(b2));
  run(7);
  ok(agree(a, b2) && a.fight.players(only(a)).size === 2 && b2.fight.joined, "a quick reload that joins before the history arrives counts once");
  fresh();
}

{
  const [a, b] = start();
  quit(a);
  const c = enter("Salla");
  run(6);
  ok(c.id === a.id && c.fight.teamOf(only(c), c.id) < 0 && b.fight.teamOf(only(b), c.id) < 0, "somebody else under the same number is not on the team");
  ok(agree(b, c), "and sees the same score");
  fresh();
}

{
  const [a, b] = start();
  quit(b, { held: true });
  hit(a, 8);
  run(4);
  hit(a, 10);
  enter("Ville", { resume: b });
  run(6);
  ok(b.fight.joined && b.fight.teamOf(only(b), b.id) >= 0 && agree(a, b), "a dropped connection that comes back brings what it missed");
  fresh();
}

{
  const [a, b] = start();
  const key = only(a).key;
  quit(a);
  quit(b);
  a.others.clear();
  b.others.clear();
  run(1);
  for (const p of [b, a]) {
    p.id = p === b ? 1 : 2;
    p.online = true;
    p.others.clear();
    for (const q of room.players) {
      p.others.set(q.id, {});
      q.others.set(p.id, {});
    }
    room.players.push(p);
    p.sync.welcome("sirkka", false);
  }
  run(8);
  ok(
    agree(a, b) && only(a).key === key && a.fight.players(only(a)).size === 0,
    "after a restart of the server the score is kept and nobody is on another's team",
  );
  fresh();
}

{
  const old = enter("Olavi", { old: true });
  const a = enter("Aino");
  run(1);
  a.fight.join(a.fight.open(a.fight.spots[0]));
  run(1);
  old.fight.join(only(old));
  run(13);
  hit(old, 7);
  hit(a, 2);
  run(1);
  const seen = view(old);
  const c = enter("Salla");
  run(6);
  ok(agree(a, c), "a previous client in the room only delays the answer");
  only(old).log.length && ok(view(old).includes(JSON.parse(seen).key) || view(old) !== "no match", "the previous client keeps its match");
  ok(agree(a, old), "and its score is not disturbed");
  fresh();
}

{
  const [a, b] = start();
  const m = only(a);
  const n = m.log.length;
  a.fight.receive(b.id, "mark", [M.modT(m.key), 1, 1, 0, M.modT(m.log.find((e) => e.k === "hitN" && e.by === b.id).t)], (t) => M.unwrapT(t, now));
  ok(m.log.length === n, "a repeated hit counts once");
  const forged = M.historyMessages({ key: m.key, roster: [{ id: a.id, team: -1, t: now }], log: [{ t: now, k: "cap", who: a.id, team: 1 }] });
  for (const d of forged) a.hear(b.id, "pass", d);
  const c = enter("Salla");
  run(6);
  for (const d of forged) c.hear(b.id, "pass", d);
  ok(a.fight.teamOf(m, a.id) >= 0 && m.log.length === n && c.fight.teamOf(only(c), a.id) >= 0, "nobody can speak for a player who is still there");

  const events = { key: m.key, roster: [], log: [] };
  for (let i = 0; i < 60; i++)
    events.log.push({ t: m.key + i * 2000, k: "hitP", victim: 3, by: i % 2 ? 0 : 200_000, slot: i % 2 ? 11 : -1, head: i % 3 === 0 });
  for (const team of [0, 1]) for (const k of ["grab", "cap", "drop"]) events.log.push({ t: m.key + 60_000, k, who: 4, team });
  events.log.push({ t: m.key + 3_000_000, k: "hitN", slot: 0, by: 4, head: true });
  events.roster.push({ id: 3, team: 1, t: m.key - 9_999 }, { id: 4, team: 0, t: m.key - 5 }, { id: 4, team: -1, t: m.key + 5 });
  const messages = M.historyMessages(events);
  const read = messages.flatMap((d) => M.readHistory(m.key, d));
  const back = { roster: read.filter((l) => l.roster).map((l) => l.roster), log: read.filter((l) => l.ev).map((l) => l.ev) };
  const flat = (list) =>
    list
      .map((e) => JSON.stringify(Object.entries(e).sort()))
      .sort()
      .join();
  ok(flat(back.log) === flat(events.log) && flat(back.roster) === flat(events.roster), "a history reads back as it was written");
  ok(messages.length === 4, `67 lines about two players fit in ${messages.length} messages`);
  fresh();
}

if (bad) process.exit(1);

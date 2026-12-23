import { build } from "./helpers/build.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";

const out = await build({
  stdin: {
    contents: `
      export { Fight, GATHER_S } from "./src/snowball/fight.ts";
      export { FightSync, historyMessages, readHistory } from "./src/snowball/history.ts";
      export { QuestAllowance } from "./src/net/questAllowance.ts";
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
  write: false,
  logLevel: "silent",
  define: { "import.meta.env": '{"DEV":false}' },
});
installBrowserStubs();
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
Math.random = () => 0.5;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const world = { heightAt: () => 0, collide: () => false, pisteAt: () => null, isOnRoad: () => false, features: { lifts: [] } };
const places = { square: [0, 0], sculptures: [], santa: [500, 500], hotels: [], torch: { base: [300, 300] } };
const OUTDOORS = [0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, ""];

let now = 1_700_000_003_000.4;
const room = { players: [], held: new Set(), refused: 0, sent: 0 };

const post = (from, op, data) => {
  const q = M.validQuest(op, "lumisota", data);
  const allowed = q && M.questAllowed("lumisota", { op, data: q.data, sender: from.id, state: from.indoors ? null : OUTDOORS });
  if (!allowed) return void room.refused++;
  room.sent++;
  for (const p of room.players) if (p !== from) p.hear(from.id, op, q.data);
};

/** `old` is the client before the history messages: it hears them the way it hears everything else. */
const enter = (nick, { old = false, resume = null, renew = false, heldId = 0, refuse = 0 } = {}) => {
  const p = resume ?? { nick, old, refuse, refusals: 0, others: new Map(), online: true };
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
      near: (id, at, metres) => p.near?.(id, at, metres) ?? true,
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
      tell: (op, d) => {
        if (p.refuse > 0 || (p.allowance && !p.allowance.take(now, true))) {
          p.refuse = Math.max(0, p.refuse - 1);
          p.refusals++;
          return false;
        }
        post(p, op, d);
        return true;
      },
    });
    p.hear = (from, op, d) => {
      const unwrap = (t) => M.unwrapT(t, now);
      if (!p.old && p.sync.receive(from, op, d, unwrap)) return;
      if (d.every((v) => typeof v === "number")) p.fight.receive(from, op, d, unwrap);
    };
    let id = 1;
    while (id === heldId || room.players.some((q) => q.id === id)) id++;
    p.id = id;
  }
  if (!resume || renew) p.body = {};
  room.held.delete(p);
  p.others.clear();
  for (const q of room.held) p.others.set(q.id, q.body);
  for (const q of room.players) {
    p.others.set(q.id, q.body);
    q.others.set(p.id, p.body);
  }
  room.players.push(p);
  if (!old) p.sync.welcome("sirkka", !!resume);
  return p;
};
const quit = (p, { held = false } = {}) => {
  room.players.splice(room.players.indexOf(p), 1);
  p.online = false;
  if (held) room.held.add(p);
  else for (const q of room.players) q.others.delete(p.id);
};
const run = (seconds) => {
  for (let i = 0; i < seconds * 20; i++) {
    now += 50;
    for (const p of room.players) {
      if (p.paused) continue;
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
const restart = (...ps) => {
  for (const p of ps) {
    quit(p);
    p.others.clear();
  }
  run(1);
  ps.reverse().forEach((p, i) => {
    p.id = i + 1;
    p.online = true;
    for (const q of room.players) {
      p.others.set(q.id, {});
      q.others.set(p.id, {});
    }
    room.players.push(p);
    p.sync.welcome("sirkka", false);
  });
};
const fresh = () => {
  room.players.length = 0;
  room.held.clear();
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
  const said = [];
  for (const p of [a, b]) p.fight.onResult = (m) => said.push(m.score.join());
  const end = a.fight.endT(only(a));
  now = end - 400;
  run(0.3);
  const late = Math.round(now);
  a.fight.playerHit(only(a), b.id, a.id, -1, false, late);
  run(0.6);
  ok(now > end && said.length === 0, "the result waits a moment for a hit still on its way");
  b.fight.playerHit(only(b), b.id, a.id, -1, false, late);
  run(1.5);
  ok(said.length === 2 && said[0] === said[1], "so both friends are told the same score");
  run(10);
  ok(said.length === 2, "once");
  fresh();
}
{
  const [, b] = start();
  let paid = 0;
  b.fight.onResult = () => paid++;
  now = b.fight.endT(only(b));
  run(0.3);
  b.paused = true;
  run(12);
  b.paused = false;
  run(1);
  ok(paid === 1 && b.fight.matches.size === 0, "who opens the map right at the end is still paid, once");
  fresh();
}
{
  const [, b] = start();
  let paid = 0;
  b.fight.onResult = () => paid++;
  now = b.fight.endT(only(b)) + 60_000;
  run(1);
  ok(paid === 0 && b.fight.matches.size === 0, "a fight that was never seen to end, as when the clock jumps, pays nothing");
  fresh();
}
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
  c.fight.join(only(c));
  run(1);
  ok(agree(b, c) && !only(c).hits.get(c.id) && !only(b).hits.get(c.id), "nor gets the hits of the player who had the number");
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
  hit(a, 8);
  run(1);
  restart(a, b);
  run(8);
  ok(
    agree(a, b) && only(a).key === key && a.fight.players(only(a)).size === 0 && only(a).hits.size === 0,
    "after a restart of the server the score is kept and nobody has another's team or hits",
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
  hitBy(a, old);
  hitBy(old, a);
  run(1);
  const seen = view(old);
  const c = enter("Salla");
  run(6);
  ok(agree(a, c), "a previous client in the room only delays the answer");
  const [then, later] = [JSON.parse(seen), JSON.parse(view(old))];
  ok(later.key === then.key && later.hits.length === 2 && String(later.hits) === String(then.hits), "the previous client keeps its match and hits");
  ok(agree(a, old), "and its score is not disturbed");
  fresh();
}

{
  const [a, b] = start();
  const m = only(a);
  const n = m.log.length;
  a.fight.receive(b.id, "mark", [M.modT(m.key), 1, 1, 0, M.modT(m.log.find((e) => e.k === "hitN" && e.by === b.id).t)], (t) => M.unwrapT(t, now));
  ok(m.log.length === n, "a repeated hit counts once");
  const forged = [-1, -2].flatMap((team) =>
    M.historyMessages({ key: m.key, roster: [{ id: a.id, team, t: now }], log: [{ t: now, k: "cap", who: a.id, team: 1 }] }),
  );
  for (const d of forged) a.hear(b.id, "pass", d);
  const c = enter("Salla");
  run(6);
  const heard = only(c).log.length;
  for (const d of forged) c.hear(b.id, "pass", d);
  ok(
    a.fight.teamOf(m, a.id) >= 0 && m.log.length === n && only(c).log.length === heard && c.fight.teamOf(only(c), a.id) >= 0,
    "nobody can speak for a player who is still there",
  );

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

for (const gap of [-0.2, 0.05, 0.3, 0.6]) {
  const [a, b] = start();
  if (gap < 0) {
    quit(b);
    run(-gap);
  }
  const c = enter("Salla");
  if (gap > 0) {
    run(gap);
    quit(b);
  }
  run(9);
  ok(agree(a, c) && a.fight.players(only(a)).size === 1, `a player who leaves ${gap} s after another arrives is off the team for both`);
  fresh();
}

{
  const [a, b] = start();
  quit(b);
  const b2 = enter("Ville");
  b2.fight.ensure(0, only(a).key, only(a).seed, only(a).rounds, only(a).roundS, true);
  a.paused = true;
  run(20);
  hit(b2, 1);
  ok(!agree(a, b2), "nobody answers while the only other player is in a menu");
  a.paused = false;
  run(8);
  ok(agree(a, b2), "the answer is still taken when it comes late");
  fresh();
}

{
  const [a, b] = start();
  b.fight.event(only(b), "grab", 0);
  run(0.5);
  ok(only(a).flag[0] === b.id && only(b).flag[0] === b.id, "both see who carries the flag");
  quit(b);
  run(2);
  const c = enter("Salla");
  run(6);
  c.fight.join(only(c));
  run(1);
  ok(c.id === b.id && only(a).flag[0] === 0 && only(c).flag[0] === 0, "a flag whose carrier left the room goes home");
  fresh();
}

{
  const [a, b] = start();
  b.indoors = true;
  b.fight.leave(only(b));
  run(1);
  ok(room.refused === 0 && agree(a, b) && a.fight.players(only(a)).size === 1, "going indoors takes a player off the team for both");
  fresh();
}

{
  const a = enter("Aino");
  a.fight.join(a.fight.open(a.fight.spots[0]));
  run(12);
  const clock = now;
  quit(a, { held: true });
  now = 5000;
  a.fight.leave(only(a));
  now = clock + 5000;
  enter("Aino", { resume: a });
  run(1);
  ok(a.fight.joined === only(a).key && a.fight.teamOf(only(a), a.id) >= 0, "who comes back to the team can also leave it");
  fresh();
}

{
  const [a, b] = start();
  quit(b, { held: true });
  run(4);
  enter("Ville", { resume: b, renew: true });
  const c = enter("Salla");
  run(10);
  ok(agree(a, b, c) && a.fight.players(only(a)).size === 2, "a player whose connection comes back stays on the team when the room draws them anew");
  fresh();
}

for (const [how, leave] of [
  ["left the fight and then the room", (a, b) => (b.fight.leave(only(b)), run(1), quit(b), run(2))],
  [
    "left while the other's connection was down",
    (a, b) => (quit(a, { held: true }), run(1), quit(b), a.others.delete(b.id), run(1), enter("Aino", { resume: a }), run(1)),
  ],
  ["left long before the other closed a menu", (a, b) => ((a.paused = true), quit(b), run(1))],
]) {
  const [a, b] = start();
  leave(a, b);
  const c = enter("Salla");
  run(a.paused ? 25 : 8);
  a.paused = false;
  run(8);
  c.fight.join(only(c));
  run(1);
  ok(c.id === b.id && agree(a, c) && !only(a).hits.get(c.id), `nobody gets the hits of a player who ${how}`);

  const forged = M.historyMessages({ key: only(a).key, roster: [{ id: c.id, team: -2, t: now }], log: [] });
  for (const d of forged) a.hear(99, "pass", d);
  ok(a.fight.teamOf(only(a), c.id) >= 0, "nor can somebody else send the newcomer away");
  fresh();
}

for (const wait of [1, 1.7, 2.4, 3.1]) {
  const [a, b] = start();
  const c = enter("Salla");
  run(wait);
  hit(a, 8);
  b.fight.event(only(b), "grab", 0);
  run(8);
  ok(agree(a, b, c) && only(c).log.length === only(a).log.length, `a hit ${wait} s after an arrival reaches the newcomer`);
  fresh();
}

{
  const [a] = start();
  const c = enter("Salla");
  const hear = c.hear;
  let lost = 0;
  c.hear = (from, op, d) => (op === "pass" && d[1] !== 0 && !lost++ ? undefined : hear(from, op, d));
  run(20);
  ok(lost > 1 && agree(a, c) && only(c).log.length === only(a).log.length, "a history that lost a message is asked for again");
  fresh();
}

{
  const [a, b] = start();
  a.paused = true;
  quit(b);
  const b2 = enter("Ville");
  b2.fight.ensure(0, only(a).key, only(a).seed, only(a).rounds, only(a).roundS, true);
  run(20);
  hit(b2, 1);
  const c = enter("Salla");
  run(20);
  a.paused = false;
  run(12);
  ok(agree(a, b2, c) && only(c).log.length === only(a).log.length, "who saw only a part does not keep the whole history from the others");
  fresh();
}

{
  const [a, b] = start();
  a.paused = true;
  quit(b);
  const c = enter("Salla");
  c.fight.join(c.fight.ensure(0, only(a).key, only(a).seed, only(a).rounds, only(a).roundS, true));
  run(25);
  a.paused = false;
  run(8);
  ok(c.id === b.id && agree(a, c) && !only(a).hits.get(c.id), "nor when the newcomer joined long before the menu closed");
  fresh();
}

{
  const [, b] = start();
  quit(b);
  b.online = true;
  b.sync.welcome("elsewhere", false);
  ok(b.fight.matches.size === 0 && !b.fight.joined, "another room starts without the match");
  fresh();
}

{
  const a = enter("Aino");
  const spot = a.fight.spots[0];
  run(60);
  const said = (id, op, d) => a.hear(id, op, d);
  const at = (s) => M.modT(now + s * 1000);
  said(9, "roster", [at(5), 0, 1, 2, 60, 0]);
  ok(a.fight.matches.size === 0, "a match nobody asked about is not believed");
  said(9, "open", [0, at(400), 1, 2, 60]);
  said(9, "open", [0, at(8), 1, 5, 600]);
  ok(a.fight.matches.size === 0, "nor one far ahead, or one that takes the spot for an hour");
  a.near = (_id, at, metres) => Math.hypot(at.x - spot.x - 300, at.z - spot.z) <= metres;
  said(9, "open", [0, at(8), 1, 2, 60]);
  ok(a.fight.matches.size === 0, "nor one opened from across the map");
  const m = a.fight.open(spot);
  a.fight.join(m);
  run(12);
  a.near = null;
  said(9, "open", [0, M.modT(m.key - 1000), 1, 2, 60]);
  ok(only(a) === m && a.fight.joined === m.key, "a match under way is not replaced");
  said(9, "mark", [M.modT(m.key), 1, 15, 0, at(0)]);
  said(9, "mark", [M.modT(m.key), 3, 7, 0, at(0)]);
  said(9, "mark", [M.modT(m.key), 3, 1, 0, at(60)]);
  said(9, "mark", [M.modT(m.key), 3, 1, 0, at(-600)]);
  ok(!m.log.some((e) => e.who === 9 || e.by === 9), "a hit on nobody, a third team and another time are dropped");
  for (let i = 0; i < 1000; i++) {
    said(9, "join", [M.modT(m.key), 0, M.modT(now - i)]);
    said(9, "mark", [M.modT(m.key), 1, 3, 0, M.modT(now - i)]);
  }
  ok(m.roster.length <= 45 && m.log.length <= 210, "one player cannot fill the match's history");
  fresh();
}

{
  const a = enter("Aino");
  a.fight.join(a.fight.open(a.fight.spots[0]));
  run(12);
  a.paused = true;
  run(1);
  const b = enter("Ville");
  b.fight.ensure(0, only(a).key, only(a).seed, only(a).rounds, only(a).roundS, false);
  b.fight.join(only(b));
  run(1);
  hit(b, only(b).roster.at(-1).team ? 1 : 7);
  run(1);
  const points = only(a).log.length;
  quit(a, { held: true });
  run(1);
  quit(b);
  a.others.delete(b.id);
  run(1);
  a.paused = false;
  enter("Aino", { resume: a });
  run(1);
  ok(points > 0 && a.fight.teamOf(only(a), b.id) < 0, "who came and left behind a menu, during a lost connection, is off the team");
  const c = enter("Salla");
  run(8);
  c.fight.join(only(c));
  run(1);
  ok(c.id === b.id && agree(a, c) && !only(a).hits.get(c.id), "and their hits do not go to the next player with the number");
  fresh();
}

for (const [how, joins, back] of [
  ["watches", false, 24],
  ["joins", true, 24],
  ["joins and the first is soon back", true, 9],
]) {
  const [a, b] = start();
  const m = only(a);
  const lines = m.log.length;
  const score = JSON.parse(view(a)).score;
  quit(a, { held: true });
  run(1);
  quit(b);
  a.others.delete(b.id);
  run(1);
  const c = enter("Salla", { heldId: a.id });
  c.others.set(a.id, {});
  c.fight.ensure(0, m.key, m.seed, m.rounds, m.roundS, true);
  run(back - 4);
  if (joins) c.fight.join(only(c));
  run(1);
  hit(c, 2);
  enter("Aino", { resume: a });
  const sent = room.sent;
  run(40);
  ok(
    c.id === b.id && agree(a, c) && m.log.length > lines - 1 && only(c).log.length === m.log.length && a.fight.teamOf(m, a.id) >= 0,
    `a newcomer who ${how} does not make the others' hits vanish`,
  );
  ok(
    a.fight.players(m).size === (joins ? 2 : 1) && score.every((v, i) => only(c).score[i] >= v) && !(only(c).hits.get(c.id) > 1),
    "nor gets them, and who left is off the team",
  );
  ok(room.sent - sent < 45, `with few messages (${room.sent - sent})`);
  fresh();
}

{
  const [a, b] = start();
  quit(a, { held: true });
  run(1);
  const c = enter("Salla", { heldId: a.id });
  c.others.set(a.id, {});
  run(0.2);
  b.paused = true;
  c.fight.ensure(0, only(a).key, only(a).seed, only(a).rounds, only(a).roundS, true);
  run(22);
  enter("Aino", { resume: a, renew: true });
  run(12);
  b.paused = false;
  run(20);
  ok(agree(a, b, c) && a.fight.players(only(a)).size === 2, "a friend who only sat behind a menu meanwhile is still on the team");
  fresh();
}

for (const [how, leave] of [
  ["left the room", (b) => quit(b)],
  ["left the team", (b) => b.fight.leave(only(b))],
  ["changed teams", (b) => (b.fight.leave(only(b)), run(1), b.fight.join(only(b)))],
]) {
  const [a, b] = start();
  const c = enter("Salla");
  run(8);
  c.fight.join(only(c));
  run(1);
  const all = [a, b, c];
  for (const p of all) quit(p, { held: true });
  run(1);
  for (const p of all) enter(p.nick, { resume: p });
  run(12);
  for (const p of all) p.fight.join(only(p));
  run(1);
  quit(c, { held: true });
  run(1);
  const slot = only(b).roster.findLast((r) => r.id === b.id).team ? 0 : 6;
  hit(b, slot + 1);
  run(2);
  hit(b, slot + 2);
  run(1);
  leave(b);
  if (!room.players.includes(b)) c.others.delete(b.id);
  run(1);
  enter("Salla", { resume: c });
  run(40);
  const lastHit = only(a).log.findLast((e) => e.by === b.id).t;
  ok(
    agree(a, c) && only(a).roster.find((r) => r.id === b.id && r.team < 0 && r.t > lastHit - 4000).t > lastHit,
    `who comes back does not undo the last hits of one who ${how} meanwhile`,
  );
  fresh();
}

{
  const [a, b] = start();
  const c = enter("Salla");
  run(8);
  c.fight.join(only(c));
  run(5);
  const slot = only(a).roster.findLast((r) => r.id === a.id).team ? 0 : 6;
  quit(b, { held: true });
  run(1);
  hit(a, slot + 1);
  run(2);
  quit(a);
  b.others.delete(a.id);
  run(1.2);
  quit(c, { held: true });
  run(4);
  enter("Ville", { resume: b });
  c.others.delete(a.id);
  run(2);
  quit(b, { held: true });
  run(6);
  enter("Ville", { resume: b });
  run(3);
  enter("Salla", { resume: c });
  run(50);
  ok(agree(b, c), "two who were away at different times agree on when a third left");
  fresh();
}

{
  const [a, b] = start();
  for (let i = 0; i < 26; i++) {
    hit(a, i % 6);
    hit(b, i % 6);
    run(1.1);
  }
  const busy = (p) => Object.assign(p, { allowance: new M.QuestAllowance(), refusals: 0 });
  busy(a);
  busy(b);
  const heard = [];
  const c = enter("Salla");
  const hear = c.hear;
  c.hear = (from, op, d) => (heard.push([from, op, now]), hear(from, op, d));
  let held = 0;
  for (let i = 0; i < 12; i++) {
    for (const p of [a, b]) {
      if (!p.allowance.take(now) || !p.allowance.take(now)) held++;
      hit(p, i % 6);
    }
    run(1);
  }
  ok(a.refusals > 0, `telling the story waits for the player (${a.refusals} refusals)`);
  ok(held === 0, "while a throw and a hit every second always go out");
  ok(agree(a, b, c) && only(c).log.length === only(a).log.length, "and the newcomer still gets all of it");
  const rosters = heard.filter((m) => m[1] === "roster");
  ok(new Set(rosters.map((m) => m[0])).size === 1, "from one player");
  fresh();
}

{
  const [a] = start();
  const c = enter("Salla", { refuse: 12 });
  ok(c.refusals === 12 - c.refuse && c.refusals === 1, "the first question of a newcomer can be refused");
  run(9);
  ok(c.refuse === 0 && agree(a, c), "and is asked again");
  fresh();
}

{
  const [a, b] = start();
  quit(b);
  run(3);
  a.refuse = 5;
  const c = enter("Salla");
  const order = [];
  const hear = c.hear;
  c.hear = (from, op, d) => {
    order.push(op === "pass" && d[1] === 0 ? "end" : op);
    if (order.length === 1) a.refuse = 9;
    hear(from, op, d);
  };
  run(12);
  ok(a.refusals === 14 && agree(a, c), "a refused start of the story is told again by the only one who knows it");
  ok(order[0] === "roster" && order.indexOf("end") === order.length - 1 && order.length > 2, `in order (${order.join()})`);
  fresh();
}

{
  const [a, b] = start();
  quit(b);
  run(3);
  const c = enter("Salla");
  const hear = c.hear;
  let stories = 0;
  c.hear = (from, op, d) => {
    if (op === "roster" && ++stories <= 5) a.refuse = 80;
    hear(from, op, d);
  };
  run(80);
  ok(stories === 6 && agree(a, c), `a story that keeps breaking off is asked for until it is whole (${stories} times)`);
  fresh();
}

if (bad) process.exit(1);

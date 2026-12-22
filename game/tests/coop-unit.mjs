import assert from "node:assert/strict";
import { buildArt } from "./helpers/art.mjs";
import { questNet } from "./helpers/questNet.mjs";

let clock = 100_000;
performance.now = () => clock;
Date.now = () => clock + 1e12;
let tab = null;
globalThis.sessionStorage = {
  getItem: (k) => tab.get(k) ?? null,
  setItem: (k, v) => void tab.set(k, v),
  removeItem: (k) => void tab.delete(k),
};

const load = async (contents) => {
  const out = await buildArt({ contents });
  return import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
};
const { Coop, QUEST_BY_ID, validQuest } = await load(`
export { Coop } from "./src/quests/coop.ts";
export { QUEST_BY_ID } from "./src/quests/defs.ts";
export { validQuest } from "./src/net/protocol.ts";`);

const BASE = { x: 0, z: 0 };
const TOP = { x: 900, z: 900 };
const HALL = { x: -900, z: -900 };

function room() {
  const all = [];
  const refused = [];
  const queue = [];
  const flush = () => {
    while (queue.length) {
      const [from, m] = queue.shift();
      for (const p of all) if (p.online) p.as(() => p.net.hearQuest(from.id, from.nick, m.op, m.qid, m.data));
    }
  };
  const lowest = () => {
    let id = 1;
    while (all.some((q) => q.id === id)) id++;
    return id;
  };
  const player = (id, nick = `P${id}`) => {
    const p = {
      id,
      nick,
      tab: new Map(),
      online: true,
      held: false,
      limited: false,
      tokens: 5.5,
      tokenT: clock,
      paid: [],
      toasts: [],
      x: 500,
      z: 500,
      mode: "walk",
    };
    p.as = (fn) => {
      tab = p.tab;
      return fn();
    };
    p.boot = () => {
      const { listenQuest, hearQuest } = questNet();
      p.net = {
        listenQuest,
        hearQuest,
        get selfId() {
          return p.id;
        },
        client: {
          get isOnline() {
            return p.online;
          },
        },
        chat: { line() {} },
        remotes: { map: new Map() },
        sendQuest(op, qid, data) {
          p.tokens = Math.min(5.5, p.tokens + ((clock - p.tokenT) / 1000) * 2.9);
          p.tokenT = clock;
          if (!p.online || p.limited || p.tokens < 1) return false;
          p.tokens--;
          if (op === "roster") assert.ok(!data.some((v) => v < 0), "a member list holds only real numbers");
          if (op === "prog" && data.length > 2) assert.ok(data[2] >= 0 && !data.slice(3).some((v) => String(v).includes("-")), "so does the relay's state");
          const m = validQuest(op, qid, data);
          if (m) queue.push([{ id: p.id, nick: p.nick }, m]);
          else refused.push([op, qid, data]);
          return true;
        },
      };
      p.as(() => {
        p.coop = new Coop(p.net, { toast: (t) => p.toasts.push(t), reward: (def, _extra, bonus) => (p.paid.push(def.id), (p.bonus = bonus)) });
      });
    };
    p.tick = (o = {}) =>
      p.as(() => {
        const map = p.net.remotes.map;
        map.clear();
        for (const q of all)
          if (q !== p && (q.online || q.held) && p.online)
            map.set(q.id, { nick: q.nick, cur: { x: q.x, z: q.z, interior: "", mode: q.mode, flags: 0, veh: 0, vcol: 0 } });
        const s = { player: { x: p.x, z: p.z, mode: p.mode, venueId: p.venueId }, interior: null, stats: { hasSkis: true } };
        p.coop.tick(s, {
          s,
          dt: 0.5,
          moved: 0,
          drinks: 0,
          places: { frontBase: BASE, summit: TOP, areena: HALL },
          giver: () => BASE,
          nearestBar: () => null,
          ...o,
        });
        p.s = s;
      });
    p.group = () => p.as(() => p.coop.mine());
    p.start = (qid) => (p.as(() => p.coop.start(QUEST_BY_ID.get(qid))), flush());
    p.join = () => {
      const g = p.as(() =>
        p.coop.joinable("instructor").concat(p.coop.joinable("sculptor"), p.coop.joinable("tourist"), p.coop.joinable("teemu"), p.coop.joinable("bartender")),
      )[0];
      if (g) p.as(() => p.coop.join(g));
      flush();
      return !!g;
    };
    p.leave = () => (p.as(() => p.coop.leave()), flush());
    p.pass = (to) => {
      for (const q of all) if (q !== p) q.z = p.z + 200;
      Object.assign(to, { x: p.x + 2, z: p.z });
      p.tick();
      const ok = p.as(() => p.coop.pass(p.s));
      flush();
      return ok;
    };
    p.ski = (m) => {
      p.mode = "ski";
      for (let d = 0; d < m; d += 10) p.tick({ moved: 10 });
      flush();
    };
    // a closed page frees its number, and whoever comes next gets the lowest free one
    p.close = () => {
      p.online = false;
      p.closed = true;
      p.id = 0;
    };
    p.open = () => {
      p.id = lowest();
      p.online = true;
      p.closed = false;
      p.boot();
    };
    p.reload = (seconds) => {
      p.close();
      pass(seconds);
      p.open();
      pass(3);
    };
    // a lost connection keeps its number for 30 s, so the others still see the player
    p.drop = () => {
      p.online = false;
      p.held = true;
      p.heldT = clock;
    };
    p.resume = () => {
      if (!p.held) p.id = lowest();
      p.online = true;
      p.held = false;
      pass(3);
    };
    all.push(p);
    p.boot();
    return p;
  };
  const pass = (seconds) => {
    for (let t = 0; t < seconds; t += 0.5) {
      clock += 500;
      for (const p of all)
        if (p.held && clock - p.heldT > 30_000) {
          p.held = false;
          p.id = 0;
        }
      for (const p of all) if (!p.closed && !p.loading) p.tick();
      flush();
    }
  };
  return { player, pass, refused, all };
}

const relay = () => {
  const r = room();
  const a = r.player(1);
  const b = r.player(2);
  r.pass(1);
  a.start("relay");
  assert.ok(b.join(), "the second player is offered the group");
  r.pass(1);
  a.ski(120);
  assert.ok(a.pass(b), "the baton is handed over");
  r.pass(2);
  return { ...r, a, b };
};
const relayOfFour = () => {
  const r = relay();
  const c = r.player(3);
  const d = r.player(4);
  r.pass(2);
  assert.ok(c.join());
  assert.ok(d.join());
  r.pass(3);
  return { ...r, c, d };
};
const finishRelay = (p) => {
  p.ski(120);
  Object.assign(p, BASE);
};

{
  const { a, b, c, d, pass } = relayOfFour();
  const offered = () => {
    b.tick();
    return b.as(() => b.coop.passTarget(b.s)?.id);
  };
  b.ski(120);
  Object.assign(a, { x: b.x + 1, z: b.z });
  Object.assign(c, { x: b.x + 5, z: b.z });
  d.z = b.z + 200;
  assert.equal(offered(), 3, "the baton is offered to who still needs a leg, not to a nearer friend who is done");
  c.z = b.z + 200;
  assert.equal(offered(), 1, "with nobody else near, a friend who is done can hold it");
  assert.ok(b.pass(c));
  pass(1);
  c.ski(120);
  assert.ok(c.pass(d));
  pass(1);
  finishRelay(d);
  pass(2);
  assert.deepEqual([a.paid, b.paid, c.paid, d.paid], Array(4).fill(["relay"]), "four friends finish the relay and are paid once each");
}

{
  const { a, b, pass, refused } = relay();
  b.reload(15);
  assert.equal(b.group()?.holder, 2, "a reloaded baton holder still holds it");
  finishRelay(b);
  pass(2);
  assert.deepEqual([a.paid, b.paid], [["relay"], ["relay"]], "the relay is finished after the holder's reload, paid once each");
  assert.deepEqual(refused, [], "the server accepts every message");
}

{
  const { a, b, pass } = relay();
  a.reload(15);
  assert.equal(a.group()?.host, 1, "a reloaded leader still leads");
  assert.equal(b.group()?.host, 1, "the others keep the leader");
  finishRelay(b);
  pass(2);
  assert.deepEqual([a.paid, b.paid], [["relay"], ["relay"]], "the relay is finished after the leader's reload");
}

{
  const { a, b, pass } = relay();
  b.reload(60);
  assert.equal(b.group(), null, "a player away for too long is out");
  assert.ok(
    b.toasts.some((t) => t.includes("too long")),
    "and is told so",
  );
  assert.deepEqual(a.group()?.members, [1], "the group knows");
  assert.equal(a.group()?.holder, 1, "the baton goes back to the leader");
  assert.ok(b.join(), "they can join again");
  pass(1);
  assert.deepEqual(a.group()?.members, [1, 2]);
}

{
  const { a, b, pass, player } = relay();
  a.reload(41);
  assert.equal(b.group()?.host, 2, "a leader back after too long hands the lead over");
  assert.equal(a.group(), null);
  const c = player(3);
  pass(1);
  assert.ok(c.join(), "a newcomer can still join");
}

{
  const { a, b, pass, player } = relay();
  const c = player(3);
  pass(2);
  assert.ok(c.join(), "a friend who opens the game after a pass can join");
  pass(1);
  assert.equal(c.group().holder, 2, "and knows who holds the baton");
  b.ski(120);
  assert.ok(b.pass(c));
  finishRelay(c);
  pass(2);
  assert.deepEqual([a.paid, b.paid, c.paid], [["relay"], ["relay"], ["relay"]], "the latecomer can finish the relay");
}

{
  const { a, b, pass, player } = relay();
  const c = player(3);
  pass(2);
  c.join();
  pass(1);
  c.limited = true;
  c.leave();
  c.limited = false;
  assert.ok(c.as(() => c.coop.joinable("instructor")).length, "the giver offers the group again at once");
  pass(20);
  assert.equal(c.group(), null, "a later member list does not pull them back in");
  assert.deepEqual(a.group().members, [1, 2]);
  assert.ok(c.join(), "they can come back");
  pass(1);
  assert.deepEqual(
    [a, b, c].map((p) => p.group()?.members),
    [
      [1, 2, 3],
      [1, 2, 3],
      [1, 2, 3],
    ],
  );
  a.leave();
  pass(1);
  assert.deepEqual(
    [b, c].map((p) => p.group()?.host),
    [2, 2],
    "the lowest id leads when the leader leaves",
  );
  assert.ok(a.join(), "the old leader is offered the group under its new leader");
}

{
  const r = room();
  const ps = Array.from({ length: 8 }, (_, i) => r.player(i + 1));
  r.pass(1);
  ps[0].start("conga");
  const joined = ps.slice(1).map((p) => p.join());
  r.pass(20);
  assert.deepEqual(joined, [true, true, true, true, true, true, false], "seven fit, the eighth is not offered the group");
  assert.deepEqual(r.refused, [], "the server accepts the full member list");
}

{
  const r = room();
  const a = r.player(1);
  const b = r.player(2);
  const c = r.player(3);
  r.pass(1);
  a.start("conga");
  b.join();
  c.join();
  r.pass(1);
  for (let i = 0; i < 10; i++) a.tick({ moved: 10 });
  r.pass(3);
  a.reload(15);
  assert.equal(a.group().myProg, 100, "the conga count survives the leader's reload");
  for (let i = 0; i < 6; i++) a.tick({ moved: 10 });
  r.pass(1);
  assert.deepEqual([a.paid, b.paid, c.paid], [["conga"], ["conga"], ["conga"]]);
}

{
  const { b, pass } = relay();
  b.reload(5);
  assert.ok(b.tab.size > 0, "the group is kept in the tab");
  b.leave();
  pass(1);
  assert.equal(b.tab.size, 0, "and forgotten when they leave");
}

const views = (...ps) => ps.map((p) => [p.group()?.host, p.group()?.holder, [...(p.group()?.members ?? [])].sort((x, y) => x - y)]);
const agree = (msg, ...ps) => {
  const v = views(...ps);
  const { id } = ps[0];
  assert.ok(v[0][2].includes(id), `${msg}: still in the group`);
  for (const q of v) assert.deepEqual(q, v[0], `${msg}: everyone sees the same leader, baton holder and members`);
  assert.deepEqual(
    v[0][2],
    ps.map((p) => p.id).sort((x, y) => x - y),
    `${msg}: nobody is missing or left over`,
  );
};
const three = (qid) => {
  const r = room();
  const ps = [r.player(1), r.player(2), r.player(3)];
  r.pass(1);
  ps[0].start(qid);
  ps[1].join();
  ps[2].join();
  r.pass(1);
  return { ...r, a: ps[0], b: ps[1], c: ps[2] };
};
const ski3 = (r) => {
  const { a, b, c, pass } = r;
  const who = [a, b, c];
  for (let i = 0; i < 6 && !a.paid.length; i++) {
    const h = who.find((p) => p.group()?.holder === p.id);
    assert.ok(h, "somebody holds the baton");
    h.ski(120);
    const next = who.find((p) => p !== h && !(h.group().legs.get(p.id) >= 100));
    if (next) assert.ok(h.pass(next));
    else {
      Object.assign(h, BASE);
      pass(2);
    }
  }
  assert.deepEqual([a.paid, b.paid, c.paid], [["relay"], ["relay"], ["relay"]], "the relay is finished, paid once each");
};

for (const order of ["ab", "ba", "bca", "cba", "cab"]) {
  const r = three("relay");
  r.a.ski(120);
  r.a.pass(r.b);
  r.pass(2);
  const ps = [...order].map((k) => r[k]);
  for (const p of ps) p.close();
  r.pass(3);
  for (const p of ps) {
    p.open();
    p.loading = true;
  }
  r.pass(5);
  for (const p of ps) {
    p.loading = false;
    r.pass(2);
  }
  r.pass(3);
  agree(`${order} connect before their games run`, r.a, r.b, r.c);
  ski3(r);
}

for (const [first, second] of [
  ["a", "b"],
  ["b", "a"],
  ["c", "a"],
  ["b", "c"],
]) {
  const r = three("relay");
  r.a.ski(120);
  r.a.pass(r.b);
  r.pass(1);
  r[first].close();
  r[second].close();
  r.pass(6);
  r[first].open();
  r.pass(12);
  r[second].open();
  r.pass(3);
  agree(`${first} and ${second} reload at once`, r.a, r.b, r.c);
  ski3(r);
}

{
  const r = three("relay");
  r.a.ski(120);
  r.a.pass(r.b);
  r.pass(1);
  for (const p of [r.a, r.b, r.c]) p.close();
  r.pass(5);
  for (const p of [r.c, r.b, r.a]) {
    p.open();
    r.pass(4);
  }
  agree("all three reload and swap numbers", r.a, r.b, r.c);
  ski3(r);
}

{
  const r = three("relay");
  r.a.drop();
  r.pass(2);
  r.a.resume();
  agree("the leader's connection drops", r.a, r.b, r.c);
  r.a.ski(120);
  r.a.pass(r.b);
  r.b.ski(120);
  r.a.drop();
  r.pass(3);
  assert.ok(r.b.pass(r.a), "the baton can go to a player who has just dropped");
  r.pass(5);
  r.a.resume();
  agree("the leader misses a pass", r.a, r.b, r.c);
  ski3(r);
}

for (const back of ["resume", "open"]) {
  const r = three("group_photo");
  for (const p of [r.a, r.b]) Object.assign(p, TOP);
  r.pass(1);
  r.b.drop();
  r.pass(3);
  Object.assign(r.c, TOP);
  r.pass(5);
  assert.deepEqual([r.a.paid, r.b.paid, r.c.paid], [["group_photo"], [], ["group_photo"]], "the photo is taken while b is away");
  if (back === "open") {
    r.b.held = false;
    r.b.close();
    r.pass(2);
  }
  r.b[back]();
  r.pass(20);
  assert.deepEqual([r.a.paid, r.b.paid, r.c.paid], [["group_photo"], ["group_photo"], ["group_photo"]], `b is paid once on return (${back})`);
  assert.equal(r.b.group(), null);
}

for (const back of ["reload", "drop"]) {
  const r = three("conga");
  if (back === "reload") r.b.close();
  else r.b.drop();
  r.pass(3);
  r.a.leave();
  r.pass(3);
  if (back === "reload") r.b.open();
  else r.b.resume();
  r.pass(5);
  agree(`the leader leaves while the next leader is away (${back})`, r.b, r.c);
}

{
  const r = three("conga");
  const d = r.player(4);
  r.pass(1);
  r.a.drop();
  r.pass(3);
  assert.ok(d.join());
  r.pass(3);
  r.a.resume();
  agree("somebody joins while the leader is away", r.a, r.b, r.c, d);
}

{
  const r = three("conga");
  r.a.drop();
  r.pass(2);
  r.a.leave();
  r.pass(2);
  assert.equal(r.a.tab.size, 0, "a quest left while offline does not come back after a reload");
  r.a.resume();
  agree("the leader leaves while offline", r.b, r.c);
}

{
  const r = three("relay");
  r.a.ski(120);
  r.a.pass(r.b);
  r.b.close();
  r.pass(3);
  const d = r.player(2, "Newcomer");
  r.pass(3);
  r.b.open();
  r.pass(3);
  agree("a newcomer gets the baton holder's number", r.a, r.b, r.c);
  assert.equal(d.group(), null, "the newcomer is not in the group");
  ski3(r);
}

{
  const r = three("relay");
  const d = r.player(4);
  r.pass(1);
  d.join();
  r.pass(1);
  r.c.close();
  r.a.close();
  r.pass(4);
  r.c.open();
  r.pass(4);
  r.c.close();
  r.pass(4);
  r.a.open();
  r.pass(4);
  r.c.open();
  r.pass(5);
  agree("one number is freed by two friends in turn", r.a, r.b, r.c, d);
}

{
  const r = three("conga");
  r.a.close();
  r.pass(3);
  r.player(1, "Newcomer");
  r.pass(50);
  agree("a newcomer gets the number of a leader who never returns", r.b, r.c);
}

{
  const r = three("relay");
  r.a.ski(60);
  r.pass(1);
  r.a.reload(10);
  r.a.ski(50);
  assert.ok(r.a.pass(r.b));
  assert.ok(r.b.group().legs.get(1) >= 100, "metres skied before a reload count");
}

{
  const r = room();
  const ps = Array.from({ length: 7 }, (_, i) => r.player(i + 1));
  r.pass(1);
  ps[0].start("relay");
  for (const p of ps.slice(1)) p.join();
  for (let i = 0; i < 6; i++) {
    ps[i].ski(120);
    assert.ok(ps[i].pass(ps[i + 1]));
  }
  r.pass(20);
  assert.deepEqual(r.refused, [], "the state of a full relay fits the messages");
}

{
  const p = { ...room().player(1) };
  p.tab.set("levisim.coop", JSON.stringify({ at: Date.now(), qid: "relay", self: 1, host: 1, members: [1] }));
  p.boot();
  assert.equal(p.tab.size, 0, "a broken save is thrown away");
}
for (const gap of [3, 10, 20]) {
  const r = relay();
  r.a.drop();
  r.b.drop();
  r.pass(4);
  r.b.resume();
  r.pass(gap);
  r.a.resume();
  agree(`both friends drop and return ${gap} s apart`, r.a, r.b);
}

{
  const { a, b, c, d, pass } = relayOfFour();
  a.close();
  pass(3);
  assert.ok(b.pass(c));
  pass(3);
  c.close();
  pass(3);
  c.open();
  pass(3);
  c.drop();
  pass(5);
  a.open();
  pass(3);
  c.resume();
  pass(40);
  agree("the baton holder drops while the leader is away", a, b, c, d);
  assert.equal(a.group().holder, c.id, "the leader learns who holds the baton");
}

{
  const { a, b, c, d, pass } = relayOfFour();
  d.close();
  pass(4);
  a.close();
  pass(3);
  d.open();
  pass(3);
  assert.ok(b.pass(c));
  pass(3);
  d.drop();
  pass(4);
  c.close();
  pass(6);
  a.open();
  pass(2);
  c.open();
  pass(1);
  d.resume();
  pass(40);
  agree("the leader is away for a handover and everyone swaps numbers", a, b, c, d);
  assert.equal(a.group().holder, c.id, "the holder tells a leader who is behind");
}

{
  const r = three("relay");
  const { a, b, c, pass } = r;
  a.ski(120);
  assert.ok(a.pass(b));
  pass(1);
  b.ski(120);
  a.drop();
  pass(2);
  c.drop();
  pass(1);
  assert.ok(b.pass(c));
  pass(2);
  b.drop();
  pass(2);
  a.resume();
  pass(3);
  c.resume();
  pass(3);
  b.resume();
  pass(40);
  agree("the baton went to a friend who had just dropped, then everyone was away", a, b, c);
  assert.equal(a.group().holder, c.id, "a friend who saw the pass tells the leader");
}

{
  const { a, b, c, pass, player } = three("relay");
  pass(10);
  c.close();
  pass(1);
  const d = player(3, "Passer-by");
  pass(3);
  d.close();
  pass(1);
  a.drop();
  pass(1);
  a.resume();
  const e = player(3, "Newcomer");
  pass(1);
  assert.ok(e.join());
  pass(2);
  assert.ok(b.group().members.includes(-3), "a newcomer with a missing friend's number is not taken for them");
}

for (const before of [0, 1, 6]) {
  const when = before ? `${before} s before the leader is back` : "just after the leader is back";
  const r = three("relay");
  r.a.ski(120);
  assert.ok(r.a.pass(r.c));
  r.c.ski(120);
  assert.ok(r.c.pass(r.a));
  r.pass(2);
  r.c.close();
  r.pass(1);
  const d = r.player(3, "Newcomer");
  r.pass(16);
  r.a.drop();
  r.pass(2);
  if (before) {
    assert.ok(d.join());
    r.pass(before);
  }
  r.a.resume();
  if (!before) assert.ok(d.join());
  r.pass(1);
  assert.ok(r.a.group().members.includes(-3), `nor by the leader when they join ${when}`);
  assert.ok(!r.a.group().legs.get(d.id), `they do not get the friend's leg either (${when})`);
  r.c.open();
  r.pass(5);
  agree(`the missing friend and a newcomer both have a place (${when})`, r.a, r.b, r.c, d);
  assert.ok(r.a.group().legs.get(r.c.id) >= 100, `and the friend keeps the leg they skied (${when})`);
  assert.ok(!r.a.group().legs.get(d.id), `which stays theirs alone (${when})`);
}

for (const [who, reload] of [
  ["b", 0],
  ["a", 3],
  ["a", 6],
]) {
  const how = reload ? `the newcomer reloads for ${reload} s before the leader is back` : "a member is back and hears the newcomer before the leader";
  const r = three("relay");
  r.a.ski(120);
  assert.ok(r.a.pass(r.c));
  r.c.ski(120);
  assert.ok(r.c.pass(r.a));
  r.pass(2);
  r.c.close();
  r.pass(1);
  const d = r.player(3, "Newcomer");
  r.all.unshift(r.all.pop());
  r.pass(16);
  r[who].drop();
  r.pass(2);
  assert.ok(d.join());
  r.pass(2);
  if (reload) d.reload(reload);
  r[who].resume();
  r.pass(1);
  assert.ok(r[who].group().members.includes(-3) && !r[who].group().legs.get(3), `a newcomer is not taken for the friend when ${how}`);
  r.c.open();
  r.pass(5);
  agree(`everyone has a place when ${how}`, r.a, r.b, r.c, d);
  assert.ok(r.a.group().legs.get(r.c.id) >= 100 && !r.b.group().legs.get(d.id), `and the leg stays with the friend when ${how}`);
}

for (const [away, back] of [
  ["close", "open"],
  ["drop", "resume"],
]) {
  const { a, b, pass } = relay();
  b.ski(120);
  a.drop();
  pass(2);
  assert.ok(b.pass(a));
  pass(2);
  b[away]();
  pass(3);
  a.resume();
  pass(4);
  b[back]();
  pass(40);
  agree(`the baton went to a leader who was away, then the other left too (${away})`, a, b);
  assert.equal(a.group().holder, a.id, "the leader learns that they hold the baton");
  finishRelay(a);
  pass(3);
  assert.deepEqual([a.paid, b.paid], [["relay"], ["relay"]], `and can finish the relay (${away})`);
}

for (const [away, back, slowLeader] of [
  ["close", "open", false],
  ["drop", "resume", false],
  ["close", "open", true],
]) {
  const r = three("group_photo");
  for (const p of [r.a, r.b, r.c]) Object.assign(p, TOP);
  r.pass(10);
  r.b.start("group_photo");
  for (const p of [r.a, r.b, r.c]) Object.assign(p, BASE);
  r.a.join();
  r.c.join();
  r.pass(2);
  r.c[away]();
  r.pass(4);
  r.b.limited = slowLeader;
  r.c[back]();
  r.pass(3);
  r.b.limited = false;
  r.pass(20);
  agree(`a friend returns to the second of two photos (${away})`, r.a, r.b, r.c);
  assert.deepEqual(r.c.paid, ["group_photo"], "the first photo is not paid again");
}

{
  const r = three("group_photo");
  for (const p of [r.a, r.b]) Object.assign(p, TOP);
  r.pass(1);
  r.c.drop();
  Object.assign(r.c, TOP);
  r.pass(3);
  assert.equal(r.a.paid.length, 1);
  const d = r.player(4);
  const e = r.player(5);
  r.pass(1);
  d.start("group_photo");
  e.join();
  Object.assign(r.a, BASE);
  r.a.join();
  r.pass(2);
  r.c.resume();
  r.pass(5);
  assert.deepEqual(r.c.paid, ["group_photo"], "the friend who missed the photo is paid");
  assert.deepEqual([d.paid, e.paid, r.a.paid.length], [[], [], 1], "a photo of other players goes on");
  agree("their group stays", d, e, r.a);
}

for (const who of ["a", "c"]) {
  const r = three("conga");
  r[who].close();
  r[who].tab.clear();
  r.pass(3);
  r[who].open();
  r.pass(20);
  assert.equal(r[who].group(), null, "a player who comes back without the quest is not put in it");
  agree(`${who} comes back in a new tab`, ...["a", "b", "c"].filter((k) => k !== who).map((k) => r[k]));
}

for (const [away, back] of [
  ["drop", "resume"],
  ["close", "open"],
])
  for (const wait of [0, 3, 30, 60]) {
    const r = three("relay");
    r.a.ski(120);
    r.a.pass(r.b);
    r.pass(wait);
    r.a[away]();
    r.pass(2);
    r.b.nick = "Renamed";
    r.pass(2);
    r.a[back]();
    r.pass(2);
    agree(`a friend changes name while the leader is away, ${wait} s into the relay (${away})`, r.a, r.b, r.c);
    ski3(r);
  }

const tell = (p, id, op, qid, data = [1]) => p.as(() => p.net.hearQuest(id, `P${id}`, op, qid, data));
const says = (r, id, _nick, op, qid, data) => r.all.forEach((p) => p.id !== id && tell(p, id, op, qid, data));

{
  const r = room();
  const a = r.player(1);
  r.player(9);
  r.pass(1);
  a.start("group_photo");
  says(r, 9, "Mallory", "done", "group_photo", [1]);
  assert.deepEqual(a.paid, [], "a stranger cannot finish a group that has not even started");
  assert.ok(a.group(), "and the group goes on");
}

{
  const r = three("group_photo");
  r.player(9);
  r.pass(1);
  for (const p of [r.a, r.b, r.c]) Object.assign(p, BASE);
  says(r, 9, "Mallory", "done", "group_photo", [1]);
  says(r, 1, "P1", "done", "group_photo", [1]);
  assert.deepEqual([r.b.paid, r.c.paid], [[], []], "nor can anyone pay me for a photo when I am nowhere near the summit");
  Object.assign(r.c, TOP);
  r.pass(1);
  r.c.as(() => r.c.net.hearQuest(2, "P2", "done", "group_photo", [1]));
  assert.deepEqual(r.c.paid, [], "a member who does not lead does not decide it");
  r.c.as(() => r.c.net.hearQuest(1, "P1", "done", "group_photo", [1]));
  assert.deepEqual(r.c.paid, ["group_photo"], "the leader does");
}

{
  const r = relay();
  tell(r.b, 1, "done", "relay");
  assert.deepEqual(r.b.paid, [], "nobody ends a relay before I have skied my leg");
  tell(r.b, 9, "pass", "relay", [1, 9, 100]);
  assert.equal(r.b.group()?.holder, 2, "a stranger cannot take the baton");
  r.b.ski(120);
  tell(r.b, 1, "done", "relay");
  tell(r.a, 9, "done", "relay");
  assert.deepEqual([r.a.paid, r.b.paid], [[], []], "nor without the baton");
  tell(r.a, 2, "done", "relay");
  assert.deepEqual(r.a.paid, ["relay"], "who has skied their leg is paid when the holder ends it");
}

{
  const { a, b, pass } = relay();
  b.ski(20);
  tell(a, 2, "done", "relay");
  assert.deepEqual(a.paid, ["relay"], "the holder's word is enough for who has done their part");
  tell(b, 1, "done", "relay");
  pass(1);
  assert.deepEqual(b.paid, [], "and not for who has not");
}

{
  const r = three("carpool");
  tell(r.c, 1, "done", "carpool");
  assert.deepEqual(r.c.paid, [], "no car pool ends far from the hall");
  Object.assign(r.c, HALL);
  r.pass(1);
  tell(r.c, 1, "done", "carpool");
  assert.deepEqual(r.c.paid, ["carpool"], "one at the hall does");
}

{
  const r = three("butt_race");
  tell(r.c, 9, "done", "butt_race", [1, 3]);
  assert.deepEqual(r.c.paid, [], "a stranger does not end a race");
  tell(r.c, 2, "done", "butt_race", [1, 3]);
  assert.deepEqual([r.c.paid, r.c.bonus], [["butt_race"], 0], "nobody else can say that I won");
  r.b.as(() => r.b.coop.done(r.b.coop.mine(), 2));
  r.pass(1);
  assert.equal(r.b.bonus, 20, "who wins gets the prize");
}

for (const lost of [false, true]) {
  const r = three("shared_round");
  tell(r.c, 1, "done", "shared_round");
  assert.deepEqual(r.c.paid, [], "a round I did not drink is not paid");
  const hear = r.c.net.hearQuest;
  if (lost) r.c.net.hearQuest = (id, ...m) => id !== 3 && hear(id, ...m);
  for (const p of [r.c, r.b, r.a]) {
    Object.assign(p, { mode: "inside", venueId: "bar1" });
    p.tick({ drinks: 1 });
  }
  r.pass(2);
  assert.deepEqual(
    [r.a.paid, r.b.paid, r.c.paid],
    [["shared_round"], ["shared_round"], ["shared_round"]],
    `a shared round pays all${lost ? ", also when the room's answer to my drink was lost" : ""}`,
  );
}
console.log("coop-unit: ok");

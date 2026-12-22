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
  const player = (id) => {
    const p = { id, nick: `P${id}`, tab: new Map(), online: true, paid: [], toasts: [], x: 500, z: 500, mode: "walk" };
    p.as = (fn) => {
      tab = p.tab;
      return fn();
    };
    p.boot = () => {
      const { listenQuest, hearQuest } = questNet();
      p.net = {
        listenQuest,
        hearQuest,
        selfId: id,
        client: {
          get isOnline() {
            return p.online;
          },
        },
        chat: { line() {} },
        remotes: { map: new Map() },
        sendQuest(op, qid, data) {
          const m = validQuest(op, qid, data);
          if (m) queue.push([p, m]);
          else refused.push([op, qid, data]);
          return true;
        },
      };
      p.as(() => {
        p.coop = new Coop(p.net, { toast: (t) => p.toasts.push(t), reward: (def) => p.paid.push(def.id) });
      });
    };
    p.tick = (o = {}) =>
      p.as(() => {
        const map = p.net.remotes.map;
        for (const q of all) {
          if (q === p) continue;
          if (q.online && p.online) map.set(q.id, { nick: q.nick, cur: { x: q.x, z: q.z, interior: "", mode: q.mode, flags: 0, veh: 0, vcol: 0 } });
          else map.delete(q.id);
        }
        const s = { player: { x: p.x, z: p.z, mode: p.mode }, interior: null, stats: { hasSkis: true } };
        p.coop.tick(s, { s, dt: 0.5, moved: 0, drinks: 0, places: { frontBase: BASE, summit: TOP }, giver: () => BASE, nearestBar: () => null, ...o });
        p.s = s;
      });
    p.group = () => p.as(() => p.coop.mine());
    p.start = (qid) => (p.as(() => p.coop.start(QUEST_BY_ID.get(qid))), flush());
    p.join = () => {
      const g = p.as(() => p.coop.joinable("instructor").concat(p.coop.joinable("sculptor"), p.coop.joinable("tourist")))[0];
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
    p.reload = (seconds) => {
      p.online = false;
      pass(seconds, [p]);
      p.online = true;
      p.boot();
      pass(3);
    };
    all.push(p);
    p.boot();
    return p;
  };
  const pass = (seconds, except = []) => {
    for (let t = 0; t < seconds; t += 0.5) {
      clock += 500;
      for (const p of all) if (!except.includes(p)) p.tick();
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
const finishRelay = (p) => {
  p.ski(120);
  Object.assign(p, BASE);
};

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
  a.online = false;
  pass(41, [a]);
  a.online = true;
  a.boot();
  pass(3);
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
  c.leave();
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
console.log("coop-unit: ok");

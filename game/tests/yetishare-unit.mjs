import { build } from "./helpers/build.mjs";

const out = await build({ entryPoints: ["src/yeti/share.ts"], bundle: true, write: false, format: "esm", platform: "node" });
const S = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fail = 0;
const ok = (c, m) => {
  if (!c) {
    fail++;
    console.log("FAIL", m);
  }
};
const near = (a, b, e = 0.02) => Math.abs(a - b) <= e;

{
  const l = { x: 1234.567, z: -98.765, off: -1, left: 1199.6, lurking: true };
  const o = S.decodeOpen(S.encodeOpen(42, l));
  ok(o && o.ev === 42 && near(o.lair.x, l.x) && near(o.lair.z, l.z) && o.lair.lurking && o.lair.left === 1200, "open round trip: " + JSON.stringify(o));
  ok(o && near(o.lair.off, Math.PI * 2 - 1, 0.002), "circle offset wraps into 0..2π");
  const p = { x: -5.5, z: 7.25, yaw: 7, state: "bolt", v: 6.5 };
  const q = S.decodePose(S.encodePose(9, p));
  ok(q && q.ev === 9 && q.pose.state === "bolt" && near(q.pose.v, 6.5) && near(q.pose.yaw, 7 - Math.PI * 2, 0.002), "pose round trip: " + JSON.stringify(q));
  ok(S.encodeOpen(1, l).every((v) => Number.isInteger(v) && Math.abs(v) <= 1e7) && S.encodeOpen(1, l).length <= 8, "open fits the quest relay");
  ok(S.decodePose([9, 0, 0, 0, 99, 0]) === null, "an unknown state is refused");
  ok(
    S.decodeOpen([0, 0, 0, 0, 0, 0]) === null && S.decodeOpen([1, 0, 0]) === null && S.decodeOpen([1, "x", 0, 0, 0, 0]) === null,
    "malformed opens are refused",
  );
}

const room = new Map();
let busy = false;
const host = () => ({
  ev: null, // { lair, pose } while an event runs here
  mirror: false,
  adopted: 0,
  fresh: 0,
  shown: [],
  dropped: 0,
  lair() {
    return this.ev ? this.ev.lair : null;
  },
  pose() {
    return this.ev && !this.ev.lair.lurking ? this.ev.pose : null;
  },
  adopt(l, fresh) {
    this.adopted++;
    if (fresh) this.fresh++;
    this.ev = { lair: { ...l }, pose: this.ev?.pose ?? null };
  },
  show(p) {
    this.shown.push(p.state);
    this.ev.lair.lurking = false;
    this.ev.pose = { ...p };
  },
  drop(over) {
    this.dropped++;
    this.lastOver = over;
    this.ev = null;
    this.mirror = false;
  },
  setMirror(on) {
    this.mirror = on;
  },
  mirroring() {
    return this.mirror;
  },
  ep: 0,
  epoch() {
    return this.ep;
  },
});
const player = (id) => {
  const p = { id, online: true, host: host(), log: [] };
  p.share = new S.YetiShare(
    {
      self: () => (p.online ? p.id : 0),
      send: (op, data) => {
        if (!p.online || busy) return false;
        if (p.tokens !== undefined) {
          if (p.tokens < 1) return false;
          p.tokens -= 1;
        }
        p.log.push(op);
        for (const o of room.values()) if (o !== p && o.online) o.share.onMsg(p.id, op, structuredClone(data), T);
        return true;
      },
      present: (o) => room.has(o) && room.get(o).online,
      alone: () => [...room.values()].filter((o) => o.online).length < 2,
    },
    p.host,
    () => (seed = (seed * 7 + 3) % 101) / 101,
  );
  room.set(id, p);
  return p;
};
let T = 0;
let seed = 1;
const tickAll = (secs, mine = {}) => {
  for (let t = 0; t < secs; t += 0.1) {
    T += 0.1;
    for (const p of room.values()) p.share.tick(T, mine[p.id] ?? 50, null);
  }
};
const lair = () => ({ x: 100, z: 200, off: 1, left: 1200, lurking: true });

const a = player(3);
a.host.ev = { lair: lair(), pose: null };
tickAll(1);
ok(a.share.role === "owner" && a.share.ev > 0, "the player who hears the rumour owns it");
ok(a.log.length === 0, "nothing is sent while alone: " + a.log);

const b = player(7);
tickAll(5);
ok(b.share.role === "mirror" && b.share.ev === a.share.ev && b.share.owner === 3, "a joiner copies the owner's event: " + b.share.role);
ok(b.host.fresh === 1 && b.host.mirror, "the joiner hears of it once, as a fresh rumour");
ok(b.host.ev && near(b.host.ev.lair.x, 100) && b.host.ev.lair.lurking, "it waits at the same lair for everyone");
tickAll(10);
ok(b.host.fresh === 1 && b.host.adopted > 1, "heartbeats keep the copy in step without a second notice");

a.host.ev.lair.lurking = false;
a.host.ev.pose = { x: 110, z: 190, yaw: 0, state: "wander", v: 1.3 };
tickAll(0.2);
ok(b.host.shown.at(-1) === "wander", "the copy shows it the moment it wakes: " + b.host.shown);
a.host.ev.pose.state = "curious";
tickAll(0.1);
ok(b.host.shown.at(-1) === "curious", "a state change is sent at once");
const n = b.host.shown.length;
tickAll(11);
ok(b.host.shown.length >= n + 2, "with nobody near it the pose is resent every few seconds: " + (b.host.shown.length - n));
const n2 = b.host.shown.length;
for (let t = 0; t < 3; t += 0.1) {
  T += 0.1;
  a.share.tick(T, 50, { id: 7, d: 100 });
}
ok(b.host.shown.length >= n2 + 2, "with a player near it about once a second: " + (b.host.shown.length - n2));

a.share.tick(T, 60, { id: 7, d: 50 });
ok(a.share.role === "owner", "no handover for a player only a little nearer");
a.share.tick(T, 80, { id: 7, d: 50 });
ok(a.share.role === "owner" && !a.host.mirror, "the owner keeps running it until the heir answers");
ok(b.share.role === "owner" && !b.host.mirror && b.share.ev === a.share.ev, "the nearer player runs it now");
b.share.tick(T, 50, null);
ok(a.share.role === "mirror" && a.host.mirror && a.share.owner === 7, "the heir's first word makes the old owner a copy");
b.share.tick(T, 50, { id: 3, d: 80 });
ok(b.share.role === "owner", "and keeps it");
tickAll(2);
ok(a.share.role === "mirror" && a.share.owner === 7, "the old owner draws the new owner's copy");

room.delete(7);
tickAll(0.2);
ok(a.share.role === "owner" && !a.host.mirror && a.share.stats.claims === 1, "a departed owner's event is taken over");
room.set(7, b);

b.share.role = "owner";
b.host.mirror = false;
tickAll(2);
ok(a.share.role === "owner" && b.share.role === "mirror" && b.host.mirror, "the lower id keeps a doubly claimed event");

// two claimants of the same event whose words cross: one ends it, and the other ends it too instead of running it unseen
{
  const lone = (id) => {
    const h = host();
    const sh = new S.YetiShare({ self: () => id, send: () => true, present: () => false, alone: () => false }, h, () => 0.5);
    sh.onMsg(30, "open", S.encodeOpen(777, lair()), T);
    return { h, sh };
  };
  const x = lone(21);
  const y = lone(22);
  x.sh.tick(T + 1, 50, null);
  y.sh.tick(T + 1, 50, null);
  ok(x.sh.role === "owner" && y.sh.role === "owner" && x.sh.ev === y.sh.ev, "both copies claimed the event");
  y.sh.onMsg(21, "done", [777], T + 1);
  ok(y.sh.role === "idle" && !y.h.ev, "a claimant obeys a rival claimant's done");
  const z = lone(23);
  z.sh.onMsg(30, "pass", [777, 23], T);
  z.sh.onMsg(40, "done", [777], T);
  ok(z.sh.role === "idle" && !z.h.ev, "an heir obeys any done for its event");
}

{
  const ev = a.share.ev;
  a.share.tick(T, 80, { id: 7, d: 50 });
  ok(b.share.role === "owner" && a.share.role === "owner", "a handover is under way");
  b.share.onMsg(3, "done", [ev], T);
  ok(b.share.role === "idle" && !b.host.ev, "the heir obeys the done of the player who passed it");
  b.log.length = 0;
  b.share.tick(T, 50, null);
  ok(b.log.includes("done"), "and tells the room itself: " + b.log);
  b.host.ev = null;
  a.host.ev = { lair: lair(), pose: null };
  a.share.role = "idle";
  a.share.ev = 0;
  tickAll(2);
  ok(a.share.role === "owner" && b.share.role === "mirror", "a fresh event settles again: " + a.share.role + " " + b.share.role);
}

{
  const ev = a.share.ev;
  const c = { id: 9, online: true, share: null, host: host(), log: [] };
  c.share = new S.YetiShare({ self: () => 9, send: () => false, present: (o) => room.has(o), alone: () => false }, c.host, () => 0.5);
  c.share.onMsg(3, "open", S.encodeOpen(ev, lair()), T);
  ok(c.share.role === "mirror", "the third player copies the event");
  c.share.onMsg(3, "done", [ev], T);
  c.share.onMsg(7, "open", S.encodeOpen(ev, lair()), T);
  c.share.onMsg(7, "prog", S.encodePose(ev, { x: 0, z: 0, yaw: 0, state: "wave", v: 0 }), T);
  ok(c.share.role === "idle" && !c.host.ev, "a word that crossed the done does not start it again: " + c.share.role);
  const d = { id: 11, host: host() };
  d.share = new S.YetiShare({ self: () => 11, send: () => false, present: () => true, alone: () => false }, d.host, () => 0.5);
  d.share.onMsg(3, "done", [ev], T);
  d.share.onMsg(7, "open", S.encodeOpen(ev, lair()), T);
  ok(d.share.role === "idle", "nor for a player who heard only the done first");
}

a.online = false;
T += S.SILENT_S + 1;
b.share.tick(T, 50, null);
ok(b.share.role === "owner", "an owner silent for long is replaced");
a.online = true;

const dropped0 = b.host.dropped;
a.host.ev = { lair: { ...lair(), x: -500 }, pose: null };
a.share.role = "idle";
a.share.ev = 0;
a.host.mirror = false;
tickAll(1);
ok(b.share.role === "mirror" && b.host.dropped === dropped0 + 1 && near(b.host.ev.lair.x, -500), "a lower id's event replaces a higher id's: " + b.share.role);
ok(b.host.lastOver === false, "losing to another event is not the event ending");
ok(b.host.fresh >= 2, "and is heard of as a new rumour");

a.online = false;
tickAll(0.2);
ok(a.share.role === "owner" && a.host.ev, "offline the owner keeps it");
T += S.SILENT_S + 1;
tickAll(0.1);
ok(b.share.role === "owner" && b.host.ev, "and the copy keeps it once the owner is silent");
a.online = true;
tickAll(2);
ok(a.share.role === "owner" && b.share.role === "mirror" && a.share.ev === b.share.ev, "back online the room settles on one owner again");

// the end reaches everyone, even when the relay is busy for a moment
busy = true;
a.host.ev = null;
tickAll(0.5);
ok(a.share.role === "idle" && b.share.role === "mirror", "a busy relay delays the end");
busy = false;
tickAll(0.2);
ok(b.share.role === "idle" && !b.host.ev, "the end reaches the copy: " + b.share.role);

const before = b.share.stats.recv;
b.share.onMsg(7, "open", S.encodeOpen(5, lair()), T);
b.share.onMsg(0, "open", S.encodeOpen(5, lair()), T);
b.share.onMsg(3, "open", ["x"], T);
b.share.onMsg(3, "prog", S.encodePose(77, { x: 0, z: 0, yaw: 0, state: "wave", v: 0 }), T);
ok(b.share.role === "idle" && !b.host.ev && b.share.stats.recv === before + 2, "echo, nobody, junk and an unknown event's pose change nothing");

// a handover the heir never answers (an older client) is called off, and that player is not offered it again soon
{
  room.clear();
  const c = player(1);
  c.host.ev = { lair: lair(), pose: { x: 100, z: 200, yaw: 0, state: "curious", v: 0 } };
  c.host.ev.lair.lurking = false;
  room.set(50, { id: 50, online: true, share: { onMsg() {} } });
  const n0 = c.share.stats.passes;
  for (let t = 0; t < 30; t += 0.1) {
    T += 0.1;
    c.share.tick(T, 100, { id: 50, d: 20 });
  }
  ok(c.share.stats.passes - n0 === 1, "an unanswered handover is offered once: " + (c.share.stats.passes - n0));
  ok(c.share.role === "owner" && !c.host.mirror, "and the owner runs it all along");
  c.log.length = 0;
  c.tokens = 0;
  c.host.ev.pose.state = "wave";
  for (let t = 0; t < 3; t += 0.1) {
    T += 0.1;
    c.tokens = Math.min(1, c.tokens + 0.1 * 0.4);
    c.share.tick(T, 100, { id: 50, d: 20 });
  }
  ok(c.log.includes("prog"), "a state change gets out a token at a time: " + c.log);
  room.set(51, { id: 51, online: true, share: { onMsg() {} } });
  c.log.length = 0;
  c.tokens = 0;
  for (let t = 0; t < 3; t += 0.1) {
    T += 0.1;
    c.tokens = Math.min(1, c.tokens + 0.1 * 0.4);
    c.share.tick(T, 100, { id: 51, d: 20 });
  }
  ok(c.log.includes("pass"), "and a handover too: " + c.log);
  room.delete(51);
  const ev0 = c.share.ev;
  c.host.ep++;
  c.share.tick(T, 100, null);
  ok(c.share.ev !== ev0 && c.share.ev > 0, "a replaced creature is a new event");
  room.delete(50);
  room.delete(1);
}

{
  const h = host();
  let here = true;
  const sh = new S.YetiShare({ self: () => 20, send: () => true, present: () => here, alone: () => false }, h, () => 0.5);
  const says = (from, op, data, at) => sh.onMsg(from, op, data, at);
  const open = S.encodeOpen(555, lair());
  says(10, "open", open, 0);
  says(40, "done", [555], 1);
  says(40, "pass", [555, 40], 1);
  says(40, "open", open, 1);
  says(40, "done", [555], 1);
  ok(sh.role === "mirror" && sh.owner === 10 && h.ev, "a stranger can neither end nor take over the yeti of a player who is there");
  says(5, "open", open, 2);
  ok(sh.owner === 5, "a lower id that took it over is followed, as its owner does");
  says(5, "pass", [555, 40], 3);
  says(40, "done", [555], 4);
  ok(sh.role === "idle" && !h.ev, "whoever was handed it may end it");
  says(10, "open", S.encodeOpen(556, lair()), 5);
  here = false;
  says(40, "done", [556], 6);
  ok(sh.role === "idle", "anybody may once its owner has left");
  here = true;
  says(10, "open", S.encodeOpen(557, lair()), 7);
  says(40, "done", [557], 7 + S.SILENT_S + 1);
  ok(sh.role === "idle", "or has gone silent");

  here = true;
  says(10, "open", S.encodeOpen(558, lair()), 100);
  says(10, "pass", [558, 5], 101);
  says(10, "prog", S.encodePose(558, { x: 1, z: 1, yaw: 0, state: "bolt", v: 1 }), 104);
  ok(sh.owner === 10, "who handed it to somebody that never answers is followed again at once");
  says(10, "pass", [558, 5], 105);
  says(5, "open", S.encodeOpen(558, lair()), 106);
  says(10, "done", [558], 107);
  ok(sh.role === "mirror" && sh.owner === 5, "but no longer once the heir has spoken");
  says(5, "done", [558], 108);

  const mine = host();
  mine.ev = { lair: lair(), pose: null };
  const own = new S.YetiShare({ self: () => 20, send: () => true, present: () => true, alone: () => false }, mine, () => 0.5);
  own.tick(0, 50, null);
  own.onMsg(40, "done", [own.ev], 1);
  own.onMsg(5, "done", [own.ev], 1);
  ok(own.role === "owner" && mine.ev, "nor can anybody end the one I run myself");
  own.onMsg(40, "done", [own.ev], S.SILENT_S + 1);
  ok(own.role === "idle" && !mine.ev, "but while my tab sleeps the others took it over, and their done counts");
  const slept = host();
  slept.ev = { lair: lair(), pose: null };
  const woke = new S.YetiShare({ self: () => 10, send: () => true, present: () => true, alone: () => false }, slept, () => 0.5);
  woke.tick(0, 50, null);
  woke.tick(35, 50, null);
  woke.onMsg(20, "done", [woke.ev], 35.1);
  ok(woke.role === "idle" && !slept.ev, "also when it is heard just after the tab woke");
  const heir = host();
  const took = new S.YetiShare({ self: () => 20, send: () => true, present: () => true, alone: () => false }, heir, () => 0.5);
  took.onMsg(10, "open", S.encodeOpen(559, lair()), 0);
  took.onMsg(10, "pass", [559, 20], 1);
  for (let t = 1; t < 40; t++) took.tick(t, 50, null);
  took.onMsg(40, "done", [559], 40);
  ok(took.role === "owner", "nor an event handed to me a while ago");
  ok(S.decodeOpen([1, 0, 0, 0, 1e7, 0]).lair.left <= 3600, "no yeti lurks for a whole evening on somebody's word");
}

if (fail) {
  console.log(`yetishare-unit: ${fail} failed`);
  process.exit(1);
}
console.log("yetishare-unit: ok");

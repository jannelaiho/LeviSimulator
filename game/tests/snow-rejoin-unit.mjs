import { build } from "./helpers/build.mjs";
import { installStorageStub } from "./helpers/browser.mjs";
import { questNet } from "./helpers/questNet.mjs";

const out = await build({
  stdin: {
    contents: `
      export * as THREE from "three";
      export { BuiltForts } from "./src/snowfort/builtForts.ts";
      export { Snowmen } from "./src/snowman/snowmen.ts";
      export { collideDyn, setThinSolids } from "./src/world/thinSolids.ts";
      export { KnockNet } from "./src/props/knockNet.ts";
      export { SnowKeep, SNOW_ROOM_ID } from "./src/snowman/keep.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
installStorageStub();
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let fails = 0;
const ok = (c, m) => {
  if (!c) {
    fails++;
    console.error("FAIL:", m);
  } else console.log("ok:", m);
};

let now = 1000;
performance.now = () => now;

const room = { keep: new M.SnowKeep(() => -12), players: [] };
const post = (id, d) => {
  for (const p of room.players) if (p.net.client.isOnline) p.net.hearQuest(id, "", "mark", "knock", d);
};

let doorAt = NaN;

function player(tok) {
  const net = {
    selfId: 0,
    client: { isOnline: false, watch: false },
    budget: Infinity,
    ...questNet(),
    onWelcome: null,
    sendQuest(_op, _qid, data) {
      if (net.budget < 1) return false;
      net.budget--;
      const r = room.keep.message(net.selfId, tok, data, 0, 0, now);
      if (r.relay) post(net.selfId, data);
      for (const [id, d] of r.out) post(id, d);
      return true;
    },
  };
  const relay = new M.KnockNet(net);
  const world = { heightAt: () => 0, keepClear: { hit: (x) => Math.abs(x - doorAt) < 4 } };
  const o = { scene: new M.THREE.Scene(), world, getState: () => ({ player: { x: 0, z: 0 } }), commands: [], net: relay, busy: () => false };
  const forts = new M.BuiltForts(o);
  const men = new M.Snowmen(o);
  relay.onMsg = (id, d) => forts.receive(id, d) || men.receive(id, d);
  const p = { net, relay, forts, men };
  room.players.push(p);
  return p;
}
const join = (p, id, { resumed = false, roomName = "levi" } = {}) => {
  p.net.selfId = id;
  p.net.client.isOnline = true;
  p.net.onWelcome(roomName, resumed);
  for (const [by, d] of room.keep.joinMessages()) p.net.hearQuest(by, "", "mark", "knock", d);
};
const drop = (p) => {
  p.net.client.isOnline = false;
  p.net.selfId = 0;
};
const expire = (id) => {
  for (const [by, d] of room.keep.leave(id, now)) post(by, d);
};
const run = (s) => {
  for (let t = 0; t < s; t += 0.25) {
    now += 250;
    for (const p of room.players) p.relay.flush();
  }
};
const fort = (p, fid, x, n = 15) => {
  const f = p.forts.add(0, fid, x, 0, 0, n, 0);
  p.forts.announce(f);
  return f;
};
const man = (p, sid, x, stage = 3) => {
  const c = {
    key: `me:${sid}`,
    owner: 0,
    sid,
    x,
    z: 0,
    y: 0,
    stage,
    prog: 0,
    size: 1,
    lean: 0,
    decor: 0,
    down: 0,
    born: 0,
    melt: false,
    told: "no",
    listed: false,
    mySid: 0,
    turn: sid,
  };
  p.men.list.push(c);
  p.men.announce(c);
  return c;
};
const flatten = (p, x) => {
  const f = p.forts.list.find((e) => e.x === x);
  for (let i = 0; i < 5; i++) p.forts.breakSlot(f, i, 0, 1, true);
};
const keys = (p) =>
  [...p.forts.debug().map((f) => `${f.key}=${f.standing}`), ...p.men.debug().map((c) => `${c.key}=${c.stage}${c.down ? "h" : ""}`)].sort().join(" ");

const a = player("toka1234"),
  b = player("tokb1234");
join(a, 1);
join(b, 2);
run(3);

fort(a, 10, 0);
fort(a, 11, 10);
man(a, 20, 20);
run(5);
ok(keys(b) === "1:10=15 1:11=15 1:20=3", `B sees what A built (${keys(b)})`);
drop(b);
flatten(a, 0);
a.forts.breakSlot(a.forts.list[0], 0, 0, 1, true);
a.men.knock(a.men.list[0], 0, 1, 5, 0, true);
run(10);
join(b, 2);
const chunksOnJoin = b.forts.chunks.length;
ok(keys(b) === "1:11=12", `back in the room, B has no ghosts and sees the damage (${keys(b)})`);
ok(chunksOnJoin === 0, "blocks that fell long ago do not tumble again");
run(3);

fort(b, 30, -10);
fort(b, 31, -20);
man(b, 40, -30);
man(b, 41, -40);
run(8);
drop(b);
expire(2);
ok(keys(a) === "-1:1=15 -1:1=3 -1:2=15 -1:2=3 me:11=12", `the room takes over what B built (${keys(a)})`);
flatten(a, -10);
a.men.knock(
  a.men.list.find((c) => c.x === -30),
  0,
  1,
  5,
  0,
  true,
);
a.forts.breakSlot(
  a.forts.list.find((f) => f.x === -20),
  0,
  0,
  1,
  true,
);
run(5);
join(b, 3);
const spots = [...b.forts.debug(), ...b.men.debug()].map((e) => e.x);
ok(new Set(spots).size === spots.length, `B's own things are not doubled by the room's copies (${keys(b)})`);
run(8);
ok(keys(b) === "1:11=12 me:31=12 me:41=3", `what others flattened while B was away stays gone for B (${keys(b)})`);
ok(keys(a) === "3:31=12 3:41=3 me:11=12", `and B does not bring it back for A (${keys(a)})`);

drop(b);
flatten(a, -20);
a.men.knock(
  a.men.list.find((c) => c.x === -40),
  0,
  1,
  5,
  2,
  true,
);
run(3);
join(b, 3);
run(5);
ok(keys(b) === "1:11=12 me:41=3h", `after a short drop with the same id B catches up on its own things (${keys(b)})`);

drop(b);
fort(b, 32, -35);
man(b, 42, -38, 2);
run(2);
join(b, 3);
run(5);
ok(keys(a).includes("3:32=15") && keys(a).includes("3:42=2"), `things built offline reach the others (${keys(a)})`);

const c = player("tokb1234");
drop(b);
room.players.splice(room.players.indexOf(b), 1);
join(c, 3);
ok(keys(c) === "1:11=12 me:32=15 me:41=3h me:42=2", `a reloaded page that gets its id back owns its things again (${keys(c)})`);
run(5);

a.net.budget = 0;
a.forts.breakSlot(
  a.forts.list.find((f) => f.x === -35),
  0,
  0,
  1,
  true,
);
run(1);
a.net.budget = Infinity;
run(3);
ok(keys(c).includes("me:32=12"), `a knock waits when the shared message budget is spent (${keys(c)})`);

const wall = c.forts.list.find((f) => f.x === -35);
const standing = () => c.forts.debug().find((f) => f.key === "me:32").standing;
const front = 1;
const at = (slot) => [wall.pose[slot * 4] + Math.sin(wall.pose[slot * 4 + 3]) * front, 0, wall.pose[slot * 4 + 2] + Math.cos(wall.pose[slot * 4 + 3]) * front];
const toward = (slot) => [-Math.sin(wall.pose[slot * 4 + 3]), -Math.cos(wall.pose[slot * 4 + 3])];
ok(c.forts.strike(...at(1), ...toward(1), 1.3, 1.4, false) && standing() === 12, "one light punch only shakes the wall");
ok(c.forts.strike(...at(1), ...toward(1), 1.3, 1.4, false) && standing() === 11, "the second takes the top block off");
ok(c.forts.strike(...at(1), ...toward(1), 1.3, 2.2, true) && standing() === 9, "a kick takes the bottom block and what stood on it");
ok(!c.forts.strike(...at(1), -toward(1)[0], -toward(1)[1], 1.3, 2.2, true), "a kick the other way hits nothing");
ok(!c.forts.strike(...at(1), ...toward(1), 1.3, 2.2, true), "a kick through the gap hits nothing");
const [hx, , hz] = at(2);
ok(!c.forts.strike(hx, 5, hz, ...toward(2), 1.3, 2.2, true), "nor does one from far above");
run(4);
ok(keys(a).includes("3:32=9"), `the others see the kicked blocks fall (${keys(a)})`);

const fresh = (n) => {
  room.keep = new M.SnowKeep(() => -12);
  room.players = [];
  const ps = [];
  for (let i = 0; i < n; i++) {
    const p = player(`tok${i}abcdef`);
    join(p, i + 1);
    ps.push(p);
  }
  run(3);
  return ps;
};
const runWithout = (p, s) => {
  for (let t = 0; t < s; t += 0.25) {
    now += 250;
    for (const q of room.players) if (q !== p) q.relay.flush();
  }
};

{
  const [d, e] = fresh(2);
  fort(e, 30, -10);
  man(e, 40, -30);
  man(e, 41, -35);
  run(6);
  drop(e);
  expire(2);
  join(e, 3);
  flatten(d, -10);
  d.men.knock(
    d.men.list.find((c) => c.x === -30),
    0,
    1,
    5,
    0,
    true,
  );
  d.men.knock(
    d.men.list.find((c) => c.x === -35),
    0,
    1,
    5,
    2,
    true,
  );
  runWithout(e, 10);
  ok(keys(e) === "-1:2=3h", `a hidden tab hears what is flattened before it settles (${keys(e)})`);
  run(8);
  ok(keys(e) === "me:41=3h" && keys(d) === "3:41=3h", `and brings none of it back (${keys(e)} | ${keys(d)})`);
}

{
  const [d, e] = fresh(2);
  fort(e, 30, -10);
  man(e, 40, -30);
  run(6);
  drop(e);
  expire(2);
  join(e, 3);
  flatten(e, -10);
  e.men.knock(e.men.list[0], 0, 1, 5, 0, true);
  run(8);
  ok(
    keys(e) === "" && keys(d) === "" && !room.keep.forts.list.length && !room.keep.list.length,
    `what you flatten right after coming back is gone for all (${keys(d)})`,
  );
}

{
  const [d, e] = fresh(2);
  fort(e, 30, -10);
  man(e, 40, -30);
  run(6);
  drop(e);
  flatten(e, -10);
  e.men.knock(e.men.list[0], 0, 1, 5, 0, true);
  join(e, 2, { resumed: true });
  run(8);
  ok(keys(e) === "" && keys(d) === "", `what you flatten of your own while offline is gone for all (${keys(e)} | ${keys(d)})`);
}

{
  const [d, e] = fresh(2);
  fort(e, 30, -10, 2);
  man(e, 40, -30, 2);
  run(6);
  drop(e);
  expire(2);
  join(e, 3);
  run(6);
  ok(keys(e) === "me:30=2 me:40=2" && keys(d) === "3:30=2 3:40=2", `unfinished things, which the room does not keep, are announced again (${keys(d)})`);
  drop(e);
  flatten(d, -10);
  run(3);
  join(e, 3, { resumed: true });
  run(6);
  ok(keys(e) === "me:40=2" && keys(d) === "3:40=2", `but one flattened during a short drop stays gone (${keys(e)})`);
}

{
  const [d, e] = fresh(2);
  const f = fort(e, 30, -10, 2);
  const c = man(e, 40, -30, 2);
  run(6);
  drop(e);
  expire(2);
  f.n = 15;
  c.stage = 3;
  join(e, 3);
  run(6);
  ok(keys(d) === "3:30=15 3:40=3", `begun online and finished offline, they reach the others (${keys(d)})`);
}

{
  const [d, e] = fresh(2);
  fort(e, 30, -10, 2);
  man(e, 40, -30, 2);
  run(6);
  drop(e);
  expire(2);
  join(e, 3);
  run(1);
  drop(e);
  join(e, 3, { resumed: true });
  run(8);
  ok(keys(d) === "3:30=2 3:40=2", `a second drop before they are announced again does not lose them (${keys(d)})`);
}

const downToTwo = (p, x) => {
  const f = p.forts.list.find((e) => e.x === x);
  for (let i = 0; i < 4; i++) p.forts.breakSlot(f, i, 0, 1, true);
  p.forts.breakSlot(f, 14, 0, 1, true);
};

{
  const [d, e] = fresh(2);
  fort(e, 30, -10);
  run(6);
  downToTwo(d, -10);
  run(3);
  ok(keys(e) === "me:30=2", `the builder sees a fort knocked down to two blocks (${keys(e)})`);
  drop(e);
  d.forts.breakSlot(d.forts.list[0], 4, 0, 1, true);
  run(3);
  join(e, 2, { resumed: true });
  run(8);
  ok(keys(e) === "" && keys(d) === "", `flattened during the builder's short drop, it does not come back (${keys(e)} | ${keys(d)})`);
}

{
  const [d, e] = fresh(2);
  man(e, 40, -30, 2);
  run(6);
  drop(e);
  d.men.knock(d.men.list[0], 0, 1, 5, 0, true);
  run(3);
  join(e, 2, { resumed: true });
  run(8);
  ok(keys(e) === "" && keys(d) === "", `an unfinished snowman flattened during the builder's short drop stays gone (${keys(e)} | ${keys(d)})`);
}

{
  const [d, e] = fresh(2);
  fort(e, 30, -10);
  run(6);
  downToTwo(d, -10);
  run(3);
  drop(e);
  expire(2);
  join(e, 3);
  run(1);
  drop(e);
  join(e, 3, { resumed: true });
  run(8);
  ok(keys(e) === "me:30=2" && keys(d) === "3:30=2", `what is left of a fort survives a long drop and a second short one (${keys(e)} | ${keys(d)})`);
}

{
  const [d, e] = fresh(2);
  fort(e, 30, -10);
  man(e, 40, -30);
  run(6);
  drop(e);
  expire(2);
  join(e, 3);
  const prev = e.net.hearQuest;
  const late = [];
  e.net.hearQuest = (id, ...rest) => late.push([id, ...rest]);
  run(6);
  flatten(e, -10);
  e.men.knock(e.men.list[0], 0, 1, 5, 0, true);
  e.net.hearQuest = prev;
  for (const m of late) prev(...m);
  run(8);
  ok(keys(d) === "" && keys(e) === "", `flattened while the room was handing them back, they are gone for all (${keys(d)})`);
}

{
  const [, e] = fresh(2);
  for (let i = 0; i < 30; i++) room.keep.list.push({ owner: 1, sid: 500 + i, x: 9000 + i * 100, z: 0, p: 3 + 50 * 64, size: 100, born: now, wear: 0, at: now });
  man(e, 40, -30);
  run(3);
  drop(e);
  join(e, 2, { resumed: true });
  run(6);
  ok(keys(e).includes("me:40=3"), "in a room full of snowmen the builder of one more keeps it on a short drop");
}

{
  const [, e] = fresh(2);
  fort(e, 30, -10);
  man(e, 40, -30);
  run(6);
  drop(e);
  room.keep = new M.SnowKeep(() => -12);
  join(e, 1, { roomName: "other" });
  run(6);
  ok(keys(e) === "me:30=15 me:40=3" && room.keep.forts.list.length === 1 && room.keep.list.length === 1, `your things come along to another room (${keys(e)})`);
}

{
  const all = fresh(7);
  for (let i = 0; i < 7; i++) {
    fort(all[i], 100 + i, i * 5);
    fort(all[i], 200 + i, i * 5 + 0.5);
    run(4);
  }
  const last = all[6];
  ok(room.keep.forts.list.length === 12 && !room.keep.forts.list.some((f) => f.owner === 7), "a room full of builders does not keep the last one's forts");
  drop(last);
  join(last, 7, { resumed: true });
  run(6);
  ok(last.forts.debug().filter((f) => f.key.startsWith("me:")).length === 2, "and its builder does not lose them on a short drop");
}

{
  const [d, e] = fresh(2);
  fort(e, 30, -10);
  run(6);
  d.net.budget = 0;
  d.forts.breakSlot(d.forts.list[0], 0, 0, 1, true);
  d.relay.knock(5, 0, 1, 3, "full");
  run(10);
  drop(e);
  expire(2);
  const got = [];
  const prev = d.net.sendQuest;
  d.net.sendQuest = (op, qid, data) => {
    const sent = prev(op, qid, data);
    if (sent) got.push(data[0]);
    return sent;
  };
  d.net.budget = Infinity;
  run(5);
  ok(got.includes(1) && got.includes(8), `knocks outlive a long spell without budget (${got})`);
  ok(room.keep.forts.list[0].mask === 1057, "and find the fort although it changed hands meanwhile");
}

{
  const [d, e] = fresh(2);
  doorAt = 20;
  fort(d, 50, doorAt);
  man(d, 51, doorAt);
  fort(d, 52, 0);
  man(d, 53, -20);
  run(6);
  ok(keys(e) === "1:52=15 1:53=3", `what an older game built in front of a door is not there for the others (${keys(e)})`);
  drop(e);
  join(e, 2);
  run(3);
  ok(keys(e) === "1:52=15 1:53=3", `nor after a rejoin, when the room sends its list (${keys(e)})`);
  const c = man(d, 54, doorAt + 5, 1);
  run(3);
  const before = keys(e);
  c.x = doorAt + 3;
  d.men.announce(c);
  run(3);
  ok(before.includes("1:54=1") && !keys(e).includes("1:54"), `a snowball rolled into a doorway goes away for the others (${before} | ${keys(e)})`);
}

{
  const [d, e] = fresh(2);
  doorAt = 20;
  fort(d, 60, doorAt + 4.5);
  fort(d, 61, doorAt + 9);
  run(6);
  ok(keys(e) === "1:61=15", `one end of a wall in front of a door is enough (${keys(e)})`);
}

{
  doorAt = NaN;
  const all = fresh(7);
  for (let i = 0; i < 7; i++) {
    fort(all[i], 100 + i, i * 10);
    fort(all[i], 200 + i, i * 10 + 5);
    run(4);
  }
  const last = all[6];
  doorAt = 0;
  drop(last);
  join(last, 7, { resumed: true });
  run(6);
  ok(!last.forts.debug().some((f) => f.key === "1:100"), "a full room's list has a fort that is not shown");
  ok(last.forts.debug().filter((f) => f.key.startsWith("me:")).length === 2, "it takes up its place, so your own forts outlive a short drop");
}

{
  doorAt = NaN;
  const all = fresh(6);
  for (let i = 0; i < 6; i++) {
    fort(all[i], 100 + i, -55 + i * 10);
    fort(all[i], 200 + i, 5 + i * 10);
    run(6);
  }
  const [first, , , , d, e] = all;
  doorAt = -55;
  drop(first);
  expire(1);
  drop(e);
  flatten(d, -5);
  run(8);
  join(first, 1);
  run(1);
  join(e, 6, { resumed: true });
  run(8);
  const own = () =>
    e.forts
      .debug()
      .map((f) => f.key)
      .filter((k) => k.startsWith("me:"))
      .join();
  ok(own() === "me:205", `a hidden fort that changes hands counts once, so what was flattened stays gone (${own()})`);
}

{
  doorAt = NaN;
  const [, e] = fresh(2);
  for (let i = 0; i < 30; i++) room.keep.list.push({ owner: 1, sid: 500 + i, x: 9000 + i * 100, z: 0, p: 3 + 50 * 64, size: 100, born: now, wear: 0, at: now });
  man(e, 40, -30);
  run(3);
  doorAt = 88;
  for (let again = 0; again < 2; again++) {
    drop(e);
    join(e, 2, { resumed: true });
    run(6);
  }
  ok(!keys(e).includes("1:500=") && keys(e).includes("me:40=3"), "hidden snowmen take up their places too");
  room.keep.list.splice(1);
  drop(e);
  join(e, 2, { resumed: true });
  run(6);
  ok(e.men.unseen.size === 1, "and are counted afresh after each drop");
}

{
  const [d] = fresh(1);
  doorAt = 20;
  const at = (x, weapon = null) => ({
    player: { x, y: 0, z: 0, yaw: 0, mode: "walk", grounded: true, speed: 0, onRoad: false },
    crime: { weapon },
    stats: { intox: 0 },
    carry: { hand: null },
    messages: [],
    events: [],
  });
  Object.assign(d.forts.o.world, {
    isOnRoad: () => false,
    collide: (p, r) => M.collideDyn(p, r),
    pisteAt: () => null,
    normalAt: (_x, _z, n) => Object.assign(n, { x: 0, y: 1, z: 0 }),
  });
  const ball = { id: "snowball" };
  ok(!d.forts.canPack(at(doorAt, ball)) && d.forts.canPack(at(60, ball)), "no fort is started in front of a door");
  d.men.start(at(doorAt));
  const refused = d.men.list.length;
  d.men.start(at(60));
  ok(refused === 0 && d.men.list.length === 1, "and no snowman");
  M.setThinSolids("stall", [100, -1.6, 1.2, 1, 0]);
  d.men.start(at(100));
  ok(d.men.list.length === 1 && !d.forts.canPack(at(100, ball)), "nor either of them inside a market stall");
  M.setThinSolids("stall", []);
  ok(d.forts.canPack(at(100, ball)), "but there once the stall is gone");

  const s = at(60);
  const c = d.men.list[0];
  const seen = [0, 0, 0];
  const hidden = [0, 0, 0];
  let face = false;
  while (c.stage < 3) {
    const { stage } = c;
    if (!d.men.rolling) d.men.start(s);
    d.men.tick(s, 0.05);
    if (!d.men.rolling || c.stage !== stage) continue;
    d.men.draw(c, s);
    const { balls, head } = d.men.views.get(c.key);
    const shown = balls[stage].visible && balls[stage].parent.visible;
    (shown ? seen : hidden)[stage]++;
    face ||= head.visible && head.children.some((o) => o.name && o.visible);
  }
  ok(Math.min(...seen) > 10 && Math.max(...hidden) === 0 && !face, `each ball can be seen while it is rolled, without a face yet (${seen} | ${hidden})`);
  d.men.o.getState = () => s;
  d.men.frame(0.05);
  ok(!d.forts.canPack(at(60, ball)), "and no fort is started over a finished snowman");
}

if (fails) {
  console.error(`${fails} failed`);
  process.exit(1);
}

import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { questNet } from "./helpers/questNet.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `export { default as liftStall } from "./src/liftStall/liftStall.feature.ts";
export { default as liftTop } from "./src/liftTop/liftTop.feature.ts";
export { validLiftStop } from "./src/liftStall/proto.ts";
export { validQuest } from "./src/net/protocol.ts";
export { GAP_M } from "./src/liftTop/rules.ts";
export { HOLD_S, tip, LINES } from "./src/liftStall/rules.ts";
export { REST_S } from "./src/liftStall/stops.ts";
export { Scene } from "three";`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let clock = 1000;
performance.now = () => clock;
const DT = 0.1;
const path = (type) => ({
  type,
  total: 1000,
  points: [
    { x: 0, y: 5, z: 0 },
    { x: 0, y: 205, z: -1000 },
  ],
  cum: [0, 1000],
});
const PATHS = { north: path("chair_lift"), south: path("chair_lift"), tow: path("t-bar") };

const room = [];
const player = (id, { online = true, old = false } = {}) => {
  const hooks = { onFrame: [], onTick: [] };
  const state = { time: 100, player: { mode: "walk", liftId: null, liftS: 0, x: 0, y: 0, z: 0 } };
  const stalled = new Set();
  const p = { id, state, hooks, stalled, toasts: [], paid: [], paused: false, old, sent: [] };
  p.net = {
    ...questNet(),
    selfId: id,
    client: { isOnline: online },
    remotes: { map: new Map() },
    sendQuest: (op, qid, data) => {
      const q = M.validQuest(op, qid, data);
      if (!q || !M.validLiftStop(q.op, q.data)) ok(false, `the server accepts ${op} ${JSON.stringify(data)}`);
      p.sent.push(op);
      for (const o of room) if (o.net.client.isOnline && !o.old) o.net.hearQuest(id, `P${id}`, op, qid, q.data);
      return true;
    },
  };
  const simWorld = {
    liftPath: (l) => PATHS[l] ?? null,
    heightAt: () => 0,
    collide: (at) => at.x > 1 && at.x < 2.5 && p.walled,
    isOnRoad: () => false,
  };
  const ctx = {
    scene: new M.Scene(),
    simWorld,
    world: { stallLift: (l, on) => (on ? stalled.add(l) : stalled.delete(l)), heightAt: () => 0 },
    npcs: { bubbles: { say: noop } },
    get: () => p.net,
    state: () => state,
    onFrame: (_phase, fn) => hooks.onFrame.push(fn),
    onTick: (phase, fn) => hooks.onTick.push([phase, fn]),
    onDispose: noop,
    toast: (t) => p.toasts.push(t),
    push: (c) => p.paid.push(c.cmd.amount),
    debug: noop,
  };
  p.stall = M.liftStall.mount(ctx);
  M.liftTop.mount(ctx);
  room.push(p);
  for (const fn of hooks.onFrame) fn({ dt: 0, playing: true, paused: false, state });
  return p;
};
const tick = (p, phase) => {
  for (const [ph, fn] of p.hooks.onTick) if (ph === phase) fn({ state: p.state });
};
const board = (p, lift, liftS) => Object.assign(p.state.player, { mode: "lift", liftId: lift, liftS });
const run = (seconds) => {
  for (let n = Math.round(seconds / DT); n > 0; n--) {
    clock += DT * 1000;
    for (const p of room) {
      if (!p.paused && p.state.player.mode === "lift" && !p.state.liftStall) p.state.player.liftS += 5 * DT;
      for (const fn of p.hooks.onFrame) fn({ dt: DT, playing: true, paused: p.paused, state: p.state });
    }
  }
};
const at = (p) => p.state.player.liftS;
const reset = () => (room.length = 0);
const near = (a, b, d = 0.6) => Math.abs(a - b) <= d;

{
  const [a, b, c, bottom, older] = [player(1), player(2), player(3), player(4), player(5, { old: true })];
  board(a, "north", 400);
  board(b, "north", 397);
  board(c, "south", 400);
  board(older, "north", 390);
  a.stall.force();
  run(1);
  const [sa, sb, sc] = [at(a), at(b), at(c)];
  run(10);
  ok(at(a) === sa && at(b) === sb, "two friends on one lift stop together");
  ok(at(c) > sc + 40 && !c.toasts.length, "a friend on another lift rides on");
  ok(a.stall.active && b.stall.active, "both have a rider to talk down");
  ok(
    [a, b, c, bottom].every((p) => p.stalled.has("north") && !p.stalled.has("south")),
    "everyone sees that lift's chairs stand still, and only those",
  );
  ok(older.state.player.liftS > 430, "a previous client rides on as before");
  board(bottom, "north", 0);
  run(1);
  ok(at(bottom) < 1 && bottom.toasts[0] === M.LINES.hang && !bottom.stall.active, "whoever boards meanwhile waits too, without a rider to talk to");
  const late = player(6);
  board(late, "north", 300);
  run(11);
  ok(late.state.liftStall, "a friend who joins the room during the stop hears of it");
  run(5);
  ok(
    [a, b, bottom, late].every((p) => !p.state.liftStall && !p.stalled.size),
    "when one rider bails the lift starts for everybody",
  );
  ok(near(at(a) - sa, at(b) - sb), "and the friends ride on side by side");
  ok(!a.paid.length && !b.paid.length, "nobody who let the rider bail is tipped");
  const before = at(b);
  run(20);
  ok(at(b) > before + 90 && b.toasts.filter((t) => t === M.LINES.stop).length === 1, "it does not stop again");
}
reset();
{
  const [a, b] = [player(1), player(2)];
  board(a, "north", 400);
  board(b, "north", 380);
  a.stall.force();
  run(1);
  b.paused = true;
  Object.assign(a.state.player, { mode: "walk", liftId: null });
  run(10);
  ok(a.stalled.has("north") && !a.stall.active, "the lift stands still for the others when one jumps off");
  run(M.HOLD_S - 10);
  b.paused = false;
  run(1);
  ok(!b.state.liftStall && !a.stalled.size && b.paid.length === 1, "a friend behind an open map starts again on time");
}
reset();
{
  const [a, b] = [player(1), player(2)];
  board(a, "north", 400);
  board(b, "north", 400);
  a.stall.force();
  b.stall.force();
  run(1);
  ok(near(at(a), at(b), 0) && a.stall.active && b.stall.active, "two who stop it in the same moment share one stop");
  a.net.hearQuest(2, "P2", "open", "liftstop", ["tow", 450]);
  a.net.hearQuest(2, "P2", "open", "liftstop", ["nowhere", 450]);
  a.net.hearQuest(2, "P2", "open", "liftstop", ["south", 9999]);
  ok(a.stalled.size === 1, "a stop for another kind of lift, no lift or too long is ignored");
  a.net.hearQuest(2, "P2", "done", "liftstop", ["north"]);
  a.net.hearQuest(2, "P2", "open", "liftstop", ["north", 450]);
  run(DT);
  ok(!a.state.liftStall, "a lift that has just stopped cannot be stopped again");
  run(M.REST_S);
  a.net.hearQuest(2, "P2", "open", "liftstop", ["south", 450]);
  a.net.onWelcome("one", false);
  ok(a.stalled.has("south"), "coming online keeps a stop");
  a.net.onWelcome("one", true);
  ok(a.stalled.has("south"), "and so does a lost connection");
  a.net.onWelcome("two", false);
  ok(!a.stalled.size, "another room has its own lifts");
}
reset();
{
  const a = player(1, { online: false });
  board(a, "north", 400);
  a.stall.force();
  run(1);
  a.paused = true;
  run(100);
  a.paused = false;
  run(1);
  ok(a.state.liftStall && a.stall.active && !a.sent.length, "alone, the stop waits behind a pause and nothing is sent");
}
reset();

const arrive = (p) => {
  const q = p.state.player;
  board(p, "north", 999.9);
  Object.assign(q, { x: 0, z: -999.9 });
  tick(p, "preStep");
  Object.assign(q, { mode: "ski", liftId: null, liftS: 1000.1, x: 0, z: -1006, y: 0 });
  tick(p, "afterStep");
  return q;
};
const sees = (p, others) => {
  p.net.remotes.map = new Map(others.map((o) => [o.id, { id: o.id, cur: { mode: "lift", x: 0, z: -998, ...o } }]));
};
{
  const alone = player(1);
  ok(arrive(alone).x === 0 && alone.state.player.z === -1006, "alone, you get off where you always did");
  sees(alone, [{ id: 9, mode: "walk", x: 200, z: 0 }]);
  ok(arrive(alone).x === 0, "also with players somewhere else");
  const spots = [3, 1, 2].map((id) => {
    const p = player(id);
    sees(
      p,
      [1, 2, 3].filter((o) => o !== id).map((o) => ({ id: o })),
    );
    return arrive(p).x;
  });
  const apart = Math.min(...spots.map((x, i) => Math.min(...spots.filter((_, j) => j !== i).map((y) => Math.abs(x - y)))));
  ok(apart >= M.GAP_M - 1e-6, `three who ride together get off apart (${spots.join(", ")})`);
  const next = player(1);
  sees(next, [
    { id: 7, mode: "ski", x: 0, z: -1006 },
    { id: 8, mode: "walk", x: 1.8, z: -1006 },
  ]);
  ok(arrive(next).x === -1.8, "a friend already standing there keeps the place");
  next.walled = true;
  sees(next, [{ id: 7, mode: "ski", x: 0, z: -1006 }]);
  ok(arrive(next).x === -1.8, "nobody gets off inside a wall");
  Object.assign(next.state.player, { mode: "ski", liftId: null, liftS: 400, x: 0, z: -400 });
  board(next, "north", 400);
  tick(next, "preStep");
  Object.assign(next.state.player, { mode: "ski", liftId: null, x: 0, z: -400 });
  sees(next, [{ id: 7, mode: "ski", x: 0, z: -400 }]);
  tick(next, "afterStep");
  ok(next.state.player.x === 0, "jumping off halfway is left alone");
}

console.log(bad ? `SOME FAILED (${bad})` : "ALL OK");
process.exit(bad ? 1 : 0);

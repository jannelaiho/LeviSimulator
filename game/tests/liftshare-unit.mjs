import { buildArt } from "./helpers/art.mjs";
import { installBrowserStubs, noop } from "./helpers/browser.mjs";
import { anything, mountFeature } from "./helpers/featureCtx.mjs";
import { questNet } from "./helpers/questNet.mjs";

installBrowserStubs();
const out = await buildArt({
  contents: `export { default as liftStall } from "./src/liftStall/liftStall.late.feature.ts";
export { default as liftTop } from "./src/liftTop/liftTop.feature.ts";
export { actionById } from "./src/player/actions.ts";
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
const PATHS = { north: path("chair_lift"), south: path("chair_lift"), tow: path("t-bar"), cabin: path("gondola") };

const room = [];
const wire = [];
const deliver = () => {
  for (let i = 0; i < wire.length; ) {
    if (wire[i].at > clock) i++;
    else wire.splice(i, 1)[0].go();
  }
};
const player = (id, { online = true, old = false, time = 100 } = {}) => {
  const hooks = { onFrame: [], onTick: [] };
  const state = { time, player: { mode: "walk", liftId: null, liftS: 0, x: 0, y: 0, z: 0 } };
  const stalled = new Set();
  const p = { id, state, hooks, stalled, toasts: [], paid: [], paused: false, old, sent: [], delay: 0, ground: () => 0, road: () => false };
  p.net = {
    ...questNet(),
    selfId: id,
    client: { isOnline: online },
    remotes: { map: new Map() },
    sendQuest: (op, qid, data) => {
      const q = M.validQuest(op, qid, data);
      if (!q || !M.validLiftStop(q.op, q.data)) ok(false, `the server accepts ${op} ${JSON.stringify(data)}`);
      p.sent.push(op);
      for (const o of room)
        if (o.net.client.isOnline && !o.old) wire.push({ at: clock + (o === p ? 0 : p.delay), go: () => o.net.hearQuest(id, `P${id}`, op, qid, q.data) });
      deliver();
      return true;
    },
  };
  const simWorld = {
    liftPath: (l) => PATHS[l] ?? null,
    heightAt: (x, z) => p.ground(x, z),
    collide: (at) => at.x > 1 && at.x < 2.5 && p.walled,
    isOnRoad: (x, z) => p.road(x, z),
  };
  const own = {
    scene: new M.Scene(),
    simWorld,
    world: anything({ stallLift: (l, on) => (on ? stalled.add(l) : stalled.delete(l)), heightAt: () => 0 }),
    npcs: anything({ bubbles: { say: noop }, extras: [], riders: { takeSeat: () => null } }),
    state: () => state,
    onFrame: (_phase, fn) => hooks.onFrame.push(fn),
    onTick: (phase, fn) => hooks.onTick.push([phase, fn]),
    toast: (t) => p.toasts.push(t),
    push: (c) => p.paid.push(c.cmd.amount),
  };
  const mount = (feature) => mountFeature(feature, state, { own, handles: { net: p.net } }).handle;
  p.stall = mount(M.liftStall);
  p.talk = M.actionById("liftStall.talk");
  mount(M.liftTop);
  room.push(p);
  for (const fn of hooks.onFrame) fn({ dt: 0, playing: true, paused: false, state });
  return p;
};
const tick = (p, phase) => {
  for (const [ph, fn] of p.hooks.onTick) if (ph === phase) fn({ state: p.state });
};
const board = (p, lift, liftS) => Object.assign(p.state.player, { mode: "lift", liftId: lift, liftS });
const run = (seconds, hidden = null) => {
  for (let n = Math.round(seconds / DT); n > 0; n--) {
    clock += DT * 1000;
    deliver();
    for (const p of room) {
      if (p === hidden) continue;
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
  ok(
    [a, b, late].every((p) => !p.paid.length),
    "nobody who let the rider bail is tipped, nor who only waited",
  );
}
reset();
{
  const [a, b] = [player(1), player(2)];
  board(a, "north", 400);
  board(b, "north", 380);
  a.stall.force();
  run(1);
  b.talk.run(b.state, []);
  b.paused = true;
  Object.assign(a.state.player, { mode: "walk", liftId: null });
  run(10);
  ok(a.stalled.has("north") && !a.stall.active, "the lift stands still for the others when one jumps off");
  run(M.HOLD_S + M.REST_S);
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
  a.net.hearQuest(2, "P2", "open", "liftstop", ["north", 450]);
  ok(a.stalled.has("north"), "later it can");
  a.net.onWelcome("one", false);
  ok(a.stalled.has("north"), "coming online keeps a stop");
  a.net.onWelcome("one", true);
  ok(a.stalled.has("north"), "and so does a lost connection");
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

{
  const [a, b] = [player(1), player(2)];
  a.delay = 300;
  board(a, "north", 400);
  board(b, "north", 400);
  a.stall.force();
  run(1);
  a.delay = 100;
  run(30);
  ok(!a.state.liftStall && !b.state.liftStall && !a.paid.length && !b.paid.length, "nor when the news of the bail comes before their own rider does");
  board(b, "south", 400);
  a.net.remotes.map.set(2, { id: 2, cur: { mode: "lift", x: 0, z: -400 }, samples: [{ x: 300, z: -400 }] });
  a.net.hearQuest(2, "P2", "open", "liftstop", ["south", 450]);
  ok(!a.stalled.size, "a player nowhere near a lift cannot stop it");
  a.net.remotes.map.set(2, { id: 2, cur: { mode: "walk", x: 300, z: -400 }, samples: [{ x: 10, z: -400 }] });
  a.net.hearQuest(2, "P2", "open", "liftstop", ["south", 450]);
  ok(a.stalled.has("south"), "one who rides it can, also when still drawn where they stood before");
}
reset();
{
  const [a, b] = [player(1), player(2)];
  board(a, "north", 400);
  board(b, "south", 400);
  a.stall.force();
  run(8);
  b.stall.force();
  run(1);
  const late = player(3);
  run(3);
  ok(late.stalled.has("north"), "news of another lift does not hold back the news of your own");
}
reset();
{
  const [a, b] = [player(1), player(2)];
  board(a, "north", 400);
  board(b, "north", 400);
  a.stall.force();
  run(1);
  Object.assign(a.state.player, { mode: "walk", liftId: null });
  const late = player(3);
  run(16);
  ok(late.stalled.has("north"), "whoever still hangs there tells the newcomers when the first one has jumped off");
  a.net.client.isOnline = b.net.client.isOnline = false;
  run(12);
  b.net.client.isOnline = true;
  run(1);
  ok(!late.stalled.size, "a bail during a lost connection is told after it");
}
reset();
{
  const [a, b] = [player(1), player(2)];
  board(a, "north", 300);
  board(b, "north", 400);
  run(DT);
  run(35, b);
  a.stall.force();
  run(2, b);
  run(14);
  ok(b.state.liftStall && at(b) < 402, "a stop that began while the window was hidden lasts as long as for the others");
  a.talk.run(a.state, []);
  a.net.onWelcome("one", false);
  a.net.onWelcome("two", false);
  run(1);
  ok(!a.state.liftStall && !a.paid.length, "leaving the room earns no tip");
}
reset();
{
  const [a, b] = [player(1, { time: 1500 }), player(2, { time: 1500 })];
  board(a, "north", 0);
  while (!a.state.liftStall) run(1);
  while (a.state.liftStall) run(1);
  a.state.player.liftS = 0;
  board(b, "north", 0);
  run(170);
  const n = (p) => p.toasts.filter((t) => t === M.LINES.stop || t === M.LINES.hang).length;
  ok(n(a) === 1 && n(b) === 0, "whoever boards after the day's fault does not stop the lift again");
}
reset();
for (const [gap, seen] of [
  [22, true],
  [22, false],
]) {
  const DAY_2 = 1500;
  const stopsOf = (p) => p.toasts.filter((t) => t === M.LINES.stop || t === M.LINES.hang).length;
  const waited = player(1, { time: DAY_2 });
  board(waited, "north", 280);
  while (!waited.state.liftStall) run(0.1);
  while (waited.state.liftStall) run(0.1);
  const late = player(2, { time: DAY_2 });
  board(late, "north", at(waited) - gap);
  const sample = { mode: "lift", x: 0, z: 0 };
  if (seen) late.net.remotes.map.set(1, { id: 1, samples: [sample] });
  for (let i = 0; i < 100; i++) {
    sample.z = -at(waited);
    run(0.1);
  }
  ok(stopsOf(waited) === 1, "a rider who has waited does not wait twice");
  ok(
    stopsOf(late) === (seen ? 0 : 1),
    seen ? "nor does a newcomer on the next chair stop the lift again" : "alone on the lift, a newcomer has the day's fault",
  );
  reset();
}
{
  const DAY_2 = 1500;
  const [a, b] = [player(1, { time: DAY_2 }), player(2, { time: DAY_2 })];
  const stopsOf = (p) => p.toasts.filter((t) => t === M.LINES.stop || t === M.LINES.hang).length;
  board(a, "north", 0);
  board(b, "north", 3);
  run(160);
  ok(stopsOf(a) === 1 && stopsOf(b) === 1 && near(at(b) - at(a), 3), "on a day with a fault the lift stops once for both");
  board(a, "north", 0);
  const c = player(3, { time: DAY_2 });
  board(c, "south", 0);
  run(M.REST_S + 90);
  ok(stopsOf(a) === 1 && stopsOf(c) === 1, "that day's fault does not come back for them, and a player on another lift has their own");
}
reset();
{
  const p = player(1, { time: 1500 });
  board(p, "north", 280);
  for (const [id, o] of [
    [7, { mode: "ski", z: -900 }],
    [8, { x: 40, z: -900 }],
    [9, { z: -200 }],
  ])
    p.net.remotes.map.set(id, { id, samples: [{ mode: "lift", x: 0, ...o }] });
  run(90);
  ok(p.toasts.includes(M.LINES.stop), "a skier under the line, a rider on another lift or one still below does not cancel the day's stop");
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
  sees(next, [{ id: 0, z: -900 }]);
  ok(arrive(next).x === 0, "nor does a friend far down the line move you");
  sees(next, [
    { id: 7, mode: "drive", x: 0, z: -1006 },
    { id: 8, mode: "walk", interior: "v1", x: 0, z: -1006 },
  ]);
  ok(arrive(next).x === 0, "nor one in a car or indoors");
  sees(next, [{ id: 7, mode: "ski", x: 0, z: -1006 }]);
  next.ground = (x) => (x > 0 ? -5 : -x / 4);
  const low = arrive(next);
  ok(low.x === -1.8 && low.y === 0.45, "nobody gets off over a drop, and you stand on the snow");
  next.ground = () => 0;
  next.road = (x) => x > 0;
  ok(arrive(next).x === -1.8, "or on a road");
  next.road = () => false;
  next.walled = true;
  sees(next, [{ id: 7, mode: "ski", x: 0, z: -1006 }]);
  ok(arrive(next).x === -1.8, "nobody gets off inside a wall");
  Object.assign(next.state.player, { mode: "ski", liftId: null, liftS: 400, x: 0, z: -400 });
  board(next, "north", 400);
  tick(next, "preStep");
  next.walled = false;
  Object.assign(next.state.player, { mode: "ski", liftId: null, x: 0.6, z: -400 });
  sees(next, [{ id: 7, mode: "ski", x: 0.6, z: -400 }]);
  tick(next, "afterStep");
  ok(next.state.player.x === 0.6, "jumping off a chair halfway is left alone");
  const stepOut = (p, liftS, off = 3) => {
    const q = p.state.player;
    board(p, "cabin", liftS);
    Object.assign(q, { x: 0, z: -liftS });
    tick(p, "preStep");
    Object.assign(q, { mode: "ski", liftId: null, x: off, z: -liftS, y: 0 });
    tick(p, "afterStep");
    return q.x;
  };
  for (const [liftS, where] of [
    [990, "near the top"],
    [10, "at the bottom"],
  ]) {
    const xs = [1, 2, 3].map((id) => {
      const p = player(id);
      sees(
        p,
        [1, 2, 3].filter((o) => o !== id).map((o) => ({ id: o, z: -liftS })),
      );
      return stepOut(p, liftS);
    });
    ok(xs.join() === [3, 3 + M.GAP_M, 3 + 2 * M.GAP_M].join(), `friends who step out of a gondola together ${where} stand apart (${xs.join(", ")})`);
  }
  sees(next, [{ id: 7, mode: "ski", x: -3, z: -990 }]);
  ok(stepOut(next, 990, -3) === -3 - M.GAP_M, "on the other side too, away from the cabin");
  sees(next, []);
  ok(stepOut(next, 990) === 3, "alone, you stand right outside the door");
  sees(next, [{ id: 7, mode: "ski", x: 300, z: -990 }]);
  ok(stepOut(next, 990, 300) === 300, "being taken somewhere else from a cabin moves nobody");
}

reset();
{
  const [me, nuisance] = [player(1), player(2)];
  const REST = M.REST_S + 5;
  const stops = () => {
    const before = me.stalled.has("north");
    nuisance.net.sendQuest("open", "liftstop", ["north", 50]);
    return !before && me.stalled.has("north");
  };
  const tries = (n) =>
    Array.from({ length: n }, () => {
      const stopped = stops();
      run(REST);
      return stopped;
    }).join();
  ok(tries(5) === "true,true,false,false,false", "a player who keeps stopping a lift stops it twice in ten minutes");
  run(600);
  ok(tries(3) === "true,true,false", "later it may stop again");
  me.net.onWelcome("one", false);
  me.net.onWelcome("two", false);
  ok(tries(3) === "true,true,false", "another room's lift may stand still soon after");
  me.state = { ...me.state };
  run(1);
  ok(tries(3) === "true,true,false", "and so may the lift of a new game");
}

console.log(bad ? `SOME FAILED (${bad})` : "ALL OK");
process.exit(bad ? 1 : 0);

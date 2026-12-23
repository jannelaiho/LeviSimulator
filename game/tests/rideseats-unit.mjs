import { buildArt } from "./helpers/art.mjs";
import { installBody } from "./helpers/body.mjs";
import { friendState } from "./helpers/friend.mjs";
import { installNetPage } from "./helpers/netPage.mjs";

const node = installNetPage({ getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 });
const out = await buildArt({
  contents: `
export { installBody } from "./src/npc/body/mesh.ts";
export { Net } from "./src/net/index.ts";
export { F, MODES, rideCode, validState } from "./src/net/protocol.ts";
export { freeRideSeat, keepSeat } from "./src/drive/rideSeats.ts";
export { driveOf, stepDrive } from "./src/sim/vehicle.ts";
export { newState } from "./src/sim/state.ts";
`,
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
installBody(M);
const { Scene } = await import("three");

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const DRIVER = 5;
const LOOK = [1, 2, 3, 4, 5, 0, 0];
const world = { features: { lifts: [] }, heightAt: () => 0 };
const { F } = M;
const RIDE = M.MODES.indexOf("ride");
const TURN_MS = 100;
const KEEPALIVE_TURNS = 200;
let ms = 1000;
performance.now = () => ms;

const newNet = () => new M.Net({ scene: new Scene(), world, hudRoot: node(), bubbles: { say() {} }, controls: {}, toast() {} });

/** How a version from before the seat bit settles it: the lower id keeps the seat. */
const lowerIdKeeps = (net) => ({
  seatsTaken: (driver) => net.seatsTaken(driver),
  seatLost: (driver, seat) =>
    net.remotes.list.some((r) => r.id < net.selfId && r.samples.at(-1)?.mode === "ride" && r.samples.at(-1).vcol === M.rideCode(driver, seat)),
});

/**
 * Friends on foot beside one driver, and the room between them. What each sends and hears takes `lag` turns. While one is
 * `stalled` nothing gets through either way, and then all of it at once. As in the game a state is sent when it changes, else every 20 s. `old`: ids that play the version before the seat bit.
 */
function friends(kind, ids, { lag = 2, old = [] } = {}) {
  const room = new Map();
  const seatedAt = new Map();
  const all = [];
  const stateOf = ({ ride, isOld }) =>
    friendState(ride ? { mode: "ride", vcol: M.rideCode(ride.driver, ride.seat), flags: isOld ? 0 : F.seatByTime } : { mode: "walk" });
  const greet = (f, re) => {
    const players = [...room].filter(([id]) => id !== f.id).map(([id, s]) => ({ id, nick: `f${id}`, look: LOOK, s: s && [...s] }));
    f.net.client.h.welcome({ id: f.id, nick: `f${f.id}`, room: "levi", cap: 40, players, chat: [], t: ms, ...(re ? { re: 1 } : {}) });
  };
  const join = (id) => {
    const f = {
      id,
      net: newNet(),
      ride: null,
      moves: 0,
      up: [],
      down: [],
      stalled: false,
      gone: false,
      paused: false,
      sent: "",
      sentAt: 0,
      isOld: old.includes(id),
    };
    greet(f, false);
    for (const q of all) if (!q.gone) q.down.push([ms, ["join", id, `f${id}`, LOOK]]);
    room.set(id, null);
    all.push(f);
    return f;
  };
  for (const id of ids) join(id);
  const turn = () => {
    ms += TURN_MS;
    const live = all.filter((f) => !f.gone);
    for (const f of live) {
      const state = stateOf(f);
      if (`${state}` === f.sent && ms - f.sentAt < KEEPALIVE_TURNS * TURN_MS) continue;
      f.sent = `${state}`;
      f.sentAt = ms;
      f.up.push([ms, state]);
    }
    const batch = [];
    for (const f of live) {
      if (f.stalled) continue;
      let heard = null;
      while (f.up.length && f.up[0][0] <= ms - lag * TURN_MS) heard = f.up.shift()[1];
      if (!heard) continue;
      room.set(f.id, heard);
      if (heard[4] !== RIDE) seatedAt.delete(f.id);
      else if (!seatedAt.has(f.id)) seatedAt.set(f.id, ms);
      batch.push([f.id, 0, ...heard]);
    }
    for (const f of live) f.down.push([ms, ["states", ms, batch]]);
    for (const f of live) {
      if (f.stalled) continue;
      while (f.down.length && f.down[0][0] <= ms - lag * TURN_MS) {
        const [what, ...rest] = f.down.shift()[1];
        f.net.client.h[what](...rest);
      }
      if (!f.ride || f.paused) continue;
      const { seat } = f.ride;
      if (!M.keepSeat(f.ride, f.isOld ? lowerIdKeeps(f.net) : f.net)) f.ride = null;
      else if (f.ride.seat !== seat) f.moves++;
    }
  };
  const run = (n) => {
    for (let i = 0; i < n; i++) turn();
  };
  const of = (id) => all.findLast((q) => q.id === id);
  const board = (id) => {
    const f = of(id);
    const seat = M.freeRideSeat(kind, f.net.seatsTaken(DRIVER));
    if (seat) f.ride = { driver: DRIVER, kind, seat };
  };
  const leave = (id) => {
    of(id).gone = true;
    room.delete(id);
    for (const q of all) if (!q.gone) q.down.push([ms, ["leave", id]]);
  };
  /** The connection was cut and is back in the same place; `restarted`: the server had lost everybody's position. */
  const comeBack = (id, restarted = false) => {
    const f = of(id);
    f.up = [];
    f.down = [];
    f.stalled = false;
    f.sent = "";
    if (restarted) room.set(id, null);
    greet(f, true);
  };
  const firstSeated = () => [...seatedAt].sort((a, b) => a[1] - b[1] || a[0] - b[0])[0]?.[0];
  run(2 * lag + 1);
  return { firstSeated, all, of, room, run, join, board, leave, comeBack, seats: () => ids.map((id) => of(id).ride?.seat ?? 0).join() };
}

{
  const g = friends("snowmobile", [2, 3]);
  g.board(2);
  g.board(3);
  ok(g.seats() === "1,1", "two friends get on a snowmobile at once and both take the one seat");
  g.run(20);
  ok(g.seats() === "1,0", `the lower id keeps it and the other gets off (${g.seats()})`);
  g.board(3);
  ok(g.seats() === "1,0", "and the other is then told that it is full");
  g.all[0].ride = null;
  g.run(5);
  g.board(3);
  g.run(20);
  ok(g.seats() === "0,1", "once the seat is free the other gets it, and keeps it");
  g.board(2);
  g.run(20);
  ok(g.seats() === "0,1", "also from a friend with a lower id who comes later");
}
for (const kind of ["kicksled", "snowcat"]) {
  const g = friends(kind, [2, 9]);
  g.board(9);
  g.board(2);
  g.run(20);
  ok(g.seats() === "1,0", `${kind}: one seat, one friend, whatever the driver's id is (${g.seats()})`);
}
for (const kind of ["car", "van", "taxi", "pickup", "police"]) {
  const g = friends(kind, [2, 3, 4]);
  for (const f of g.all) g.board(f.id);
  g.run(40);
  ok(g.seats() === "1,2,3" && g.all[2].moves <= 2, `${kind}: three at once end up in three seats (${g.seats()})`);
}
{
  const g = friends("car", [2, 3, 4, 6]);
  for (const f of g.all) g.board(f.id);
  g.run(60);
  ok(g.seats() === "1,2,3,0", `four at once in a car: the last one gets out (${g.seats()})`);
}
{
  const g = friends("van", [2, 3]);
  g.board(2);
  g.board(3);
  g.all[0].ride.driver = 7;
  g.run(20);
  ok(g.seats() === "1,1", "the same seat in two drivers' vans is two seats");
}

for (const lag of [1, 2, 6]) {
  const g = friends("snowmobile", [2, 3], { lag });
  g.of(2).stalled = true;
  g.board(3);
  g.run(30);
  g.board(2);
  ok(g.seats() === "1,1", `lag ${lag}: a friend on a stalled connection still sees the seat empty and takes it`);
  g.run(10);
  g.of(2).stalled = false;
  g.run(30);
  ok(g.seats() === "0,1", `lag ${lag}: once it recovers, whoever sat there stays and the other gets off, lower id or not (${g.seats()})`);
}
{
  const g = friends("car", [2, 3]);
  g.of(2).stalled = true;
  g.board(3);
  g.run(30);
  g.board(2);
  g.of(2).stalled = false;
  g.run(30);
  ok(g.seats() === "2,1" && g.of(3).moves === 0, `in a car the late one moves to the back (${g.seats()})`);
}
for (const again of [2, 4]) {
  const g = friends(
    "snowmobile",
    [2, 3, 4].filter((id) => id === 3 || id === again),
  );
  g.board(again);
  g.run(20);
  const { ride } = g.of(again);
  g.leave(again);
  g.run(10);
  g.board(3);
  g.run(10);
  g.join(again).ride = ride;
  g.run(20);
  ok(g.of(3).ride && !g.of(again).ride, `a passenger who reloads and comes back as ${again} does not get a seat that 3 took meanwhile`);
}
{
  const g = friends("snowmobile", [2, 3]);
  g.board(3);
  g.run(20);
  g.of(3).stalled = true;
  g.run(20);
  g.comeBack(3);
  g.run(20);
  g.board(2);
  g.of(2).ride ??= { driver: DRIVER, kind: "snowmobile", seat: 1 };
  g.run(20);
  ok(g.seats() === "0,1", `who sat there before a cut connection keeps the seat after it (${g.seats()})`);
}
{
  const g = friends("snowmobile", [2, 3]);
  g.board(3);
  g.run(20);
  g.of(3).stalled = true;
  g.of(2).ride = { driver: DRIVER, kind: "snowmobile", seat: 1 };
  g.run(20);
  ok(g.seats() === "0,1", "nor does a friend get it while the connection is away");
}
const sitDown = (g, id) => {
  g.of(id).ride = { driver: DRIVER, kind: "snowmobile", seat: 1 };
};
{
  const g = friends("snowmobile", [2, 3]);
  g.board(2);
  g.run(20);
  g.of(2).ride = null;
  g.run(20);
  g.board(3);
  g.run(20);
  sitDown(g, 2);
  g.run(20);
  ok(g.seats() === "0,1", `who sat there earlier and got off does not count as first (${g.seats()})`);
}
{
  const g = friends("snowmobile", [3]);
  g.board(3);
  g.run(20);
  g.of(3).stalled = true;
  g.join(4);
  sitDown(g, 4);
  g.run(20);
  ok(!g.of(4).ride, "a newcomer does not sit down on a friend whose connection is away, known only from the welcome");
}
for (const [stays, late] of [
  [2, 3],
  [3, 2],
]) {
  {
    const g = friends("snowmobile", [2, 3]);
    g.board(stays);
    g.run(20);
    g.of(stays).stalled = true;
    g.run(20);
    g.comeBack(stays);
    g.run(130);
    sitDown(g, late);
    g.of(late).paused = true;
    g.run(2 * KEEPALIVE_TURNS);
    ok(!!g.of(stays).ride, `${stays}, once away, is not put off by ${late} who sits down long after with the map open`);
    g.of(late).paused = false;
    g.run(2);
    ok(!g.of(late).ride && !!g.of(stays).ride, `and ${late} gets off when the map closes`);
  }
  for (const turns of [1, 2, 3, 6]) {
    const g = friends("snowmobile", [2, 3]);
    g.of(late).stalled = true;
    g.board(stays);
    g.run(20);
    g.board(late);
    g.of(stays).stalled = true;
    g.run(5);
    g.of(late).stalled = false;
    g.run(turns);
    g.comeBack(stays);
    g.run(170);
    ok(!!g.of(stays).ride && !g.of(late).ride, `${stays} back ${turns} turns after ${late} sat down on top: still the first one's seat (${g.seats()})`);
  }
  for (const turns of [1, 2, 3, 4, 8]) {
    const g = friends("snowmobile", [2, 3]);
    g.board(stays);
    g.run(1);
    sitDown(g, late);
    g.run(turns);
    g.of(stays).stalled = true;
    g.run(2);
    g.comeBack(stays);
    g.run(130);
    ok(g.all.filter((f) => f.ride).length === 1, `${stays} cut off ${turns} turns after both sat down: one of them has the seat (${g.seats()})`);
  }
  for (const restarted of [false, true])
    for (const [when, before] of [
      ["at once", 1],
      ["long after", 20],
    ]) {
      let kept = 0;
      let robbed = 0;
      const tries = [0, 1, 2, 3, 5, 8, 12];
      for (const apart of tries)
        for (const order of [
          [stays, late],
          [late, stays],
        ]) {
          const g = friends("snowmobile", [2, 3]);
          g.of(late).stalled = before > 1;
          g.board(stays);
          g.run(before);
          sitDown(g, late);
          if (before > 1) {
            g.comeBack(late);
            g.run(10);
          } else g.run(2);
          for (const f of g.all) f.stalled = true;
          g.run(5);
          if (restarted) for (const f of g.all) g.room.set(f.id, null);
          g.comeBack(order[0]);
          g.run(apart);
          g.comeBack(order[1]);
          g.run(170);
          if (g.all.filter((f) => f.ride).length === 1) kept++;
          if (before > 1 && !g.of(stays).ride) robbed++;
        }
      ok(
        kept === tries.length * 2 && !robbed,
        `${late} sits down on ${stays} ${when} and both are cut off${restarted ? " by a restart" : ""}: ${kept} of ${tries.length * 2} times one has the seat, ${robbed} times the wrong one`,
      );
    }
  {
    const g = friends("snowmobile", [stays]);
    g.board(stays);
    g.run(20);
    g.of(stays).stalled = true;
    g.room.set(stays, null);
    g.join(late);
    g.run(5);
    g.board(late);
    g.comeBack(stays, true);
    g.run(170);
    ok(
      g.all.filter((f) => f.ride).length === 1,
      `${late} sits down as ${stays} is heard again after a restart: one of them has the seat (${g.of(stays).ride ? stays : late})`,
    );
  }
  {
    const g = friends("snowmobile", [stays]);
    g.board(stays);
    g.run(20);
    g.of(stays).stalled = true;
    g.room.set(stays, null);
    g.join(late);
    g.run(3);
    g.board(late);
    g.run(10);
    g.comeBack(stays, true);
    g.run(10);
    g.comeBack(stays, true);
    g.comeBack(late, true);
    g.run(170);
    ok(!!g.of(stays).ride !== !!g.of(late).ride, `two restarts in a row, ${stays} there first: one of them has the seat in the end`);
  }
}
for (const [stays, late] of [
  [2, 3],
  [3, 2],
]) {
  const g = friends("snowmobile", [stays]);
  g.board(stays);
  g.run(20);
  g.of(stays).stalled = true;
  g.room.set(stays, null);
  g.join(late);
  g.run(3);
  g.board(late);
  g.run(10);
  g.comeBack(stays, true);
  g.run(170);
  ok(!!g.of(stays).ride !== !!g.of(late).ride, `a restarted server that lost ${stays}'s seat: ${late} took it, and one of them has it in the end`);
}
{
  const g = friends("snowmobile", [2, 3], { old: [2] });
  g.of(2).stalled = true;
  g.board(3);
  g.run(20);
  g.board(2);
  g.of(2).stalled = false;
  g.run(30);
  ok(g.seats() === "1,0", `an older version with the lower id never yields, so the newer one does (${g.seats()})`);
}
{
  const g = friends("snowmobile", [2, 3], { old: [3] });
  g.of(2).stalled = true;
  g.board(3);
  g.run(20);
  g.board(2);
  g.of(2).stalled = false;
  g.run(30);
  ok(g.seats() === "1,0", `an older version with the higher id always yields, so the newer one stays: never both off (${g.seats()})`);
}
{
  let seed = 7;
  const rnd = (n) => (seed = (seed * 48271) % 2147483647) % n;
  let shared = 0;
  let emptied = 0;
  let robbed = 0;
  for (let round = 0; round < 150; round++) {
    const g = friends("snowmobile", [2, 3, 4], { lag: rnd(5) });
    for (let i = 0; i < 12; i++) {
      const f = g.all[rnd(3)];
      f.stalled = !f.stalled;
      if (f.stalled || rnd(3)) {
        if (rnd(2)) g.board(g.all[rnd(3)].id);
      } else g.comeBack(f.id);
      g.run(rnd(12));
    }
    for (const f of g.all) f.stalled = false;
    g.run(6);
    const first = g.firstSeated();
    g.run(170);
    const on = g.all.filter((f) => f.ride);
    if (on.length > 1) shared++;
    if (first && !on.length) emptied++;
    if (first && on.length === 1 && on[0].id !== first) robbed++;
  }
  ok(
    !shared && !emptied && !robbed,
    `150 rounds of friends stalling, losing the connection and getting on at random: ${shared} seats shared, ${emptied} left empty, ${robbed} taken away`,
  );
}
{
  const net = newNet();
  const s = M.newState();
  Object.assign(s.player, { mode: "drive", x: 0, z: 0 });
  M.driveOf(s).ride = { driver: DRIVER, nick: "Aino", kind: "car", seat: 2, x: 0, y: 0, z: 0, yaw: 0, speed: 0 };
  const riding = net.localWire(s);
  M.driveOf(s).ride = null;
  s.player.mode = "walk";
  ok(
    riding[10] === M.rideCode(DRIVER, 2) && riding[7] & F.seatByTime && !(net.localWire(s)[7] & F.seatByTime),
    "a passenger tells the others that the first one keeps the seat",
  );
  ok(M.validState(riding)?.[7] === riding[7], "and the server passes it on");
}
for (const yaw of [0, 0.7, 2, -2.5]) {
  const s = M.newState();
  s.player.mode = "drive";
  const from = (seat) => {
    M.driveOf(s).ride = { driver: DRIVER, nick: "Aino", kind: "car", seat, x: 50, y: 3, z: -20, yaw, speed: 0 };
    M.stepDrive(s, {}, world, 0.05);
    const [dx, dz] = [s.player.x - 50, s.player.z + 20];
    const right = dx * Math.cos(yaw) - dz * Math.sin(yaw);
    const ahead = -dx * Math.sin(yaw) - dz * Math.cos(yaw);
    return `${ahead > 0 ? "front" : "back"} ${right > 0 ? "right" : "left"} ${Math.hypot(dx, dz) < 1}`;
  };
  const seats = [1, 2, 3].map(from).join();
  ok(
    seats === "front right true,back left true,back right true",
    `a car turned ${yaw}: beside the driver, then behind them, then behind the front seat (${seats})`,
  );
}

if (bad) process.exit(1);

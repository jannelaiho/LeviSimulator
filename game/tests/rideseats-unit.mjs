import { buildArt } from "./helpers/art.mjs";
import { installBody } from "./helpers/body.mjs";
import { friendState } from "./helpers/friend.mjs";
import { installNetPage } from "./helpers/netPage.mjs";

const node = installNetPage({ getItem: () => null, setItem() {}, removeItem() {}, key: () => null, length: 0 });
const out = await buildArt({
  contents: `
export { installBody } from "./src/npc/body/mesh.ts";
export { Net } from "./src/net/index.ts";
export { rideCode } from "./src/net/protocol.ts";
export { freeRideSeat, keepSeat } from "./src/drive/rideSeats.ts";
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

/** Friends on foot beside one driver; every `lag` turns each hears where the others were. */
function friends(kind, ids, lag = 3) {
  const all = ids.map((id) => {
    const net = new M.Net({ scene: new Scene(), world, hudRoot: node(), bubbles: { say() {} }, controls: {}, toast() {} });
    net.selfId = id;
    for (const other of ids) if (other !== id) net.remotes.add(other, `f${other}`, LOOK);
    return { id, net, ride: null, moves: 0 };
  });
  let ms = 1000;
  const post = [];
  const turn = () => {
    ms += 100;
    post.push(all.map(({ id, ride }) => [id, 0, ...friendState(ride ? { mode: "ride", vcol: M.rideCode(ride.driver, ride.seat) } : { mode: "walk" })]));
    const heard = post.length > lag ? post.shift() : null;
    for (const f of all) {
      if (heard) f.net.remotes.ingest(ms, heard, f.id);
      if (!f.ride) continue;
      const { seat } = f.ride;
      if (!M.keepSeat(f.ride, f.net)) f.ride = null;
      else if (f.ride.seat !== seat) f.moves++;
    }
  };
  const run = (n) => {
    for (let i = 0; i < n; i++) turn();
  };
  const board = (id) => {
    const f = all.find((q) => q.id === id);
    const seat = M.freeRideSeat(kind, f.net.seatsTaken(DRIVER));
    if (seat) f.ride = { driver: DRIVER, kind, seat };
  };
  run(lag + 2);
  return { all, run, board, seats: () => all.map((f) => f.ride?.seat ?? 0).join() };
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

if (bad) process.exit(1);

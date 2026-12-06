// Node unit checks for the sim side of a taxi booked to another player (src/sim/vehicle.ts "moveTaxiDrop" and
// "taxiTargetGone"): the drop and the fare follow them until you get in, and their leaving cancels or refunds; and
// the server's check that a "meet me here" ping (which offers everyone a trip) is near its sender (pingInRange).
//   node tests/meetup-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { newState } from "./src/sim/state.ts"; export { applyDriveCommand, driveOf, taxiDropOpen, taxiFee } from "./src/sim/vehicle.ts"; export { pingInRange, PING_RANGE_CM } from "./src/net/protocol.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { newState, applyDriveCommand, driveOf, taxiDropOpen, taxiFee, pingInRange, PING_RANGE_CM } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

/** a state with a booked taxi in `phase` (t s into it), the player holding €100 */
const booked = (phase, t = 0, extra = {}) => {
  const s = newState(0, 0, 1);
  s.stats.money = 100;
  driveOf(s).taxi = { phase, x: 10, z: 0, yaw: 0, speed: 0, t, dest: { name: "Aino", x: 500, z: 0 }, fee: 20, ...extra };
  return s;
};
// these two commands never touch the world
const W = null;
const drive = (s, cmd) => applyDriveCommand(s, cmd, W);
const lastToast = (s) => s.events[s.events.length - 1]?.text ?? "";

// ---- the drop follows, and the fare with it, until you get in
for (const [phase, t] of [
  ["coming", 3],
  ["waiting", 10],
]) {
  const s = booked(phase, t);
  const near = taxiFee(s, 0, 0, 500, 0);
  const far = taxiFee(s, 0, 0, 2500, 40);
  drive(s, { a: "moveTaxiDrop", x: 2500, z: 40 });
  const d = driveOf(s).taxi.dest;
  ok(d.x === 2500 && d.z === 40, `${phase} at ${t} s: the drop moves to where they went`);
  ok(far > near && driveOf(s).taxi.fee === far, `${phase}: the fare is re-priced for the longer ride (€${near} -> €${driveOf(s).taxi.fee})`);
  drive(s, { a: "moveTaxiDrop", x: 300, z: 0 });
  ok(driveOf(s).taxi.fee === taxiFee(s, 0, 0, 300, 0), `${phase}: and down again when they come closer (€${driveOf(s).taxi.fee})`);
}
{
  // boardTaxi took €20: the ride is paid for, the drop no longer moves and nothing more is charged
  const s = booked("riding", 1.5);
  s.stats.money = 80;
  drive(s, { a: "moveTaxiDrop", x: 2500, z: 40 });
  ok(driveOf(s).taxi.dest.x === 500 && driveOf(s).taxi.fee === 20 && s.stats.money === 80, "riding (paid): the drop and the fare stay");
}
{
  // a re-priced fare you cannot pay: the driver declines at the door, nothing is taken
  const s = booked("waiting", 1);
  s.stats.money = 15;
  drive(s, { a: "moveTaxiDrop", x: 2500, z: 40 });
  driveOf(s).taxi.x = 0;
  s.player.mode = "walk";
  drive(s, { a: "boardTaxi" });
  ok(driveOf(s).taxi.phase === "waiting" && s.stats.money === 15, `too dear now (€${driveOf(s).taxi.fee} with €15): not boarded, nothing charged`);
  ok(/declined/.test(lastToast(s)), `the driver says so: "${lastToast(s)}"`);
}
{
  const s = booked("riding", 2.5);
  drive(s, { a: "moveTaxiDrop", x: 800, z: 40 });
  ok(driveOf(s).taxi.dest.x === 500, "after the fade the drop is fixed");
}
{
  const s = booked("coming", 0, { arrive: true });
  drive(s, { a: "moveTaxiDrop", x: 800, z: 40 });
  ok(driveOf(s).taxi.dest.x === 500, "the joining player's arrival taxi is left alone");
}
{
  const s = newState(0, 0, 1);
  drive(s, { a: "moveTaxiDrop", x: 800, z: 40 });
  ok(driveOf(s).taxi === null, "no taxi: nothing happens");
}
ok(!taxiDropOpen({ phase: "leaving", t: 0 }), "a leaving taxi takes no new drop");

// ---- they left
{
  const s = booked("coming", 3);
  drive(s, { a: "taxiTargetGone", who: "Aino" });
  ok(driveOf(s).taxi.phase === "leaving" && s.stats.money === 100, "before boarding: the taxi drives off, nothing paid");
  ok(/Aino left\. Taxi cancelled, no charge/.test(lastToast(s)), `one line says so: "${lastToast(s)}"`);
}
{
  const s = booked("waiting", 20);
  drive(s, { a: "taxiTargetGone", who: "Aino" });
  ok(driveOf(s).taxi.phase === "leaving" && s.stats.money === 100, "waiting at the kerb: the taxi drives off, nothing paid");
}
{
  // boardTaxi took the fare: €100 - €20
  const s = booked("riding", 1, { fee: 20 });
  s.stats.money = 80;
  drive(s, { a: "taxiTargetGone", who: "Aino" });
  ok(s.stats.money === 100 && driveOf(s).taxi.fee === 0, "in the ride's first seconds: the fare comes back");
  ok(driveOf(s).taxi.phase === "riding" && driveOf(s).taxi.dest.x === 500, "and the ride goes on to where they were");
  drive(s, { a: "taxiTargetGone", who: "Aino" });
  ok(s.stats.money === 100, "a second notice refunds nothing more");
}
{
  const s = booked("riding", 3, { fee: 20 });
  s.stats.money = 80;
  drive(s, { a: "taxiTargetGone", who: "Aino" });
  ok(s.stats.money === 80, "after the fade (already there): no refund");
}
{
  const s = booked("riding", 1, { arrive: true, fee: 0 });
  drive(s, { a: "taxiTargetGone", who: "Aino" });
  ok(driveOf(s).taxi.phase === "riding" && s.stats.money === 100, "the arrival taxi is not cancelled");
}

// ---- "meet me here" pings (worker/room.ts): the message is unchanged, so old and new clients send the same thing
{
  // WireState: [x, y, z, yaw, mode, speed, intox, flags, steer, veh, vcol, interior] (cm)
  const st = (x, z, interior = "") => [x, 0, z, 0, 0, 0, 0, 0, 0, 0, 0, interior];
  const door = [120_000, -40_000];
  ok(pingInRange(st(100_000, -40_000), null, 100_500, -40_000), "outdoors: a ping a few metres away goes out");
  ok(!pingInRange(st(100_000, -40_000), null, 100_000 + PING_RANGE_CM + 100, -40_000), "outdoors: one further than PING_RANGE_CM does not");
  // inside, the state is in the interior's own small coordinates; the client pings its venue's door
  ok(pingInRange(st(300, 150, "bar12:main"), door, 120_300, -40_000), "inside: a ping at the door you came in by goes out");
  ok(!pingInRange(st(300, 150, "bar12:main"), door, 400_000, 300_000), "inside: a ping anywhere else on the map does not (it used to)");
  // joined or reloaded indoors: the server has no door for them, so inside it checks as it did before (only the map bounds)
  ok(pingInRange(st(300, 150, "bar12:main"), null, 120_300, -40_000), "inside, not seen outdoors on this connection: a ping at the door goes out");
  ok(pingInRange(st(300, 150, "bar12:main"), undefined, 120_300, -40_000), "the same with no outdoor position stored at all (an older attachment)");
  ok(!pingInRange(st(100_000, -40_000), null, 300_000, -40_000), "outdoors with no stored position: still only near the state");
  ok(!pingInRange(st(100_000, -40_000), door, 300_000, -40_000), "outdoors, a stored door does not widen the range");
  ok(!pingInRange(null, door, 120_300, -40_000), "no state yet: no ping");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

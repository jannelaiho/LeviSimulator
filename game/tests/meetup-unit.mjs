// Node unit checks for the sim side of a taxi booked to another player (src/sim/vehicle.ts "moveTaxiDrop" and
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { newState } from "./src/sim/state.ts"; export { tickDrive, applyDriveCommand, driveOf, taxiDropOpen, taxiFee } from "./src/sim/vehicle.ts"; export { pingInRange, PING_RANGE_CM } from "./src/net/protocol.ts";`,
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
const { newState, tickDrive, applyDriveCommand, driveOf, taxiDropOpen, taxiFee, pingInRange, PING_RANGE_CM } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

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
  const s = booked("riding", 1.5);
  s.stats.money = 80;
  drive(s, { a: "moveTaxiDrop", x: 2500, z: 40 });
  ok(driveOf(s).taxi.dest.x === 500 && driveOf(s).taxi.fee === 20 && s.stats.money === 80, "riding (paid): the drop and the fare stay");
}
{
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

{
  // a world nothing can pass through: the arrival taxi must not grind on, it drops the player at the spot
  const s = newState(0, 0, 1);
  const d = driveOf(s);
  d.seeded = true;
  const w = {
    collide: (p) => (Math.hypot(p.x - 100, p.z) > 12 ? true : false),
    heightAt: () => 0,
    isOnRoad: () => false,
    pisteAt: () => null,
    features: { spawns: [] },
  };
  d.taxi = { phase: "riding", arrive: true, x: 100, z: 60, yaw: Math.PI, speed: 11, t: 0, dest: { name: "Aino", x: 100, z: 0 }, fee: 0 };
  s.player.mode = "drive";
  s.player.x = 100;
  s.player.z = 60;
  let t = 0;
  while (s.player.mode === "drive" && t < 20) {
    tickDrive(s, { forward: 0, right: 0 }, w, 1 / 30);
    t += 1 / 30;
  }
  ok(s.player.mode === "walk" && t < 6, `the arrival taxi boxed in on every side lets the player out after ${t.toFixed(1)} s`);
  ok(Math.hypot(s.player.x - 100, s.player.z) < 15, "and puts them next to where they were going");
}

{
  // WireState: [x, y, z, yaw, mode, speed, intox, flags, steer, veh, vcol, interior] (cm)
  const st = (x, z, interior = "") => [x, 0, z, 0, 0, 0, 0, 0, 0, 0, 0, interior];
  const door = [120_000, -40_000];
  ok(pingInRange(st(100_000, -40_000), null, 100_500, -40_000), "outdoors: a ping a few metres away goes out");
  ok(!pingInRange(st(100_000, -40_000), null, 100_000 + PING_RANGE_CM + 100, -40_000), "outdoors: one further than PING_RANGE_CM does not");
  ok(pingInRange(st(300, 150, "bar12:main"), door, 120_300, -40_000), "inside: a ping at the door you came in by goes out");
  ok(!pingInRange(st(300, 150, "bar12:main"), door, 400_000, 300_000), "inside: a ping anywhere else on the map does not (it used to)");
  ok(pingInRange(st(300, 150, "bar12:main"), null, 120_300, -40_000), "inside, not seen outdoors on this connection: a ping at the door goes out");
  ok(pingInRange(st(300, 150, "bar12:main"), undefined, 120_300, -40_000), "the same with no outdoor position stored at all (an older attachment)");
  ok(!pingInRange(st(100_000, -40_000), null, 300_000, -40_000), "outdoors with no stored position: still only near the state");
  ok(!pingInRange(st(100_000, -40_000), door, 300_000, -40_000), "outdoors, a stored door does not widen the range");
  ok(!pingInRange(null, door, 120_300, -40_000), "no state yet: no ping");
}

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

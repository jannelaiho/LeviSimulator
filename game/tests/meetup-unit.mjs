// Node unit checks for the sim side of a taxi booked to another player (src/sim/vehicle.ts "moveTaxiDrop" and
// "taxiTargetGone"): the drop follows them until the ride fades out, and their leaving cancels or refunds.
//   node tests/meetup-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { newState } from "./src/sim/state.ts"; export { applyDriveCommand, driveOf, taxiDropOpen } from "./src/sim/vehicle.ts";`,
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
const { newState, applyDriveCommand, driveOf, taxiDropOpen } = M;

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

// ---- the drop follows
for (const [phase, t] of [
  ["coming", 3],
  ["waiting", 10],
  ["riding", 1.5],
]) {
  const s = booked(phase, t);
  drive(s, { a: "moveTaxiDrop", x: 800, z: 40 });
  const d = driveOf(s).taxi.dest;
  ok(d.x === 800 && d.z === 40, `${phase} at ${t} s: the drop moves to where they went`);
  ok(driveOf(s).taxi.fee === 20, `${phase}: the booked fare stays as offered`);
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

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

import { build } from "./helpers/build.mjs";
import { installBrowserStubs } from "./helpers/browser.mjs";
import { bundleWorld } from "./helpers/world.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/frozencar/rules.ts"; export { stripEmoji } from "./src/ui/theme.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const R = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const cars = [
  { id: 1, kind: "car", x: 10, z: 0 },
  { id: 2, kind: "pickup", x: 100, z: 0 },
  { id: 3, kind: "kicksled", x: 120, z: 0 },
  { id: 4, kind: "van", x: 900, z: 0 },
  { id: 5, kind: "car", x: 0, z: -200 },
];
ok(R.pickStalled(cars, 0, 0, 0)?.id === 2, "r=0 takes the first car in range (too near and too far are skipped)");
ok(R.pickStalled(cars, 0, 0, 0.99)?.id === 5, "r near 1 takes the last car in range");
ok(R.pickStalled(cars, 0, 0, 0.5, new Set([2, 5])) === null, "nothing left once the others are done");
ok(
  R.pickStalled(
    cars.filter((c) => c.kind === "kicksled"),
    0,
    0,
    0.5,
  ) === null,
  "a kick sled never stalls",
);
ok(R.pickStalled([], 0, 0, 0.5) === null, "no cars, no stall");
ok(R.cablesReach(cars[1], 100 + R.CABLE_REACH - 1, 0) && !R.cablesReach(cars[1], 100 + R.CABLE_REACH + 1, 0), "cables reach only so far");
ok(R.thanks(true, 0) > R.thanks(false, 0), "a jump-start pays more than a push");
ok(R.thanks(true, 0.99) >= 30 && R.thanks(false, 0.99) <= 40, "the thank-you stays in a small range");
ok(!R.carClaimed(true, true, false, 0.5), "a woken, untouched car is still the stalled one");
ok(R.carClaimed(true, true, true, 0), "a car you got into is taken");
ok(R.carClaimed(true, true, false, R.MOVED + 1), "a car shoved away is taken");
ok(R.carClaimed(true, false, false, 0) && !R.carClaimed(false, false, false, 0), "listed with no vehicle left is taken; not listed is not");
ok(R.gaugeCell(0) === 0 && R.gaugeCell(R.SWEEP / 2 - 0.001) === R.CELLS - 1 && R.gaugeCell(R.SWEEP) === 0, "the gauge sweeps out and back");
ok(R.gaugeCell(R.SWEEP / 4) === (R.CELLS - 1) / 2, "the gauge passes the middle cell a quarter-sweep in");
ok(
  R.clampAt(0) === "spark" && R.clampAt(R.CELLS - 1) === "spark" && R.clampAt(4) === "bolt" && R.clampAt(3) === "slip",
  "ends spark, middle is the bolt, between slips",
);
ok(R.jumpPay(0, 0) === R.thanks(true, 0) + R.CLEAN_BONUS, "a clean hookup earns the bonus");
ok(R.jumpPay(0, 2) === R.thanks(true, 0) - 2 * R.SPARK_COST, "each spark costs");
ok(R.jumpPay(0, 99) === R.MIN_PAY, "pay never drops below the floor");
ok(R.gaugeText(4).includes("[★]") && R.gaugeText(0).startsWith("[✗]"), "gauge text marks the live cell");
ok(
  Array.from({ length: R.CELLS }, (_, i) => R.gaugeText(i)).every((t) => R.stripEmoji(t) === t),
  "the prompt line's emoji filter leaves the gauge whole",
);

installBrowserStubs();
const G = await bundleWorld(`
export { FrozenCar } from "./src/frozencar/frozencar.late.feature.ts";
export { newState } from "./src/sim/state.ts";
export { applyDriveCommand, driveOf } from "./src/sim/vehicle.ts";
`);
{
  const away = new Set();
  const said = [];
  const stalled = { id: 7, kind: "car", x: 100, z: 0, yaw: 0, color: "#ffffff" };
  const encounter = () => {
    const fc = new G.FrozenCar({
      cars: () => [stalled],
      away: (id) => away.has(id),
      say: (t) => said.push(t),
      target: () => {},
      pay: () => {},
      height: () => 0,
      free: () => true,
      move: () => {},
    });
    const s = G.newState();
    G.driveOf(s).seeded = true;
    Object.assign(s.player, { x: 50, z: 0, mode: "walk" });
    fc.force(s);
    fc.update(1, s, false);
    return { fc, s };
  };
  const a = encounter();
  ok(a.fc.car === stalled, "the tourist keeps asking while the car stands there");
  away.add(7);
  a.fc.update(1, a.s, false);
  ok(!a.fc.car && !said.length, "the encounter ends without a word once a friend has driven the car off");
  a.fc.dispose();
  away.clear();
  const b = encounter();
  G.applyDriveCommand(
    b.s,
    { a: "wakeProp", propId: 7, kind: "car", x: 100, z: 0, yaw: Math.PI, color: "#ffffff" },
    { heightAt: () => 0, features: { spawns: [], lakes: [] } },
  );
  b.fc.update(1, b.s, false);
  ok(G.driveOf(b.s).taken.includes(7) && b.fc.car === stalled, "a car that my game merely put up as a vehicle is still the tourist's");
  b.fc.dispose();
}
process.exit(bad ? 1 : 0);

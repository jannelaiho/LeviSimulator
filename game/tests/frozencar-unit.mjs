// Node unit checks for the frozen car's rules: which parked car stalls, the cable reach and the thank-you.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/frozencar/rules.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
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
ok(!R.carClaimed(true, { entered: false, movedM: 0.5 }), "a woken, untouched car is still the stalled one");
ok(R.carClaimed(true, { entered: true, movedM: 0 }), "a car you got into is taken");
ok(R.carClaimed(true, { entered: false, movedM: R.MOVED + 1 }), "a car shoved away is taken");
ok(R.carClaimed(true, null) && !R.carClaimed(false, null), "listed with no vehicle left is taken; not listed is not");
process.exit(bad ? 1 : 0);

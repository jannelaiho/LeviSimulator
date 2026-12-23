import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { aiTaxiOnWire, F, PK, releaseParked, validParked, validState } from "./src/net/protocol.ts";`,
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

let failed = 0;
function ok(value, what) {
  console.log(`${value ? "PASS" : "FAIL"} ${what}`);
  if (!value) failed++;
}

const taken = [42, 12300, -4500, 2345, 80, 123456, -20, 10, M.PK.moving | M.PK.taken | M.PK.flip];
const released = M.releaseParked(taken);
ok(taken[8] === (M.PK.moving | M.PK.taken | M.PK.flip), "releasing a parked pose does not mutate the received message");
ok(released[8] === (M.PK.moving | M.PK.flip), "the departed driver's taken claim is the only cleared bit");
ok(
  released.slice(0, 8).every((n, i) => n === taken[i]),
  "the car's position, damage and rollover survive the release",
);
ok(!!M.validParked(released), "released cars remain valid on the existing parked-car wire message");

const oldPose = [42, 12300, -4500, 2345, 80, 123456, -20, 10, M.PK.moving | M.PK.flip];
ok(
  M.releaseParked(oldPose).every((n, i) => n === oldPose[i]),
  "an older claim-free parked pose passes through unchanged",
);

const state = [0, 0, 0, 0, 5, 0, 0, M.F.taxiRide, 0, 3, 0x111214, ""];
ok(M.validState(state)?.[7] === M.F.taxiRide, "new receivers retain the AI-taxi marker on the existing flags field");
ok(M.aiTaxiOnWire("taxi", M.F.taxiRide), "a marked taxi is not offered as another player's ride");
ok(!M.aiTaxiOnWire("snowmobile", M.F.taxiRide), "the shared ski/snowmobile bit does not mark a snowmobile as a taxi");
ok(!M.aiTaxiOnWire("taxi", 0), "an old driver taxi remains a possible shared ride");
const oldState = M.validState([...state.slice(0, 7), 0, ...state.slice(8)]);
ok(oldState?.[7] === 0 && oldState?.[9] === 3, "old sender states still describe a visible taxi without the marker");

console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);

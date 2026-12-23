import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/whiteout/rules.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const d = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);

const doors = [
  [0, 100],
  [0, 400],
  [0, -220],
  [300, 0],
  [0, 1200],
];
const sh = M.pickShelters(doors, [0, 0]);
ok(sh && d(sh.near, [0, 0]) === 100, "the near shelter is the closest door");
ok(sh && sh.far && d(sh.far, [0, 0]) >= 200 && d(sh.far, [0, 0]) <= sh.warm * 3, "the far shelter is clearly farther but reachable in time");
ok(sh && sh.far && d(sh.far, [0, 0]) < 1200, "a door too far to reach in time is never offered");
ok(
  M.pickShelters(
    [
      [0, 100],
      [0, 130],
    ],
    [0, 0],
  ).far === null,
  "doors close together give no choice",
);
ok(M.pickShelters([], [0, 0]) === null, "no doors give no shelter");
ok(sh && sh.warm > M.warmFor(0), "a longer first leg gives more warmth time");
const spots = [
  [0, 20],
  [0, 150],
  [0, 700],
];
ok(M.pickSpot(spots, [[0, 0]], 0.1)[1] === 150, "the family is placed 90 to 260 m from the nearest door");

const truth = [100, 100];
ok(d(M.estimate(truth, [95, 95], 0.3), truth) === 0, "close to the family the beacon is exact");
let far = 0;
let mid = 0;
for (let i = 0; i < 20; i++) {
  far += d(M.estimate(truth, [400, 100], i / 20), truth);
  mid += d(M.estimate(truth, [160, 100], i / 20), truth);
}
ok(far / 20 > mid / 20 && mid / 20 > 0, "the estimate error shrinks as you close in");

const at = { x: 0, z: 0 };
M.follow(50, 0, at, 1);
ok(Math.abs(at.x - M.FOLLOW_MPS) < 1e-9, "the family follows at their own pace, not instantly");
const stay = { x: 40, z: 0 };
for (let i = 0; i < 5; i++) M.follow(50, 0, stay, 1);
ok(Math.abs(stay.x - (50 - M.FOLLOW_M)) < 1e-6, "they stop close behind you");
ok(M.lostThem(0, 0, 31, 0) && !M.lostThem(0, 0, 25, 0), "outrunning them by over 30 m loses them");

ok(M.arrived(3, 0, 2, 0, [0, 0]) && !M.arrived(3, 0, 40, 0, [0, 0]), "arrival needs the family at the door too");
ok(M.pay(320, 100, 100) > M.pay(100, 100, 100), "the far shelter pays more");
ok(M.pay(100, 100, 100) > M.pay(100, 0, 100), "a warmer family tips more");
ok(M.pay(100, 0, 100) >= M.BASE_PAY, "payout never drops below the base");
ok(M.ramp(0, true, 100) === 1 && M.ramp(1, false, 100) === 0 && M.ramp(0, true, M.RAMP_S / 2) === 0.5, "the whiteout ramps in and out");
ok(
  M.compass([0, 0], [0, -10]) === "north" && M.compass([0, 0], [10, 0]) === "east" && M.compass([0, 0], [0, 10]) === "south",
  "compass names follow the world axes",
);
process.exit(bad ? 1 : 0);

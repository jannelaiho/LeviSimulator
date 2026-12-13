// Node unit checks for bear bait: when a hung bait sends its bear, when it rots, and the carry cap.
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./src/bait/rules.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { baitStep, canCarryMore, BAIT_MAX, BAIT_LIFE_S, COME_RANGE, ARRIVE_S, START_DIST, MAX_START_FROM_PLAYER } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const spot = (o) => ({ x: 0, z: 0, age: 0, due: 90, sent: false, ...o });

ok(baitStep(spot({ age: 10 }), 50, false) === "wait", "a fresh bait waits");
ok(baitStep(spot({ age: 90 }), 50, false) === "send", "a bear is sent when due");
ok(baitStep(spot({ age: 90 }), COME_RANGE + 1, false) === "wait", "nobody near: no bear is wasted");
ok(baitStep(spot({ age: 90 }), 50, true) === "wait", "a bear already out: wait");
ok(baitStep(spot({ age: 200, sent: true }), 50, false) === "wait", "only one bear per bait");
ok(baitStep(spot({ age: BAIT_LIFE_S }), 50, true) === "expire", "uneaten bait rots away");
ok(ARRIVE_S[1] < BAIT_LIFE_S, "the arrival window ends before the bait rots");
ok(COME_RANGE + START_DIST[1] < MAX_START_FROM_PLAYER, "a sent bear never starts beyond the despawn range");
ok(canCarryMore(BAIT_MAX - 1) && !canCarryMore(BAIT_MAX), "carry cap");
process.exit(bad ? 1 : 0);

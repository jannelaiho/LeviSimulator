// Node unit checks for the fallen tree (src/fallentree): shared sawing total only ever rises, a press needs a gap, the
// thanks goes only to someone who really helped, and the road blockers span the trunk.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { TreeJob } from "./src/fallentree/job.ts"; export * from "./src/fallentree/rules.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const R = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { TreeJob, WORK, PRESS_GAP, HELPED, merge, trunkDistance, trunkEnds, blockers, fee, REACH, TRUNK } = R;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const j = new TreeJob(600);
ok(j.press(10), "first press counts");
ok(!j.press(10 + PRESS_GAP / 2), "a press too soon is ignored");
ok(j.press(10 + PRESS_GAP + 0.01) && j.work === 2 && j.mine === 2, "a spaced press counts");
ok(j.receive(600, 9) && j.work === 9 && j.mine === 2, "a friend's higher total raises the room's total, not my presses");
ok(!j.receive(600, 4) && j.work === 9, "a lower total changes nothing");
ok(!j.receive(601, 15) && j.work === 9, "a message for another tree is ignored");
ok(!j.receive(600, Number.NaN), "NaN is ignored");
ok(merge(3, 1e9) === WORK, "totals are capped at the work needed");
ok(!j.due() && !j.cleared, "not cleared yet");
j.receive(600, WORK);
ok(j.cleared && j.progress === 1, "friends can clear it");
ok(!j.due(), "two presses are not enough to be thanked");
ok(!j.press(100), "a cleared tree cannot be sawn");

const k = new TreeJob(700);
let t = 0;
for (let i = 0; i < HELPED; i++) k.press((t += 1));
k.receive(700, WORK);
ok(k.due(), "enough presses and the road clear earns the thanks");
k.paid = true;
ok(!k.due(), "paid once");

// sending: a press is reported, throttled, and a cleared tree is repeated for latecomers
const m = new TreeJob(800);
ok(m.outgoing(1) === -1, "nothing to say at first");
m.press(1);
ok(m.outgoing(0.016) === 1, "a press is reported");
m.press(2);
ok(m.outgoing(0.1) === -1, "but not again within the gap");
ok(m.outgoing(1) === 2, "the latest total goes out after it");
const c = new TreeJob(900);
for (let i = 0; i < WORK; i++) c.press(i);
c.outgoing(1);
ok(c.outgoing(5) === -1 && c.outgoing(20) === WORK, "a cleared tree is repeated every so often");

// geometry
const [ax, az, bx, bz] = trunkEnds(100, 50, 1, 0);
ok(Math.abs(ax - 100) < 1e-9 && Math.abs(Math.hypot(bx - ax, bz - az) - TRUNK) < 1e-9, "the trunk crosses the road at right angles, TRUNK long");
ok(trunkDistance(100, 50, ax, az, bx, bz) < 1e-9 && trunkDistance(100 + REACH + 1, 50, ax, az, bx, bz) > REACH, "distance to the trunk");
ok(trunkDistance(100, 50 + TRUNK + 1, ax, az, bx, bz) > REACH, "beyond the trunk's end is out of reach");
const pts = [];
blockers(100, 50, 1, 0, pts);
ok(pts.length === 14 && pts.every((v) => Number.isFinite(v)), "blockers come in x, z pairs");
let gap = 0;
for (let i = 2; i < pts.length; i += 2) gap = Math.max(gap, Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]));
ok(gap <= 2 * 1.8, "blockers are close enough for a lane to hit one");
ok(
  [0, 0.3, 0.99].every((r) => fee(r) >= 25 && fee(r) <= 40),
  "the thanks is a few tens of euros",
);

process.exit(bad ? 1 : 0);

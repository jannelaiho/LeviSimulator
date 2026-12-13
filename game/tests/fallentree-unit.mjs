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
const glue = await build({
  stdin: {
    contents: `export { FallenTree } from "./src/fallentree/fallentree.feature.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  mainFields: ["module", "main"],
  write: false,
  logLevel: "silent",
});
const R = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);
const { TreeJob, WORK, PRESS_GAP, HELPED, trunkDistance, trunkEnds, blockers, fee, REACH, TRUNK } = R;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const j = new TreeJob(600);
ok(j.press(10), "first press counts");
ok(!j.press(10 + PRESS_GAP / 2), "a press too soon is ignored");
ok(j.press(10 + PRESS_GAP + 0.01) && j.work === 2 && j.mine === 2, "a spaced press counts");
ok(j.receive(7, 600, 5) && j.work === 7 && j.mine === 2, "a friend's presses add to mine");
ok(!j.receive(7, 600, 3) && j.work === 7, "a friend's lower count changes nothing");
ok(j.receive(8, 600, 4) && j.work === 11, "a second friend adds again");
ok(!j.receive(9, 601, 15) && j.work === 11, "a message for another tree is ignored");
ok(!j.receive(9, 600, Number.NaN), "NaN is ignored");
ok(j.receive(9, 600, 1e9) && j.work === WORK, "the total is capped at the work needed");
ok(j.cleared && j.progress === 1, "friends can clear it");
ok(!j.due(), "two presses are not enough to be thanked");
ok(!j.press(100), "a cleared tree cannot be sawn");

// more hands are faster: players pressing at the same moment add up, wherever they are
const race = (n) => {
  const jobs = Array.from({ length: n }, () => new TreeJob(5));
  let t = 0;
  while (!jobs[0].cleared && t < 100) {
    t += PRESS_GAP + 0.01;
    jobs.forEach((x) => x.press(t));
    jobs.forEach((x, i) => {
      const m = x.outgoing(1);
      if (m >= 0) jobs.forEach((y, k) => k !== i && y.receive(i + 1, 5, m));
    });
  }
  return t;
};
ok(race(2) < race(1) && race(4) < race(2), "two players clear it faster than one, four faster than two");

const k = new TreeJob(700);
let t = 0;
for (let i = 0; i < HELPED; i++) k.press((t += 1));
ok(!k.due(), "three presses alone do not clear it");
k.receive(3, 700, WORK);
ok(k.due(), "enough presses and the road clear earns the thanks");
k.paid = true;
ok(!k.due(), "paid once");
const idle = new TreeJob(701);
idle.receive(3, 701, WORK);
ok(idle.cleared && !idle.due(), "a bystander is not paid");

// sending: a press is reported, throttled, retried when refused, and repeated for latecomers; hearing is not echoed
const m = new TreeJob(800);
ok(m.outgoing(1) === -1, "nothing to say at first");
m.press(1);
ok(m.outgoing(0.016) === 1, "a press is reported");
m.press(2);
ok(m.outgoing(0.1) === -1, "but not again within the gap");
ok(m.outgoing(1) === 2, "the latest count goes out after it");
ok(m.outgoing(1) === -1, "and is not sent again at once");
m.unsent();
ok(m.outgoing(0.016) === -1, "but not on the very next frame");
ok(m.outgoing(1) === 2, "a refused send is tried again a little later");
ok(m.outgoing(5) === -1 && m.outgoing(20) === 2, "my count is repeated every so often");
const q = new TreeJob(900);
q.receive(4, 900, 3);
ok(q.outgoing(1) === -1 && q.outgoing(60) === -1, "what I hear is never echoed or repeated");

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

// the glue: blocks the road while the tree lies there, frees it, pays once
{
  const G = await import(`data:text/javascript;base64,${Buffer.from(glue.outputFiles[0].text).toString("base64")}`);
  const mk = () => {
    const rec = { fixed: [], sent: [], paid: [], said: 0, ok: true };
    const scene = { add() {}, remove() {} };
    const tree = new G.FallenTree({
      scene,
      height: () => 0,
      tangent: () => [1, 0],
      fixed: rec.fixed,
      send: (m, id) => (rec.sent.push([id, m]), rec.ok),
      say: () => rec.said++,
      pay: (e) => rec.paid.push(e),
    });
    return { tree, rec };
  };
  const h = { id: "2:tree:0", kind: "tree", x: 100, z: 50, start: 600, end: 780 };
  const { tree, rec } = mk();
  tree.update(1, null, 590);
  ok(rec.fixed.length === 0 && !tree.job, "no tree, no block");
  tree.update(1, h, 610);
  ok(rec.fixed.length === 14 && tree.job.id === 600, "a live tree blocks the road");
  tree.receive(5, "prog", [600, 20]);
  ok(rec.fixed.length === 0 && tree.job.cleared, "friends clearing it frees the road");
  tree.update(1, h, 611);
  ok(rec.paid.length === 0, "a bystander is not paid");
  tree.update(1, null, 781);
  ok(!tree.job && rec.fixed.length === 0, "the event's end removes it");
  const b = mk();
  b.tree.update(1, h, 610);
  b.tree.receive(5, "nope", [600, 20]);
  b.tree.receive(5, "prog", [600]);
  ok(!b.tree.job.cleared, "other ops and short data are ignored");
  for (let i = 0; i < 3; i++) b.tree.job.press(i);
  b.tree.receive(5, "prog", [600, 20]);
  b.tree.update(1, h, 612);
  b.tree.update(1, h, 613);
  ok(b.rec.paid.length === 1, "a helper is paid exactly once");
  const c = mk();
  c.rec.ok = false;
  c.tree.update(1, h, 610);
  c.tree.job.press(1);
  c.tree.update(1, h, 611);
  c.rec.ok = true;
  c.tree.update(0.1, h, 611.1);
  ok(c.rec.sent.length === 2 && c.rec.sent[1][1] === 1, "a count the relay refused is sent again");
}

process.exit(bad ? 1 : 0);

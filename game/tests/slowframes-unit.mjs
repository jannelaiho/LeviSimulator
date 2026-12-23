import assert from "node:assert/strict";
import { traceFrame, traceText } from "./e2e/helpers/moveTrace.mjs";
import { onProfileClock, slowFrames, withoutMark } from "./e2e/helpers/slowFrames.mjs";

const node = (id, functionName, children = []) => ({ id, callFrame: { functionName, url: id > 3 ? "http://x/app.js" : "", lineNumber: id }, children });
const nodes = [
  node(1, "(root)", [2, 3, 4, 8, 9]),
  node(2, "(idle)"),
  node(3, "(garbage collector)"),
  node(4, "frame", [5, 6]),
  node(5, "walk"),
  node(6, "openMap", [7]),
  node(7, "paint"),
  node(8, "markProfileClock", [10]),
  node(9, "onTimer"),
  node(10, "now"),
];
// [function, ms] one after another, from the moment 1,000,000 µs
const profileOf = (list) => {
  const profile = { nodes, startTime: 1_000_000, samples: [], timeDeltas: [] };
  let before = 0;
  for (const [id, ms] of list) {
    profile.samples.push(id);
    profile.timeDeltas.push(before * 1000);
    before = ms;
  }
  profile.endTime = profile.startTime + list.reduce((t, [, ms]) => t + ms, 0) * 1000;
  return profile;
};

// the page's clock says 500 where the profile's says 1,010,000 µs; frames of 16, 60, 16, 30 and 16 ms begin 20 ms later
const profile = profileOf([
  [2, 10],
  [8, 5],
  [10, 15],
  [5, 10],
  [2, 6],
  [5, 12],
  [7, 40],
  [3, 8],
  [5, 10],
  [2, 6],
  [5, 10],
  [9, 20],
  [5, 10],
  [2, 6],
  [5, 30],
]);
const starts = onProfileClock(profile, 500, [520, 536, 596, 612, 642, 658, 900]);
assert.deepEqual(starts, [1_030_000, 1_046_000, 1_106_000, 1_122_000, 1_152_000, 1_168_000]);
assert.equal(starts.length, 6, "a frame after the end of the profile is left out");
assert.deepEqual(withoutMark(profile).samples.slice(0, 4), [2, 1, 1, 5], "the mark and what it called are nobody's time");
assert.throws(() => onProfileClock(profileOf([[5, 1]]), 0, [1]), /does not show the mark/);

const slow = slowFrames({ profile, starts, drew: starts.map(() => true), top: 2 });
assert.equal(slow.frames, 5, "what comes after the last start is no whole frame");
assert.equal(slow.medianMs, 10, "waiting is no script time");
assert.deepEqual([slow.over25, slow.over50], [2, 1]);
assert.deepEqual(
  slow.slowest.map(({ frame, atSec, ms, gcMs }) => ({ frame, atSec, ms, gcMs })),
  [
    { frame: 1, atSec: 0.02, ms: 60, gcMs: 8 },
    { frame: 3, atSec: 0.09, ms: 30, gcMs: 0 },
  ],
);
assert.deepEqual(
  slow.slowest[0].functions,
  [
    { fn: "frame app.js:5", ms: 52, usualMs: 10 },
    { fn: "openMap app.js:7", ms: 40, usualMs: 0 },
    { fn: "paint app.js:8", ms: 40, usualMs: 0 },
    { fn: "(garbage collector)", ms: 8, usualMs: 0 },
    { fn: "walk app.js:6", ms: 12, usualMs: 10 },
  ],
  "most above its usual time first, each with what it called",
);
assert.equal(slow.slowest[1].functions[0].fn, "onTimer app.js:10", "a timer between two frames counts");
assert.throws(() => slowFrames({ profile, starts: [1], drew: [true], top: 1 }), /no whole frame/);

{
  // only every third frame is drawn, as under the open map; the first of the others stalls
  const some = profileOf([
    [8, 20],
    [5, 10],
    [7, 30],
    [2, 10],
    [5, 14],
    [2, 20],
    [5, 12],
  ]);
  const at = onProfileClock(some, 0, [20, 30, 60, 70, 84, 94, 104, 115]);
  const { frames, drawn, medianMs, over25, slowest } = slowFrames({
    profile: some,
    starts: at,
    drew: [false, true, false, false, true, false, false, true],
    top: 2,
  });
  assert.deepEqual({ frames, drawn, medianMs, over25 }, { frames: 7, drawn: 3, medianMs: 12, over25: 1 }, "idle frames are not the usual ones, nor added up");
  assert.deepEqual(slowest[0].functions[0], { fn: "openMap app.js:7", ms: 30, usualMs: 0 }, "a stall between two drawn frames counts");
  assert.deepEqual(
    slowest[1].functions,
    [
      { fn: "frame app.js:5", ms: 14, usualMs: 12 },
      { fn: "walk app.js:6", ms: 14, usualMs: 12 },
    ],
    "drawing is no news",
  );
  assert.throws(() => slowFrames({ profile: some, starts: at, drew: at.map(() => false), top: 1 }), /drew no frame/);
}
console.log("PASS slow frames are found in a profile, with the functions that made them slow");

const image = { width: 1, data: new Float32Array([1, 2, 3, 4, 50, 50, 50, 50]) };
const npcs = {
  batch: { body: { n: 1, bones: { value: { image } } } },
  collisionBodies: [
    { x: 1, y: 2, z: 3, yaw: 0.5 },
    { x: 4, y: 5, z: 6, yaw: 1, honkT: 0 },
    { x: 7, y: 8, z: 9, yaw: 2, kind: "deer" },
  ],
};
const traced = traceFrame({ npcs });
const bodies = [
  ["person", 1, 2, 3, 0.5],
  ["car", 4, 5, 6, 1],
  ["deer", 7, 8, 9, 2],
];
assert.deepEqual(traced, { drawn: 1, bones: 10, bodies }, "only the bones drawn in this frame count");
assert.deepEqual(JSON.parse(traceText([traced, traced])), [traced, traced]);
assert.equal(traceText([traced, traced]).split("\n").length, 5, "a line for each frame");
console.log("PASS a trace holds everybody's place and the bones that were drawn");

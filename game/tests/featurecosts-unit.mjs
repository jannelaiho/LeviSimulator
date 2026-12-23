import assert from "node:assert/strict";
import { Session } from "node:inspector/promises";
import { build } from "./helpers/build.mjs";
import { countDraws, featureCosts, watchHooks } from "./e2e/helpers/featureCosts.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/features/host.ts"; export { defineFeature } from "./src/features/context.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { FeatureHost, defineFeature } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

{
  const nativeSet = Map.prototype.set;
  watchHooks(globalThis);
  const seen = [];
  const busy = (ms) => {
    const end = performance.now() + ms;
    while (performance.now() < end);
  };
  const quick = defineFeature("quick", { after: [], mount: (ctx) => void ctx.onFrame("late", (info) => seen.push(info)) });
  const slow = defineFeature("slow", {
    after: [],
    mount: (ctx) => {
      ctx.onFrame("late", () => busy(40));
      ctx.onTick("stepped", () => busy(20));
    },
  });
  const host = new FeatureHost([quick, slow], {});
  host.start();
  const renderer = {
    drawn: 0,
    render(scene) {
      this.drawn += scene;
      busy(20);
    },
  };
  assert.equal(__nameHooks(renderer), 3, "every hook of the real host is found");
  assert.equal(__nameHooks(renderer), 3, "a second stop finds them again");
  assert.equal(Map.prototype.set, nativeSet, "the profile runs without the watcher");

  const session = new Session();
  session.connect();
  await session.post("Profiler.enable");
  await session.post("Profiler.start");
  const info = { dt: 1 };
  for (let i = 0; i < 3; i++) {
    host.tick("stepped", info);
    host.frame("late", info);
    renderer.render(2);
  }
  const { profile } = await session.post("Profiler.stop");

  let kept;
  const painter = {
    render() {
      for (let i = 0; i < 200; i++) kept = [i, { i }];
    },
  };
  __nameHooks(painter);
  const compose = () => painter.render();
  for (let i = 0; i < 20_000; i++) compose();
  await session.post("Profiler.start");
  const everything = { samplingInterval: 2048, includeObjectsCollectedByMajorGC: true, includeObjectsCollectedByMinorGC: true };
  await session.post("HeapProfiler.startSampling", everything);
  for (let i = 0; i < 2000; i++) compose();
  const heap = (await session.post("HeapProfiler.stopSampling")).profile.head;
  const { profile: painting } = await session.post("Profiler.stop");
  session.disconnect();
  assert.ok(kept);
  const bytes = featureCosts({ profile: painting, heap, frames: 1 });
  assert.ok(bytes.drawing.kbPerFrame > 0.9 * bytes.all.kbPerFrame, "the drawing keeps its bytes once the engine has optimised its caller");

  assert.deepEqual(seen, [info, info, info], "a named hook still gets the frame");
  assert.equal(renderer.drawn, 6, "the renderer still draws, as itself");
  const costs = featureCosts({ profile, frames: 3 });
  assert.equal(costs.features[0].feature, "slow", "a real profile shows a hook by its feature");
  assert.match(costs.features[0].phases, /^late [\d.]+, stepped [\d.]+$/, "both of its phases, the dearest first");
  assert.ok(costs.drawing.msPerFrame > 0, "and the drawing by its name");
}

const node = (id, functionName, children = [], extra = {}) => ({
  id,
  callFrame: { functionName, url: "http://x/app.js", lineNumber: id, columnNumber: 0 },
  children,
  ...extra,
});
const profile = {
  startTime: 0,
  endTime: 100_000,
  nodes: [
    node(1, "(root)", [2, 9, 10]),
    node(2, "frame", [3, 6, 7]),
    node(3, "run", [4, 5]),
    node(4, "hook of bus:late"),
    node(5, "hook of bus:sky", [11]),
    node(6, "villagers", [12]),
    node(7, "compose", [8]),
    node(8, "drawing by three.js", [13]),
    node(9, "(idle)"),
    node(10, "(garbage collector)"),
    node(11, "path"),
    node(12, "walk"),
    node(13, "project"),
  ],
  // the first sample comes long after the start, as it does in Chromium
  samples: [4, 11, 12, 13, 7, 2, 10, 9, 9],
  timeDeltas: [60_000, 4000, 6000, 8000, 3000, 1000, 2000, 1000, 15_000],
};
{
  const heap = {
    ...node(1, "(root)"),
    selfSize: 0,
    children: [
      {
        ...node(2, "frame"),
        selfSize: 1024,
        children: [
          { ...node(6, "villagers"), selfSize: 4096, children: [] },
          { ...node(4, "hook of bus:late"), selfSize: 0, children: [{ ...node(11, "path"), selfSize: 2048, children: [] }] },
        ],
      },
    ],
  };
  const c = featureCosts({ profile, heap, frames: 2 });
  assert.deepEqual(c.features, [{ feature: "bus", msPerFrame: 5, kbPerFrame: 1, phases: "sky 3, late 2" }]);
  assert.equal(c.drawing.msPerFrame, 1.5, "what the drawing calls is the drawing's");
  assert.deepEqual(
    c.topOthers.map((o) => [o.fn, o.msPerFrame, o.kbPerFrame]),
    [
      ["villagers app.js:7:1", 4, 2],
      ["frame app.js:3:1", 1, 0.5],
      ["compose app.js:8:1", 0.5, 0],
    ],
    "the rest is told by what the frame loop calls",
  );
  assert.equal(c.garbageMsPerFrame, 0.5);
  assert.equal(c.inFeatures.msPerFrame + c.drawing.msPerFrame + c.others.msPerFrame, c.all.msPerFrame, "the parts make the whole");
  assert.equal(c.all.msPerFrame, 12, "waiting is nobody's cost, nor is the time before the first sample");
  assert.equal(featureCosts({ profile, frames: 2, top: 1 }).topOthers.length, 1);
}
{
  const mirror = {
    startTime: 0,
    endTime: 6000,
    nodes: [
      node(1, "(root)", [2]),
      node(2, "frame", [3, 6]),
      node(3, "hook of mirror:late", [4, 5]),
      node(4, "drawing by three.js"),
      node(5, "tell", [7]),
      node(6, "tell"),
      node(7, "hook of listener:late"),
    ],
    samples: [4, 5, 7, 6],
    timeDeltas: [0, 1000, 1000, 1000],
  };
  const c = featureCosts({ profile: mirror, frames: 1 });
  assert.deepEqual(c.features, [{ feature: "mirror", msPerFrame: 3, phases: "late 3" }], "what a hook draws or sets off is its own cost");
  assert.equal(c.drawing.msPerFrame, 0);
  assert.equal(c.others.msPerFrame, 3);
}
{
  const at = (columnNumber, functionName, id, children) => ({ id, children, callFrame: { functionName, url: "app.js", lineNumber: 0, columnNumber } });
  const minified = {
    startTime: 0,
    endTime: 3000,
    nodes: [at(0, "(root)", 1, [2, 4]), at(5, "e", 2, [3]), at(9, "hook of bus:late", 3), at(70, "e", 4, [5]), at(90, "t", 5)],
    samples: [3, 5, 4],
    timeDeltas: [0, 1000, 1000],
  };
  const { topOthers } = featureCosts({ profile: minified, frames: 1 });
  assert.deepEqual(topOthers, [{ fn: "e app.js:1:71", msPerFrame: 2 }], "one-letter names on one line stay apart");
}

{
  const scene = {};
  const lamp = { name: "lamp", parent: { name: "", parent: { name: "village", parent: scene } } };
  const bare = { name: "", type: "Mesh", material: { type: "MeshBasicMaterial" }, parent: scene };
  const info = { render: { calls: 0 } };
  const renderBufferDirect = (_camera, _scene, geometry) => {
    info.render.calls += geometry.calls;
  };
  const renderer = { info, renderBufferDirect };
  const rig = { yaw: 1, snap() {} };
  const once = { calls: 1 };
  const gfx = {
    render() {
      info.render.calls = 0;
      renderer.renderBufferDirect(null, null, once, null, lamp);
      renderer.renderBufferDirect(null, scene, once, null, lamp);
      if (rig.yaw === 1) renderer.renderBufferDirect(null, scene, { calls: 2 }, null, bare);
      renderer.renderBufferDirect(null, scene, { calls: 0 }, null, bare);
    },
  };
  const { render } = gfx;
  // the game holds itself to every second frame
  const run = async (n) => {
    for (; n > 0; n -= 2) gfx.render();
  };
  assert.deepEqual(await countDraws({ renderer, scene, rig }, gfx, { directions: 4, frames: 4, run }), {
    picture: 1.5,
    shadow: 1,
    groups: [
      { group: "village/lamp", picture: 1, shadow: 1, most: 2 },
      { group: "(no name) Mesh MeshBasicMaterial", picture: 0.5, shadow: 0, most: 2 },
    ],
  });
  assert.equal(rig.yaw, 1, "the camera looks where it did");
  assert.equal(renderer.renderBufferDirect, renderBufferDirect);
  assert.equal(gfx.render, render);
  await assert.rejects(countDraws({ renderer, scene, rig }, gfx, { directions: 4, frames: 4, run: async () => {} }), /drew no frame/);
}
console.log("PASS costs per feature");

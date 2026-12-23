// A sound branch that nobody hears must leave the audio graph, and be back in it before it sounds again.
import { fileURLToPath } from "node:url";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { DEFAULT_SETTINGS, Engine, Fader, Smooth, Valve } from "./src/audio/engine.ts";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { DEFAULT_SETTINGS, Engine, Fader, Smooth, Valve } = await import(
  `data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`
);

let bad = 0;
const ok = (c, m) => {
  if (!c) bad++;
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
};

function branch() {
  const ctx = { currentTime: 1 };
  const node = {
    context: ctx,
    plugged: 0,
    target: 0,
    writes: 0,
    gain: {
      setTargetAtTime: (v) => {
        node.target = v;
        node.writes++;
      },
      cancelScheduledValues() {},
      setValueAtTime: (v) => (node.target = v),
    },
    connect: () => node.plugged++,
    disconnect: () => node.plugged--,
  };
  return { ctx, node };
}
const frames = (ctx, seconds, fn) => {
  for (let t = 0; t < seconds; t += 1 / 60) {
    ctx.currentTime += 1 / 60;
    fn();
  }
};

{
  const { ctx, node } = branch();
  const f = new Fader({ ctx, resting: false }, node, {}, 0.1);
  frames(ctx, 1, () => f.set(0));
  ok(node.plugged === 0, "a loop that has never sounded is not in the graph");
  frames(ctx, 1, () => f.set(0.5));
  ok(node.plugged === 1 && node.target === 0.5, "it is plugged in once when it sounds");
  frames(ctx, 0.5, () => f.set(0));
  ok(node.plugged === 1 && node.target === 0, "it stays in while it fades out");
  frames(ctx, 0.3, () => f.set(0.5));
  frames(ctx, 0.9, () => f.set(0));
  ok(node.plugged === 1, "a sound that comes back starts the wait again");
  frames(ctx, 0.5, () => f.set(0));
  ok(node.plugged === 0, "it leaves the graph once it has faded");
  f.set(0.3);
  ok(node.plugged === 1 && node.target === 0.3, "and is back at once");
  f.set(0.001);
  f.set(0);
  ok(node.target === 0, "a very quiet sound is still turned down to nothing");
}

for (const timed of [false, true]) {
  const { ctx, node } = branch();
  const e = { ctx, resting: false };
  const f = new Fader(e, node, {}, 0.1, timed);
  f.set(0.5);
  e.resting = true;
  frames(ctx, 3, () => f.set(0.5));
  ok(node.plugged === (timed ? 1 : 0), timed ? "timed notes stay in the graph while the sound is off" : "a loop leaves the graph while the sound is off");
  e.resting = false;
  f.set(0.5);
  ok(node.plugged === 1, "and sounds again when the sound is on");
}

{
  const { ctx, node } = branch();
  const v = new Valve(node, {}, 3);
  v.flow(true);
  frames(ctx, 2.9, () => v.flow(false));
  ok(node.plugged === 1, "a valve waits for its linger time");
  frames(ctx, 0.3, () => v.flow(false));
  ok(node.plugged === 0, "and then shuts");
}

{
  const { ctx, node } = branch();
  const e = { ctx, resting: false };
  const f = new Fader(e, node, {}, 0.1);
  const shape = branch().node;
  const s = new Smooth(ctx, shape.gain, 0.1, f);
  let v = 1;
  const frame = () => {
    f.set(++v);
    s.set(v);
  };
  frames(ctx, 1, frame);
  ok(shape.writes > 50, "a plugged branch follows its values");
  e.resting = true;
  frames(ctx, 2, frame);
  const [level, colour] = [node.writes, shape.writes];
  frames(ctx, 60, frame);
  ok(node.writes === level && shape.writes === colour, "nothing piles up in a branch while the sound is off");
  e.resting = false;
  frame();
  ok(node.target === v && shape.target === v, "and both are right in the first frame after");
}

{
  const param = () => ({ value: 0, setTargetAtTime() {}, setValueAtTime() {}, cancelScheduledValues() {} });
  const made = [];
  const node = (kind) => {
    const n = { kind, outs: new Set(), start() {} };
    for (const k of ["gain", "frequency", "Q", "pan", "delayTime", "threshold", "knee", "ratio", "attack", "release"]) n[k] = param();
    n.context = ctx;
    n.connect = (to) => (n.outs.add(to), to);
    n.disconnect = (to) => n.outs.delete(to);
    made.push(n);
    return n;
  };
  const ctx = new Proxy(
    { currentTime: 0, sampleRate: 100, destination: {}, createBuffer: (_n, len) => ({ getChannelData: () => new Float32Array(len) }) },
    { get: (o, k) => o[k] ?? (String(k).startsWith("create") ? () => node(k) : undefined) },
  );
  const e = new Engine(ctx, { ...DEFAULT_SETTINGS });
  const set = (s) => {
    e.settings = { ...DEFAULT_SETTINGS, ...s };
    e.applySettings();
  };
  const run = (seconds) => frames(ctx, seconds, () => e.setDuck(1));
  run(1);
  ok(!e.resting && e.reverbIn.outs.size === 1, "the engine and its reverb are awake");
  for (const off of [{ muted: true }, { master: 0 }]) {
    set(off);
    run(2);
    ok(!e.resting, "the engine stays awake while the sound fades out");
    run(3);
    ok(e.resting && e.reverbIn.outs.size === 0, `it rests with ${JSON.stringify(off)}`);
    e.setSpace("room");
    set({});
    run(0.1);
    ok(!e.resting && e.reverbIn.outs.size === 1, "and is awake again when the sound is on");
  }
  const echoes = () => made.filter((n) => n.kind === "createConvolver").length;
  let left = 1;
  while (!e.prepareEcho()) left++;
  ok(echoes() === 4 && left <= 4, "the echo of every room size is made ahead, one at a time");
  const [heard] = [...e.convIn.outs];
  e.setSpace("hall");
  e.setSpace("out");
  e.setSpace("room");
  ok(echoes() === 4, "a door makes no new echo");
  ok(e.convIn.outs.size === 1 && e.convIn.outs.has(heard) && heard.outs.has(e.pre), "and back in the same kind of room the same one is heard");
}

console.log(bad ? `FAILED ${bad}` : "PASSED");
process.exit(bad ? 1 : 0);

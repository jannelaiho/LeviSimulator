// A sound branch that nobody hears must leave the audio graph, and be back in it before it sounds again.
import { fileURLToPath } from "node:url";
import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export { Fader, Valve } from "./src/audio/engine.ts";`,
    resolveDir: fileURLToPath(new URL("..", import.meta.url)),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { Fader, Valve } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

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
    gain: { setTargetAtTime: (v) => (node.target = v) },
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

console.log(bad ? `FAILED ${bad}` : "PASSED");
process.exit(bad ? 1 : 0);

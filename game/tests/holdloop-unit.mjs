import { build } from "./helpers/build.mjs";

const out = await build({ entryPoints: [new URL("../src/ui/holdLoop.ts", import.meta.url).pathname], format: "esm", write: false });
const { runTimedHold } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

/** Frames of `step` ms until the hold is let go, with `at(frame)` changing what the hold sees. */
function hold({ label = "Brush off the snow", long = true, taken = true, step = 50, at = () => {} } = {}) {
  const world = { label, interrupted: false };
  let t = 0;
  let frames = 0;
  let released = null;
  let next = null;
  runTimedHold(
    { label, long, currentLabel: () => world.label, taken, interrupted: () => world.interrupted, release: () => (released = { frames, ms: t }) },
    (cb) => (next = cb),
    () => t,
  );
  while (!released && frames < 100000) {
    t += step;
    at(++frames, world);
    next();
  }
  return released;
}

const talk = hold({ label: "Talk", long: false, step: 50 });
ok(talk.frames === 3 && talk.ms === 150, `a short hold ends at the third frame (${talk.frames})`);
const fast = hold({ label: "Talk", long: false, step: 10 });
ok(fast.ms === 110 && fast.frames === 11, `and not before 100 ms have passed (${fast.ms} ms)`);
const slow = hold({ label: "Talk", long: false, step: 400 });
ok(slow.frames === 3, `three frames even when one is longer than 100 ms (${slow.frames})`);
ok(hold({ at: (n, w) => n === 40 && (w.label = "Take the snowman") }).frames === 40, "brushing goes on until the label changes");
ok(hold({ label: "Dig out the car", at: (n, w) => n === 20 && (w.interrupted = true) }).frames === 20, "the stick or a second touch ends it");
ok(hold({ taken: false }).frames === 3, "a refused press lets go at once");
ok(hold().ms === 12000, "it ends after 12 s");

console.log(bad ? `${bad} FAILED` : "all passed");
process.exit(bad ? 1 : 0);

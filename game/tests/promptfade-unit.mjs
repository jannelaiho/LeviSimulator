// Node unit checks for the desktop bottom prompt: contextual actions take one strip and standing reminders take
// another, never a line full of competing key groups.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { PromptFade, SHOW_S, FIRST_S } from "./src/player/promptFade.ts";`,
    resolveDir: process.cwd(),
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
});
const storage = new Map();
globalThis.localStorage = {
  getItem: (key) => storage.get(key) ?? null,
  setItem: (key, value) => storage.set(key, value),
};
const { PromptFade, SHOW_S } = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let failed = 0;
const ok = (cond, msg) => {
  console.log((cond ? "PASS " : "FAIL ") + msg);
  if (!cond) failed++;
};

{
  const fade = new PromptFade();
  const e = "<b>E</b>: Scoop a snowball · <b>Hold E</b>: Roll a snowball";
  const q = "<b>Q</b>: Skis on · <b>Hold Q</b>: Plant the skis";
  const prompt = fade.compose(
    [
      { id: "snowball", html: e, standing: true, ambient: true },
      { id: "skis", html: q, standing: true },
    ],
    100,
    2,
  );
  ok(prompt === e, `an ambient E action keeps Q off the same strip (${prompt})`);
  const parts = [
    { id: "snowball", html: e, standing: true, ambient: true },
    { id: "skis", html: q, standing: true },
  ];
  let fallback = "";
  for (let now = 100.1; now <= 100 + SHOW_S + 0.1; now += 0.05) fallback = fade.compose(parts, now, 2);
  ok(fallback === q, `the next standing reminder takes over after E fades (${fallback})`);
}

{
  const fade = new PromptFade();
  const contextual = "<b>E</b>: Enter the hotel";
  const prompt = fade.compose(
    [
      { id: "door", html: contextual, standing: false },
      { id: "skis", html: "<b>Q</b>: Skis on", standing: true },
    ],
    100,
  );
  ok(prompt === contextual, `a contextual target suppresses standing reminders (${prompt})`);
}

{
  const fade = new PromptFade();
  const prompt = fade.compose(
    [
      { id: "door", html: "<b>E</b>: Enter the hotel", standing: false },
      { id: "fight", html: "<b>F</b>: Punch · <b>G</b>: Shove", standing: false },
    ],
    100,
  );
  ok(prompt === "<b>E</b>: Enter the hotel", `the first contextual action keeps the strip focused (${prompt})`);
}

{
  const fade = new PromptFade();
  const lie = [{ id: "join:aurora-lie", html: "<b>E</b>: Lie down", standing: true, ambient: true }];
  let t = 100;
  const run = (secs, still) => {
    let last = "";
    for (const end = t + secs; t < end; t += 0.05) last = fade.compose(lie, t, still);
    return last;
  };
  ok(run(0.1, 0) !== "", "an idle option shows when it first comes up");
  ok(run(SHOW_S + 0.5, 0) === "", "then it fades while you move");
  ok(run(0.2, 2) !== "", "stopping brings it back while it is still new");
  run(SHOW_S + 0.5, 0);
  run(3, 0);
  t += 5;
  ok(run(0.2, 0) === "", "after a couple of showings it does not come back on its own");
  ok(run(0.2, 2) === "", "nor every time you stop walking");
}

{
  const fade = new PromptFade();
  const lie = [{ id: "join:aurora-lie", html: "<b>E</b>: Lie down", standing: true, ambient: true }];
  let t = 100;
  const run = (secs, still) => {
    let last = "";
    for (const end = t + secs; t < end; t += 0.05) last = fade.compose(lie, t, still);
    return last;
  };
  run(0.5, 0);
  run(SHOW_S + 0.5, 2);
  run(1, 0);
  ok(run(0.2, 2) !== "", "stopping while it first shows does not use up the next showing");
}

console.log(failed ? "SOME FAILED" : "ALL OK");
process.exit(failed ? 1 : 0);

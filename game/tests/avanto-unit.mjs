// Node unit checks for the avanto dare (src/avanto): the rivals' limits are fixed per RNG state and in range, the
// last rival is the one to beat, the prompt counts who is still in, and the "avantoWin" act pays out once inside.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export { startDare, rivalsIn, lastRival, wins, darePrompt, MAX_STAY, RIVALS } from "./src/avanto/dare.ts";`,
      `export { newState } from "./src/sim/state.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const a = M.startDare(12345, 0, 0);
const b = M.startDare(12345, 0, 0);
ok(JSON.stringify(a.limits) === JSON.stringify(b.limits), "one seed gives one dare");
ok(a.limits.length === M.RIVALS.length && a.limits.every((l) => l >= 9 && l <= 36), "every rival lasts 9 to 36 s");
ok(M.startDare(1, 0, 0).limits[0] !== M.startDare(2, 0, 0).limits[0], "another seed gives another dare");
ok(M.rivalsIn(a) === 3, "all three are in at the start");
const last = M.lastRival(a);
ok(
  a.limits.every((l) => l <= last.at),
  "the last rival is the longest stayer",
);
ok(!M.wins(a, last.at) && M.wins(a, last.at + 0.1), "you win only by outlasting the last rival");
ok(M.wins(a, M.MAX_STAY), "the cold cut-off beats every rival");
a.t = last.at + 1;
ok(M.rivalsIn(a) === 0 && /last one in/.test(M.darePrompt(a)), "the prompt says you are the last one in");
a.t = 0;
ok(/3 Finns still in/.test(M.darePrompt(a)) && /Climb out/.test(M.darePrompt(a)), "the prompt counts the Finns and offers E");

const st = M.newState(0, 0, 7);
st.stats.money = 10;
M.applyCommand(st, { type: "act", action: "avantoWin" }, null);
ok(st.stats.money === 10, "the win pays nothing outside the sauna");
st.player.mode = "inside";
st.stats.warmth = 80;
M.applyCommand(st, { type: "act", action: "avantoWin" }, null);
ok(st.stats.money === 30 && st.stats.warmth === 65, "the win pays €20 and chills you a little more");

console.log(bad ? `${bad} avanto checks failed` : "avanto checks passed");
process.exit(bad ? 1 : 0);

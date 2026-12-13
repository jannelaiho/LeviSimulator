// Node unit checks for the avanto dare (src/avanto): the rivals' limits are fixed per RNG state and in range, the
// last rival is the one to beat, the prompt counts who is still in, breathing on the cue keeps the cold back, and the "avantoWin" act pays out once inside.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: [
      `export * from "./src/avanto/dare.ts";`,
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
ok(a.limits.length === M.RIVALS.length && a.limits.every((l) => l >= 10 && l <= 60), "every rival lasts 10 to 60 s");
ok(M.startDare(1, 0, 0).limits[0] !== M.startDare(2, 0, 0).limits[0], "another seed gives another dare");
ok(M.rivalsIn(a) === 3, "all three are in at the start");
const last = M.lastRival(a);
ok(
  a.limits.every((l) => l <= last.at),
  "the last rival is the longest stayer",
);
ok(!M.wins(a, last.at) && M.wins(a, last.at + 0.1), "you win only by outlasting the last rival");
a.t = last.at + 1;
ok(M.rivalsIn(a) === 0 && /last one in/.test(M.darePrompt(a, 0)), "the prompt says you are the last one in");
a.t = 0;
ok(/3 Finns still in/.test(M.darePrompt(a, 0)) && /Climb out/.test(M.darePrompt(a, 0)), "the prompt counts the Finns and offers E");
ok(/Breathe out/.test(M.darePrompt(a, M.CUE_STEPS)) && /Breathe in/.test(M.darePrompt(a, 2)), "the prompt shows the breath cue");
ok(!/<b>E<\/b>|Space/.test(M.darePrompt(a, M.CUE_STEPS, true)), "on touch the prompt leaves the keys to the pad buttons");

// a player who breathes out on every cue, one who never breathes, and one who mashes Space
const DT = 1 / 60;
function play(style) {
  const d = M.startDare(777, 0, 0);
  let lastTap = -9;
  for (let i = 0; i < 60 * 200; i++) {
    if (style === "calm" && M.inWindow(d) && d.t >= d.beat - 0.1) M.breathe(d);
    if (style === "mash" && d.t - lastTap > 0.5) {
      lastTap = d.t;
      M.breathe(d);
    }
    if (M.stepDare(d, DT)) return d;
  }
  return d;
}
const calm = play("calm"),
  idle = play("idle"),
  mash = play("mash");
ok(calm.cold >= 1 && idle.cold >= 1 && mash.cold >= 1, "the cold forces everyone out in the end");
ok(calm.t > 60 && calm.t <= M.COLD_CALM + 1, `a calm breather lasts over a minute (${calm.t.toFixed(1)} s)`);
ok(calm.t > M.RIVAL_MIN + M.RIVAL_SPAN, "a calm breather outlasts the longest possible rival");
ok(idle.t < 30, `not breathing panics you out quickly (${idle.t.toFixed(1)} s)`);
ok(mash.t < 32 && mash.t < calm.t - 25, `mashing Space is no better than panic (${mash.t.toFixed(1)} s)`);
ok(idle.misses > 3 && calm.misses === 0, "missed breaths are counted, good ones are not");

const g = M.startDare(5, 0, 0);
ok(M.breathe(g) === "panic" && g.calm < M.CALM_START, "breathing out before the cue is a panicked gasp");
const g2 = M.startDare(5, 0, 0);
while (!M.inWindow(g2)) M.stepDare(g2, DT);
ok(M.cueStep(g2) === M.CUE_STEPS, "the cue says breathe out in the window");
ok(M.breathe(g2) === "good" && g2.calm > M.CALM_START, "breathing out on the cue calms you");
ok(M.breathe(g2) === "panic", "a second breath on the same cue is a gasp");
ok(M.breathPeriod(1) < M.breathPeriod(0), "breaths come quicker as the cold rises");
ok(M.coldRate(0) > M.coldRate(1) * 3, "panic makes the cold rise over three times faster");
ok(M.shiver(M.startDare(1, 0, 0)) === 0 && M.shiver({ ...calm, cold: 1, calm: 0 }) === 1, "no shiver when warm, full shiver frozen and panicking");
const r1 = play("calm"),
  r2 = play("calm");
ok(r1.t === r2.t, "one seed and one rhythm give one result");

const st = M.newState(0, 0, 7);
st.stats.money = 10;
M.applyCommand(st, { type: "act", action: "avantoWin" }, null);
ok(st.stats.money === 10, "the win pays nothing outside the sauna");
st.player.mode = "inside";
M.applyCommand(st, { type: "act", action: "avantoWin" }, null);
ok(st.stats.money === 30, "the win pays €20");

console.log(bad ? `${bad} avanto checks failed` : "avanto checks passed");
process.exit(bad ? 1 : 0);

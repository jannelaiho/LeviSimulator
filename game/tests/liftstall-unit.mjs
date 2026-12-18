import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/liftStall/rules.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import(`data:text/javascript;base64,${Buffer.from(out.outputFiles[0].text).toString("base64")}`);

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(!M.stalls(1, 0), "day 1 never stalls");
ok(M.stalls(2, 0.1) && !M.stalls(2, 0.9), "later days stall by the roll");
ok(M.dayOf(0) === 1 && M.dayOf(1440) === 2, "days count from 1");
const at = M.stallAt(1000, 0);
ok(at >= 290 && M.stallAt(1000, 1) <= 660, "stall lands in the middle of the line");
ok(M.crossed(at + 1, at) && !M.crossed(at - 1, at) && !M.crossed(at + 20, at), "only riders passing the point are stopped");
ok(M.talk(60, 3) === 60 - M.CALM, "a paced word calms");
ok(M.talk(60, 0.5) === 60 + M.SPAM, "spamming makes it worse");
ok(M.talk(10, 3) === 0 && M.talk(98, 0.1) === 100, "panic stays within 0..100");
let p = M.START_PANIC;
let last = 0;
for (let t = 0; t < M.HOLD_S; t += 0.5) {
  p = Math.min(100, p + M.PANIC_PER_S * 0.5);
  if (t - last >= 5) {
    p = M.talk(p, 5);
    last = t;
  }
}
ok(p < 100, "talking every few seconds outlasts the stall");
ok(M.START_PANIC + M.PANIC_PER_S * M.HOLD_S >= 100, "doing nothing makes the rider bail");
ok(M.tip(10) > M.tip(50) && M.tip(50) > M.tip(90) && M.tip(90) > 0, "a calmer rider tips more");
ok(M.LINES.tip(70).includes("70"), "the tip line names the payout");

process.exit(bad ? 1 : 0);

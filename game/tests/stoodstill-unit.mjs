import { newStoodStill } from "../src/net/stoodStill.ts";

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

let now = 1000;
const stoodStill = newStoodStill(() => now);
const after = (ms) => {
  now += ms;
  return stoodStill();
};
ok(after(16) === 0 && after(900) === 0, "frames, also slow ones, are not a stop");
ok(after(20_000) === 20 && after(16) === 0, "a locked phone is told once, with its length");
ok(after(-60_000) === 0 && after(16) === 0, "a clock set back is not a stop");

if (bad) process.exit(1);
console.log("stoodstill-unit ok");

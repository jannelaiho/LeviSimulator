import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: [`export * from "./src/daily/cash.ts";`, `export * from "./src/social/give.ts";`, `export { newState } from "./src/sim/state.ts";`].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { DAILY_CASH, DAILY_CASH_STEP, DAILY_CASH_MAX, cashFor, cashDue, EUR_STEPS, giveables, newState } = M;

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

const s = newState(0, 0, 123);
ok(cashFor(0) === DAILY_CASH, "a fresh daily allowance has its base value");
ok(cashFor(2) === DAILY_CASH + DAILY_CASH_STEP * 2, "challenge streak increases the daily allowance");
ok(cashFor(100) === DAILY_CASH_MAX, "the daily allowance cannot exceed its maximum");
ok(cashDue(2, { top: 1, amt: 600, n: 2 }, null), "a new calendar day owes the allowance");
ok(!cashDue(1, { top: 1, amt: 600, n: 1 }, { top: 1, amt: 600, n: 1 }), "the character and device cannot collect twice");
ok(!cashDue(1, { top: 1, amt: 600, n: 1 }, null), "nor can a new character on the same device");
ok(!cashDue(1, { top: 0, amt: 600, n: 1 }, { top: 1, amt: 600, n: 1 }), "nor a character restored on another device");

s.stats.money = 100;
const items = giveables(s);
ok(EUR_STEPS.includes(100) && items.some((item) => item.kind === "eur" && item.n === 100), "a player with enough cash can offer a €100 transfer");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

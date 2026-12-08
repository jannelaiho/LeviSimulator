// Player robbery takes a small, capped share while keeping the original multiplayer wire ceiling.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { ROB_MAX, ROB_LOOT_MAX, ROB_LOOT_SHARE, robberyAmount } from "./src/net/protocol.ts";`,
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
const { ROB_MAX, ROB_LOOT_MAX, ROB_LOOT_SHARE, robberyAmount } = M;

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

ok(ROB_LOOT_SHARE === 0.1 && ROB_LOOT_MAX === 15, "player robberies take 10%, capped at €15");
ok(robberyAmount(0) === 0 && robberyAmount(-10) === 0, "an empty or negative wallet yields nothing");
ok(robberyAmount(9.99) === 0, "balances below €10 are protected");
ok(robberyAmount(10) === 1 && robberyAmount(19.99) === 1, "whole euros are taken, rounded down");
ok(robberyAmount(149.99) === 14 && robberyAmount(150) === 15, "the share controls ordinary wallets");
ok(robberyAmount(10_000) === 15, "large wallets stop at the per-robbery cap");
ok(robberyAmount(Number.NaN) === 0 && robberyAmount(Number.POSITIVE_INFINITY) === 0, "invalid balances yield nothing");
ok(ROB_MAX >= ROB_LOOT_MAX, "the new payout fits the unchanged robbery wire ceiling");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

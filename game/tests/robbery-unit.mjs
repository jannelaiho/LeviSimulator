// Player robbery takes a small, server-enforced share while old and new clients keep the same message shape.
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { ROB_MAX, ROB_LOOT_SHARE, robberyAmount, robberyWireAmount } from "./src/net/protocol.ts";`,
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
const { ROB_MAX, ROB_LOOT_SHARE, robberyAmount, robberyWireAmount } = M;

let bad = 0;
const ok = (condition, message) => {
  console.log(`${condition ? "PASS" : "FAIL"} ${message}`);
  if (!condition) bad++;
};

ok(ROB_LOOT_SHARE === 0.1 && ROB_MAX === 15, "player robberies take 10%, capped at €15");
ok(robberyAmount(0) === 0 && robberyAmount(-10) === 0, "an empty or negative wallet yields nothing");
ok(robberyAmount(9.99) === 0, "balances below €10 are protected");
ok(robberyAmount(10) === 1 && robberyAmount(19.99) === 1, "whole euros are taken, rounded down");
ok(robberyAmount(149.99) === 14 && robberyAmount(150) === 15, "the share controls ordinary wallets");
ok(robberyAmount(10_000) === 15, "large wallets stop at the per-robbery cap");
ok(robberyAmount(Number.NaN) === 0 && robberyAmount(Number.POSITIVE_INFINITY) === 0, "invalid balances yield nothing");
ok(robberyWireAmount(50) === 15, "the server caps an old client's €50 payout");
ok(robberyWireAmount(14.6) === 15 && robberyWireAmount(-4) === 0, "server payouts round and cannot become negative");
ok(robberyAmount(10_000) <= ROB_MAX, "the client payout fits the server's mixed-version cap");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

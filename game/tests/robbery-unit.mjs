// Player robbery takes a small, server-enforced share while old and new clients keep the same message shape.
import { build } from "esbuild";
import { readFileSync } from "node:fs";

const out = await build({
  stdin: {
    contents: `export { FX_LOOT, FX_ROBBERY, ROB_MAX, ROB_LOOT_SHARE, SERVER_FX, helloFx, robberyAmount, robberyWireAmount, supportsBalancedRobbery } from "./src/net/protocol.ts";`,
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
const { FX_LOOT, FX_ROBBERY, ROB_MAX, ROB_LOOT_SHARE, SERVER_FX, helloFx, robberyAmount, robberyWireAmount, supportsBalancedRobbery } = M;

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
ok((SERVER_FX & FX_ROBBERY) !== 0 && (helloFx(FX_LOOT | FX_ROBBERY) & FX_ROBBERY) !== 0, "new clients and servers announce balanced robbery");
ok((helloFx(FX_LOOT) & FX_ROBBERY) === 0, "an old client does not claim balanced robbery");
ok(supportsBalancedRobbery(FX_ROBBERY) && !supportsBalancedRobbery(FX_LOOT), "mixed-version robbery follows the capability");
const client = readFileSync(new URL("../src/net/client.ts", import.meta.url), "utf8");
const room = readFileSync(new URL("../worker/room.ts", import.meta.url), "utf8");
ok(/FX_LOOT \| FX_ROBBERY/.test(client), "the browser announces balanced robbery");
ok(/if \(!supportsBalancedRobbery\(target\.a\.fx!\)\) return/.test(room), "the server never asks an old victim for money");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

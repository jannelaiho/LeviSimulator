// Node unit checks for the feed's per-network limits (worker/feedLimits.ts): without FEED_DEBUG the Worker applies the
// production limits, unchanged; with FEED_DEBUG=1 (a local test worker) the network does not count.
//   node tests/feedlimits-unit.mjs     Ends with "ALL OK" (exit 0) or "SOME FAILED" (exit 1).
// The sources import without extensions, so they are bundled in memory with esbuild (a vite dependency).
import { build } from "esbuild";

const out = await build({
  stdin: { contents: `export * from "./worker/feedLimits.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const { netLimits, feedDebug } = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const same = (a, b) => JSON.stringify(a) === JSON.stringify(b);

// the production values, written out: a change to them has to change this test too
const LIVE = { ipMinGapMs: 10_000, ipPerHour: 40, countNet: true };
for (const [env, what] of [
  [{}, "no FEED_DEBUG var"],
  [{ FEED_DEBUG: undefined }, "FEED_DEBUG undefined"],
  [{ FEED_DEBUG: "" }, 'FEED_DEBUG ""'],
  [{ FEED_DEBUG: "0" }, 'FEED_DEBUG "0"'],
  [{ FEED_DEBUG: 1 }, "FEED_DEBUG the number 1 (vars are strings)"],
  [{ FEED_DEBUG: "true" }, 'FEED_DEBUG "true"'],
]) {
  ok(!feedDebug(env), `${what}: not a test worker (no debug fill)`);
  ok(same(netLimits(env), LIVE), `${what}: the production limits, 10 s between a network's posts, 40 an hour, the network counts for banners and tags`);
}
const dbg = netLimits({ FEED_DEBUG: "1" });
ok(feedDebug({ FEED_DEBUG: "1" }), 'FEED_DEBUG "1": a test worker');
ok(dbg.ipMinGapMs === 0 && dbg.ipPerHour === Number.POSITIVE_INFINITY && dbg.countNet === false, 'FEED_DEBUG "1": the network does not count');
ok(same(netLimits({}), LIVE), "asking with FEED_DEBUG on leaves the production limits as they were");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

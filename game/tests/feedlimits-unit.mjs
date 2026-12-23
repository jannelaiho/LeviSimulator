import { build } from "./helpers/build.mjs";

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

const LIVE = {
  ipMinGapMs: 10_000,
  ipPerHour: 40,
  ipPerDay: 60,
  ipCommentsPerHour: 120,
  ipCommentsPerDay: 300,
  ipCommentsPerPost: 40,
  ipReportsPerDay: 20,
  ipLikesPerPost: 10,
  ipActs: 30,
  countNet: true,
};
for (const [env, what] of [
  [{}, "no FEED_DEBUG var"],
  [{ FEED_DEBUG: undefined }, "FEED_DEBUG undefined"],
  [{ FEED_DEBUG: "" }, 'FEED_DEBUG ""'],
  [{ FEED_DEBUG: "0" }, 'FEED_DEBUG "0"'],
  [{ FEED_DEBUG: 1 }, "FEED_DEBUG the number 1 (vars are strings)"],
  [{ FEED_DEBUG: "true" }, 'FEED_DEBUG "true"'],
]) {
  ok(!feedDebug(env), `${what}: not a test worker (no debug fill)`);
  ok(
    same(netLimits(env), LIVE),
    `${what}: the production limits, 10 s between a network's posts, 40 an hour, 120 comments an hour, the network counts for banners and tags`,
  );
}
const dbg = netLimits({ FEED_DEBUG: "1" });
ok(feedDebug({ FEED_DEBUG: "1" }), 'FEED_DEBUG "1": a test worker');
ok(
  dbg.ipMinGapMs === 0 &&
    dbg.countNet === false &&
    Object.entries(dbg).every(([k, v]) => k === "ipMinGapMs" || k === "countNet" || v === Number.POSITIVE_INFINITY) &&
    same(Object.keys(dbg), Object.keys(LIVE)),
  'FEED_DEBUG "1": the network does not count',
);
ok(same(netLimits({}), LIVE), "asking with FEED_DEBUG on leaves the production limits as they were");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

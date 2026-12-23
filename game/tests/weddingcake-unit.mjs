import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/weddingCake/rules.ts";`,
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

const WALK = 3;
const RUN = 7.8;
const trip = (metres, runSecs, route = 1.3) => {
  const secs = runSecs + (metres * route - runSecs * RUN) / WALK;
  const cond = Math.max(0, 100 - runSecs * M.wobbleRate(RUN));
  return { secs, cond, eur: M.payout(cond, secs, metres, 0) };
};

ok(M.wobbleRate(WALK) === 0 && M.wobbleRate(RUN) > 0, "walking is safe for the cake and sprinting is not");
const walk = trip(150, 0);
const mixed = trip(150, 8);
const wreck = trip(150, 16, 1);
ok(walk.cond === 100 && walk.eur >= 50, `a careful walk delivers a perfect cake and pays (${walk.eur})`);
ok(mixed.eur > walk.eur, `a short burst of running pays more than walking (${mixed.eur} vs ${walk.eur})`);
ok(trip(150, 8, 1).eur > trip(150, 0, 1).eur, "it does on a straight route too");
ok(trip(400, 8).eur > trip(400, 0).eur && trip(250, 8).eur > trip(250, 0).eur, "and on long trips, where the shops really are");
ok(trip(150, 14).eur < mixed.eur, "running too much costs more than it gains");
ok(wreck.cond === 0, "sprinting the whole way ruins the cake");
ok(M.payout(0, 20, 150, 1) < mixed.eur, "a ruined cake pays less than any delivered one");
ok(M.payout(100, 10, 150, 0) <= M.BASE + M.COND_PAY + M.PUNCT_PAY, "the payout never exceeds its parts");
ok(M.payout(100, 1000, 150, 5) >= M.BASE / 2, "the payout has a floor");
ok(M.punctuality(0, 150) === 1 && M.punctuality(1000, 150) === 0, "punctuality is clamped between 0 and 1");
ok(M.grade(100) !== M.grade(60) && M.grade(60) !== M.grade(10), "the cake has three grades");
ok(M.LINES.done(60, 100).includes("60"), "the thank-you line names the payout");
ok(M.TAXI_HIT > 0 && M.TAXI_HIT < 100, "a taxi ride bumps the cake without ruining it");

process.exit(bad ? 1 : 0);

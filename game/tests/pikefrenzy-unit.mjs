import { build } from "esbuild";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: 'export * from "./src/pikefrenzy/rules.ts"; export * from "./src/pikefrenzy/sim.ts";',
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const R = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

// windows: a pure function of the clock, never on day 1, inside the 11:00-14:00 start span, a share of the days
let days = 0;
for (let d = 1; d <= 200; d++) {
  const start = (d - 1) * 1440;
  let first = -1;
  let last = -1;
  for (let m = 0; m < 1440; m++) {
    const w = R.windowAt(start + m);
    if (!w) continue;
    if (first < 0) first = m;
    last = m;
    if (w.day !== d) ok(false, `window day ${d}`);
  }
  if (first < 0) continue;
  days++;
  if (d < R.FIRST_DAY) ok(false, "no frenzy before FIRST_DAY");
  if (first < 9 * 60 || first >= 13 * 60 || last - first + 1 !== R.FRENZY_MIN) ok(false, `day ${d} window ${first}..${last}`);
}
ok(days > 50 && days < 130, `about ${R.DAY_ODDS * 100}% of days have a frenzy (${days} of 200)`);
ok(R.windowAt(0) === null && R.windowAt(1000) === null, "day 1 has none");

ok(R.giantKg(0) > 13.7 && R.giantKg(1) < 50, "the giant pike beats the lake record and fits the wire's grams");

let c = new R.Claims();
ok(c.land(3, 7, 0) && !c.decided(4) && c.decided(3), "a claim is pending");
ok(!c.settle(3, R.HOLD_S - 0.1) && c.settle(3, R.HOLD_S) && !c.settle(3, 99), "it settles once, after the hold");
ok(c.winnerOf(3) === -1 && !c.land(3, 7, 100), "I won it and cannot claim again");
c = new R.Claims();
c.land(3, 7, 0);
ok(!c.heard(3, 9, 7) && c.settle(3, 2), "a rival with a higher id loses to my pending claim");
c = new R.Claims();
c.land(3, 7, 0);
ok(c.heard(3, 5, 7) && !c.settle(3, 5) && c.winnerOf(3) === 5, "a rival with a lower id takes it");
c = new R.Claims();
ok(c.heard(3, 5, 7) && !c.land(3, 7, 1) && c.winnerOf(3) === 5, "a claim heard first stands and I cannot land it after");
ok(!c.heard(3, 6, 7) && c.heard(3, 4, 7) && c.winnerOf(3) === 4, "two rivals settle on the lower id");

c = new R.Claims();
c.land(3, 7, 0);
ok(!c.heard(3, 7, 7) && c.settle(3, 2), "my own echo from the relay changes nothing");
c = new R.Claims();
c.land(3, 7, 0);
c.rehold(3, 10);
ok(!c.settle(3, 11) && c.settle(3, 12), "a claim sent late holds from when it was sent");

c = new R.Claims();
c.land(3, 1, 0);
ok(c.heard(3, 4, 1, true) && !c.settle(3, 9) && c.winnerOf(3) === 4, "a newcomer's claim loses to a pike already paid out, even from a higher id");
ok(!c.heard(3, 4, 1, true) && c.decided(3), "the winner's reminders are news only once");
c = new R.Claims();
c.land(3, 7, 0);
c.settle(3, 2);
ok(c.won(3) && !c.heard(3, 1, 7, true) && c.won(3), "nobody's reminder takes back a prize already paid");
c = new R.Claims();
c.restore(3);
ok(c.won(3) && c.decided(3) && !c.land(3, 7, 0) && !c.won(4), "a winner who reloads cannot land it again that day");
c = new R.Claims();
c.heard(3, 5, 7);
ok(!c.won(3), "a friend's win is not mine");

const s = { stats: { money: 10, fun: 5 } };
R.applyPikeCommand(s, { type: "pike", kg: 16 });
ok(s.stats.money === 10 + R.PRIZE_EURO && s.stats.fun === 5 + R.PRIZE_FUN, "the prize is paid");

process.exit(bad ? 1 : 0);

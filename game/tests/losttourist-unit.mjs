import { build } from "./helpers/build.mjs";

const out = await build({
  stdin: {
    contents: `export * from "./src/lostTourist/rules.ts"; export { keepStarted } from "./src/events/done.ts";`,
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

const hotels = [
  [10, 0],
  [300, 0],
  [500, 0],
];
ok(M.pickFar(hotels, [0, 0], 0)[0] === 300, "the hotel is never the one next door");
ok(M.pickFar(hotels, [0, 0], 0.999)[0] === 500, "the pick spreads over the far hotels");
ok(M.pickFar([[5, 5]], [0, 0], 0.5)[0] === 5, "a lone near hotel is still picked");

ok(M.arrived(100, 0, 98, 0, 100, 0), "arriving together at the door counts");
ok(!M.arrived(100, 0, 60, 0, 100, 0), "arriving without the tourist does not");
ok(!M.arrived(50, 0, 100, 0, 100, 0), "the tourist at the door alone does not");

ok(!M.lostThem(0, 0, 10, 0) && M.lostThem(0, 0, M.LOSE_M + 1, 0), "the tourist is lost beyond the lose distance");

const at = { x: 0, z: 0 };
for (let i = 0; i < 100; i++) M.trail(50, 0, at, 0.1);
ok(Math.abs(at.x - (50 - M.TRAIL_M)) < 0.01 && at.z === 0, "the tourist settles just behind the player");
const far = { x: 0, z: 0 };
M.trail(1000, 0, far, 1);
ok(far.x === M.TOURIST_MPS, "the tourist walks no faster than a trot");

ok(M.tip(10, 200) === M.TIP, "a brisk walk earns the whole tip");
ok(M.tip(1e6, 200) === 0, "a very slow walk earns none");

const today = { id: "a", start: 100, end: 280 };
const other = { id: "b", start: 300, end: 480 };
ok(M.keepStarted(null, today, true, 281) === today, "an errand under way outlives its happening");
ok(M.keepStarted(null, today, false, 281) === null, "an errand nobody started ends with it");
ok(M.keepStarted(null, today, true, 280 + 180) === null, "it does not wait for ever");
ok(
  M.keepStarted(other, today, true, 310) === today && M.keepStarted(other, today, false, 310) === other,
  "the next one waits until the errand under way is over",
);
ok(M.keepStarted(null, today, true, 50) === null, "a clock set back drops it");

process.exit(bad ? 1 : 0);

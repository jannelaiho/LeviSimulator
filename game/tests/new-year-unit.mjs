import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export * from "./src/season/newYear.ts"; export { validQuest } from "./src/net/protocol.ts"; export { TIME_SCALE } from "./src/sim/timeScale.ts";`,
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
let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const inSeconds = (s) => M.signText(s * M.TIME_SCALE, 2027);

ok(Array.from({ length: 10 }, (_, i) => inSeconds(10 - i)).join(" ") === "10 9 8 7 6 5 4 3 2 1", "the last ten numbers are one real second apart");
ok(inSeconds(10.1) === "NEW YEAR IN 6 MIN" && M.signText(30, 2027) === "NEW YEAR IN 30 MIN", "before them the sign counts minutes of the game clock");
ok(M.signText(0, 2027) === "HYVÄÄ UUTTA VUOTTA 2027!" && M.signText(31, 2027) === "" && M.signText(-30, 2027) === "", "the greeting starts at midnight");

const square = [100, 200];
const sites = M.showSites(square, (along) => [square[0] + 600 * (1 - along), square[1]]);
ok(
  sites.main.every(([x, z]) => Math.hypot(x - square[0], z - square[1]) > 250),
  "every shell goes up far enough from the square to be seen without looking straight up",
);
ok(sites.main[0][1] * sites.main[1][1] !== 0 && Math.abs(sites.main[0][1] - sites.main[1][1]) > 100, "the two launch sites stand side by side");

const day = 5;
const seconds = M.midnightShow(day, sites)
  .filter((l) => !l.rocket)
  .map((l) => (l.t - day * 1440) / M.TIME_SCALE);
const finale = seconds.filter((t) => t >= M.FINALE_S);
ok(seconds[0] === 0 && seconds.at(-1) > M.SHOW_S - 1 && seconds.at(-1) <= M.SHOW_S, `the show lasts ${M.SHOW_S} real seconds`);
ok(finale.length / (M.SHOW_S - M.FINALE_S) > 3, "the finale fires more than three shells a real second");
ok(
  M.crowdSize(-M.SHOW_S * M.TIME_SCALE) === 30 && M.crowdSize(-90) === 0 && M.crowdSize(60) === 0 && M.crowdSize(0) === 30,
  "the crowd stays until the finale is over",
);

const old = M.validQuest("prog", "rocket", [-133700, -165450, 1, 7233721]);
const now = M.validQuest("prog", "rocket", [-133700, -165450, 1, 7233721, -157]);
ok(old.data.length === 4 && now.data[4] === -157, "a rocket is relayed with and without its direction");

if (bad) {
  console.error(`SOME FAILED (${bad})`);
  process.exit(1);
}

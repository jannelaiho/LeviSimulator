import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `export { newState } from "./src/sim/state.ts"; export { tickParty, partyOf } from "./src/sim/party.ts";`,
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

const contest = (yours, theirs, inside = true) => {
  const s = M.newState(0, 0, 7);
  Object.assign(s.player, { mode: inside ? "inside" : "walk", venueId: "bar" });
  s.stats.intox = yours;
  M.partyOf(s).contest = { t: 0.1, round: 3, opp: "Pertti", oppIntox: theirs, oppTol: 80, venue: "bar" };
  s.events.length = 0;
  M.tickParty(s, { features: { venues: [] }, venue: () => undefined }, 0.2);
  return { over: !M.partyOf(s).contest, said: s.events.find((e) => e.series === "contest") };
};
for (const [label, result, over, kind] of [
  ["a round", contest(0, 0), false, "drunk"],
  ["the win", contest(0, 100), true, "good"],
  ["the loss", contest(95, 0), true, "bad"],
  ["leaving", contest(0, 0, false), true, "bad"],
])
  ok(result.over === over && result.said?.kind === kind, `${label} is told in the contest's own series`);

console.log(bad ? `SOME FAILED (${bad})` : "ALL OK");
process.exit(bad ? 1 : 0);

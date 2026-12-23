import { build } from "./helpers/build.mjs";
import { loadFeature, mountFeature } from "./helpers/featureCtx.mjs";

const out = await build({
  stdin: { contents: `export * from "./src/bait/rules.ts";`, resolveDir: new URL("..", import.meta.url).pathname, loader: "ts" },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));
const { baitStep, canCarryMore, BAIT_MAX, BAIT_LIFE_S, COME_RANGE, ARRIVE_S, START_DIST, MAX_START_FROM_PLAYER } = M;

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};
const spot = (o) => ({ x: 0, z: 0, age: 0, due: 90, sent: false, ...o });

ok(baitStep(spot({ age: 10 }), 50, false) === "wait", "a fresh bait waits");
ok(baitStep(spot({ age: 90 }), 50, false) === "send", "a bear is sent when due");
ok(baitStep(spot({ age: 90 }), COME_RANGE + 1, false) === "wait", "nobody near: no bear is wasted");
ok(baitStep(spot({ age: 90 }), 50, true) === "wait", "a bear already out: wait");
ok(baitStep(spot({ age: 200, sent: true }), 50, false) === "wait", "only one bear per bait");
ok(baitStep(spot({ age: BAIT_LIFE_S }), 50, true) === "expire", "uneaten bait rots away");
ok(ARRIVE_S[1] < BAIT_LIFE_S, "the arrival window ends before the bait rots");
ok(COME_RANGE + START_DIST[1] < MAX_START_FROM_PLAYER, "a sent bear never starts beyond the despawn range");
ok(canCarryMore(BAIT_MAX - 1) && !canCarryMore(BAIT_MAX), "carry cap");

const { M: F } = await loadFeature(`export { default as bait } from "./src/bait/bait.feature.ts"; export { actionById } from "./src/player/actions.ts";`);
const lay = (spawns) => {
  const state = { time: 0, bait: 2, player: { x: 0, z: 0, mode: "walk" }, stats: { money: 0 } };
  const bear = { active: true, state: "wander" };
  const bears = { list: [], bait: null, activeCount: 0, okSpot: () => true, spawnAt: () => (spawns ? bear : null) };
  const game = mountFeature(F.bait, state, { own: { npcs: { bears } } });
  game.run(0.1);
  F.actionById("bait:hang").run(state, []);
  return { state, bears, ...game };
};
{
  const { state, run, debug } = lay(true);
  ok(!!debug.bait.spot && state.bait === 2, "a reload before the bear comes still finds the bait in the save");
  ok(F.actionById("bait:hang").label(state) === null, "a second bait cannot go out beside the first");
  run(ARRIVE_S[1] + 2);
  ok(debug.bait.spot?.sent && state.bait === 1, "the bait is used up when a bear comes for it");
  run(5);
  ok(state.bait === 1, "one bear costs one bait");
}
{
  const { state, run, debug, toasts } = lay(false);
  run(ARRIVE_S[1] + M.GIVE_UP_TRIES + 3);
  ok(!debug.bait.spot && state.bait === 2 && /pick the bait back up/.test(toasts.at(-1)), "a spot no bear wants gives the bait back once");
}
{
  const { state, run, debug } = lay(true);
  state.player.x = COME_RANGE + 20;
  run(BAIT_LIFE_S + 1, 0.5);
  ok(!debug.bait.spot && state.bait === 1, "a bait left alone rots and is gone");
}
{
  const { debug, run } = lay(true);
  run(5);
  const { age } = debug.bait.spot;
  run(60, 1, { paused: true });
  run(60, 1, { playing: false });
  ok(age > 4 && debug.bait.spot.age === age, "bait does not rot while the game is paused");
}
process.exit(bad ? 1 : 0);

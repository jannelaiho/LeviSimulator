import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "esbuild";

const out = await build({
  stdin: {
    contents: `
      export { applyCommand } from "./src/sim/commands.ts";
      export { tickStats } from "./src/sim/stats.ts";
      export { newState, serialize, deserialize } from "./src/sim/state.ts";
      export { buyFromShop, renewSeasonPass, SEASON_PASS_ID } from "./src/shop/catalogue.ts";
      export { QUEST_BY_ID } from "./src/quests/defs.ts";`,
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  nodePaths: [new URL("../node_modules", import.meta.url).pathname],
  write: false,
  logLevel: "silent",
});
installStorageStub();
const m = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, name) => {
  console.log(`${c ? "PASS" : "FAIL"} ${name}`);
  if (!c) bad++;
};

const at = (day, hour) => (day - 1) * 1440 + hour * 60;
const buyAt = (hour) => {
  const s = m.newState(0, 0, 1);
  s.time = at(2, hour);
  s.lastDay = 2;
  s.stats.money = 1000;
  m.applyCommand(s, { type: "buy", item: "liftpass" }, {});
  return s;
};
const goTo = (s, day, hour) => {
  s.time = at(day, hour);
  m.tickStats(s, {}, 1 / 60);
  return s.stats.hasLiftPass;
};

let s = buyAt(17);
ok(s.stats.hasLiftPass, "a pass is bought");
ok(!goTo(s, 3, 0.1), "a pass bought at 17:00 ends at midnight");
ok(
  s.events.some((e) => /lift pass expired/.test(e.text)),
  "and says so",
);

s = buyAt(22);
ok(/tomorrow/.test(s.venueLine), "a pass bought at 22:00 says it is good tomorrow too");
ok(goTo(s, 3, 0.1), "it lasts past midnight");
ok(goTo(s, 3, 23.9), "and the whole next day");
ok(!goTo(s, 4, 0.1), "and ends at the midnight after that");

s = m.deserialize(m.serialize(buyAt(22)));
ok(goTo(s, 3, 0.1) && !goTo(s, 4, 0.1), "a reload in between changes nothing");

s = buyAt(22);
s.stats.intox = 70;
s.stats.hasSkis = true;
s.player.mode = "ski";
s.player.speed = 12;
s.player.pisteId = "p1";
s.cooldown.patrol = 0;
for (let i = 0; i < 200000 && s.stats.hasLiftPass; i++) {
  s.time = at(2, 22);
  s.stats.energy = s.stats.warmth = 100;
  s.stats.intox = 70;
  m.tickStats(s, {}, 1 / 60);
}
ok(!s.stats.hasLiftPass && !s.stats.passNextDay, "the ski patrol takes tomorrow's pass with it");
ok(!goTo(s, 3, 0.1), "and it does not come back at midnight");

s = buyAt(22);
m.buyFromShop(s, m.SEASON_PASS_ID);
for (let d = 3; d < 6; d++) {
  goTo(s, d, 0.1);
  m.renewSeasonPass(s);
  ok(s.stats.hasLiftPass, `a season pass bought on top still works on day ${d}`);
}

const happy = m.QUEST_BY_ID.get("happy_hour");
const blockedAt = (hour) => {
  const q = m.newState();
  q.time = at(2, hour);
  return !happy.inHours(q) && !!happy.blocked({ s: q });
};
ok(!blockedAt(14) && !blockedAt(16), "the happy hour quest can be taken at 14:00 and 16:00");
ok(blockedAt(18.5) && blockedAt(17.5) && blockedAt(2), "but not at 17:30, 18:30 or in the night");

process.exit(bad ? 1 : 0);

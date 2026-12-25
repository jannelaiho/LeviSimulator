import { readFileSync } from "node:fs";
import { installStorageStub } from "./helpers/browser.mjs";
import { build } from "./helpers/build.mjs";

const root = new URL("..", import.meta.url).pathname;
const out = await build({
  stdin: {
    contents: [
      `export * from "./src/coffeecard/rules.ts";`,
      `export { LEAVES } from "../places/levi/content/coffeecard/places.ts";`,
      `export { ENTRIES } from "./src/guide/catalogue.ts";`,
      `export { pickTonight } from "./src/guide/evening.ts";`,
      `export { styleMenu } from "./src/sim/items.ts";`,
      `export { venueStyle } from "./src/sim/venueStyle.ts";`,
      `export { priceOf } from "./src/sim/party.ts";`,
      `export { applyCommand } from "./src/sim/commands.ts";`,
      `export { newState, serialize, deserialize } from "./src/sim/state.ts";`,
      `export { AchEngine, freshChar } from "./src/achievements/engine.ts";`,
    ].join("\n"),
    resolveDir: root,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "neutral",
  write: false,
  logLevel: "silent",
});
installStorageStub();
const M = await import("data:text/javascript;base64," + Buffer.from(out.outputFiles[0].text).toString("base64"));

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

const features = JSON.parse(readFileSync(`${root}public/world/features.json`, "utf8"));
const world = { features, heightAt: () => 0 };
const venue = (id) => features.venues.find((v) => v.id === id);
const at = (id, s = M.newState()) => {
  s.player.mode = "inside";
  s.player.venueId = id;
  s.stats.money = 500;
  return s;
};
const buy = (s, item) => (M.applyCommand(s, { type: "buy", item }, world), s);

ok(M.PLACES.length === 18 && M.LEAVES.every((l) => l.length === 9), "two leaves of nine places");
ok(new Set(M.PLACES.map((p) => p.venue)).size === 18 && new Set(M.PLACES.map((p) => p.stamp)).size === 18, "every place is there once, with its own stamp");
ok(
  M.PLACES.every((p) => venue(p.venue)),
  "every place is in the village",
);
ok(
  M.PLACES.every((p) => venue(p.venue).kind !== "club"),
  "no night club is on the card, since they shut",
);
const wanted = features.venues.filter((v) => ["bar", "cafe", "hotel"].includes(v.kind)).map((v) => v.id);
ok(
  wanted.every((id) => M.PLACES.some((p) => p.venue === id)),
  "no bar, café or hotel is left out",
);

const s = buy(at("v12"), "beer");
ok(s.coffeeCard?.join() === "v12", "a beer at Panimö is stamped");
ok(buy(s, "water").coffeeCard.length === 1, "one stamp a place");
ok(buy(at("v25", s), "coffee").coffeeCard.join() === "v12,v25", "the next place adds its own");
ok(!buy(at("v10"), "rental").coffeeCard && !buy(at("v10"), "liftpass").coffeeCard, "skis and lift passes are no coffee");
ok(!buy(at("v39"), "coffee").coffeeCard && !buy(at(null), "coffee").coffeeCard, "nor is anything bought elsewhere");
const broke = at("v12");
broke.stats.money = 1;
ok(!buy(broke, "beer").coffeeCard, "a declined card gets no stamp");
const banned = at("v12");
banned.brawl = { bans: { v12: banned.time + 60 } };
ok(!buy(banned, "beer").coffeeCard, "nor does a banned guest");
const busy = buy(buy(at("v26"), "beer"), "coffee");
ok(busy.coffeeCard?.length === 1, "a second order with full hands changes nothing");

ok(M.deserialize(M.serialize(s)).coffeeCard.join() === "v12,v25", "the card is in the save");
ok(M.stampCount(M.deserialize(M.serialize(M.newState()))) === 0, "a save from before the card has none");

const near = at("v12", M.newState());
[near.player.x, near.player.z] = venue("v12").door;
ok(M.nextStamp(near, features.venues).id === "v12", "the nearest place is pointed out");
ok(M.nextStamp(buy(near, "beer"), features.venues).id !== "v12", "and once stamped, another");

const row = M.ENTRIES.find((e) => e.id === "coffee");
const ctx = (state) => ({ s: state, world: { features } });
ok(!!row.at(ctx(near)) && !row.done(ctx(near)), "the phone's guide leads there");
ok(!row.begun(ctx(M.newState())) && row.begun(ctx(near)) && row.evening(ctx(near)).n === 18, "a started card can be the evening's goal");

const tonight = (state) => M.pickTonight([row], { s: state, world: { features }, hour: 22 }, () => ({ x: 0, z: 0 }));
ok(tonight(M.newState()) === null && tonight(near)?.id === "coffee", "and is never tonight's goal before the first stamp");

const full = M.newState();
for (const p of M.PLACES.slice(1)) buy(at(p.venue, full), "water");
ok(!M.cardFull(full) && M.priceOf(at("v25", full), "coffee", world) > 0, "seventeen stamps are not a full card");
const older = M.deserialize(M.serialize(full));
older.coffeeCard.push("v999");
ok(M.stampCount(older) === 17 && !M.cardFull(older), "a stamp from a place no longer on the card does not count");
buy(at(M.PLACES[0].venue, full), "water");
ok(M.cardFull(full) && row.done(ctx(full)) && row.at(ctx(full)) === null && row.evening(ctx(full)) === null, "a full card is done");
ok(M.priceOf(at("v25", full), "coffee", world) === 0 && M.priceOf(full, "korvapuusti", world) > 0, "then coffee is free, the bun is not");
ok(M.priceOf(at("v39", full), "coffee", world) > 0 && M.priceOf(near, "coffee", world) > 0, "but not in the shop, nor before the card is full");
ok(
  M.PLACES.every((p) => [12, 22].every((h) => M.styleMenu(M.venueStyle(venue(p.venue).kind, venue(p.venue).name), h).some((m) => m.id === "coffee"))),
  "every place on the card sells coffee, by day and by night",
);
full.stats.money = 0;
full.player.venueId = "v25";
full.carry = undefined;
const before = full.stats.money;
buy(full, "coffee");
ok(full.carry?.hand?.item === "coffee" && full.stats.money === before, "also for a player without a euro");

const env = { t: { lifts: 1, venues: 1 }, pistes: new Map(), venues: new Set(), summit: null, coop: new Set(), aurora: 0, remotes: 0 };
const engine = new M.AchEngine(M.freshChar(), env.t);
const earned = (state) => {
  engine.observe(state, 0.25, env);
  return engine.evaluate().filter((g) => g.def.id === "coffeecard").length;
};
ok(earned(near) === 0 && earned(full) === 2, "nine and eighteen stamps are earned");
ok(earned(near) === 0 && engine.val("stamps") === 18, "and stay earned on a new trip");

console.log(bad ? "SOME FAILED" : "ALL OK");
process.exit(bad ? 1 : 0);

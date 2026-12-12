// Node unit checks for the rental counters' "Gear to keep" shelf (src/shop/catalogue.ts): buying takes the money once
// and keeps the piece through a save, a short wallet buys nothing, every piece has a wardrobe look, and the season
// pass leaves a lift pass each morning but not twice in a day, nor straight after the ski patrol took it.
import { build } from "esbuild";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { pathToFileURL } from "node:url";

const dir = mkdtempSync(join(tmpdir(), "levi-shop-"));
const outfile = join(dir, "bundle.mjs");
await build({
  stdin: {
    contents: [
      `import "./src/render/flagSim.ts";`,
      `export * from "./src/shop/catalogue.ts";`,
      `export { newState, serialize, deserialize } from "./src/sim/state.ts";`,
      `export { REWARD_LOOKS, cleanCharLook, effectiveLook, randomCharLook } from "./src/profiles/look.ts";`,
    ].join("\n"),
    resolveDir: new URL("..", import.meta.url).pathname,
    loader: "ts",
  },
  bundle: true,
  format: "esm",
  platform: "node",
  outfile,
  write: true,
  logLevel: "silent",
});
globalThis.localStorage ??= { getItem: () => null, setItem() {}, removeItem() {} };
const g = await import(pathToFileURL(outfile).href);
rmSync(dir, { recursive: true, force: true });

let bad = 0;
const ok = (c, m) => {
  console.log(`${c ? "PASS" : "FAIL"} ${m}`);
  if (!c) bad++;
};

ok(
  g.SHOP_LOOKS.every((l) => g.REWARD_LOOKS[l.id]),
  "every shop piece has a wardrobe look",
);
ok(new Set(g.SHOP_LOOKS.map((l) => l.id)).size === g.SHOP_LOOKS.length, "shop ids are unique");
ok(
  g.SHOP_LOOKS.every((l) => g.cleanCharLook({ ...g.randomCharLook(), wear: [l.id] }).wear[0] === l.id),
  "a saved look keeps wearing a shop piece",
);

const s = g.newState(0, 0, 1);
s.stats.money = 500;
const parka = g.SHOP_LOOKS.find((l) => l.id === "shop_down_parka");
let r = g.buyFromShop(s, parka.id);
ok(r.ok && r.look?.id === parka.id && s.stats.money === 500 - parka.price, "buying a piece takes its price");
r = g.buyFromShop(s, parka.id);
ok(!r.ok && r.why === "owned" && s.stats.money === 500 - parka.price, "a piece is bought only once");
r = g.buyFromShop(s, "shop_chrome_skis");
ok(!r.ok && r.why === "money" && !g.ownsLook(s, "shop_chrome_skis"), "a short wallet buys nothing");
ok(!g.buyFromShop(s, "shop_nope").ok, "an unknown id buys nothing");

const back = g.deserialize(g.serialize(s));
ok(g.ownsLook(back, parka.id), "a bought piece survives a save");
const worn = g.effectiveLook({ ...g.randomCharLook(), wear: [parka.id] }, back.prog.unlocked);
ok(worn.jacket === 0x86b8d8, "a bought piece changes the worn look");

const t = g.newState(0, 0, 2);
t.stats.money = 1000;
t.stats.hasLiftPass = false;
r = g.buyFromShop(t, g.SEASON_PASS_ID);
ok(r.ok && t.stats.hasLiftPass && t.stats.money === 1000 - g.SEASON_PASS_PRICE, "the season pass costs its price and covers today");
ok(!g.buyFromShop(t, g.SEASON_PASS_ID).ok, "the season pass is bought only once");
t.stats.hasLiftPass = false; // the ski patrol took today's
g.renewSeasonPass(t);
ok(!t.stats.hasLiftPass, "a pass the patrol took is not back the same day");
t.time += 1440;
g.renewSeasonPass(t);
ok(t.stats.hasLiftPass, "a new morning brings a fresh day pass");
const after = g.deserialize(g.serialize(t));
after.stats.hasLiftPass = false;
after.time += 1440;
g.renewSeasonPass(after);
ok(after.stats.hasLiftPass && g.hasSeasonPass(after), "the season pass survives a save");
const none = g.newState(0, 0, 3);
none.time += 1440;
g.renewSeasonPass(none);
ok(!none.stats.hasLiftPass, "no season pass, no free day pass");

if (bad) {
  console.log(`${bad} shop check(s) failed`);
  process.exit(1);
}
console.log("shop: all checks passed");

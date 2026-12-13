// e2e: shop low
// covers: game/src/shop/
// covers: game/src/ui/counterExtras.ts
// covers: game/src/ui/choiceWheel.ts
// covers: game/src/ui/choiceLayout.ts
// The rental counter's "Gear to keep" shelf, one player offline (src/shop): the wheel offers the pieces and the season
// pass in their own group, a piece bought there costs its price, is worn at once (the skis turn carbon black) and
// leaves the shelf; the season pass gives today's lift pass; a reload keeps both.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, watchErrors, checkNoErrors, boot, shot, waitTitle, hudLive } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await page.routeWebSocket(/.*/, (ws) => ws.close());
await boot(page, { query: "&lowgfx=1" });

await page.evaluate(() => {
  const L = window.__levi;
  L.state.stats.money = 1000;
  L.state.stats.hasLiftPass = false;
  const v = L.world.features.venues.find((q) => q.id === "v43");
  L.commands.push({ type: "teleport", x: v.door[0] + 1.5, z: v.door[1] + 1.5 });
});
await until(
  page,
  () => {
    const L = window.__levi;
    const v = L.world.features.venues.find((q) => q.id === "v43");
    return Math.hypot(L.state.player.x - v.door[0], L.state.player.z - v.door[1]) < 4;
  },
  null,
  5000,
);
await page.evaluate(() => window.__levi.interiors.requestEnter("v43"));
const inside = await until(page, () => window.__levi.state.interior?.id === "v43" && window.__levi.state.player.mode === "inside", null, 15000);
check(!!inside, "walked into the ski rental (v43)");
await page.evaluate(() => {
  const L = window.__levi;
  const it = L.state.interior;
  const pt = L.interiors.layout(it.id).points.find((p) => p.kind === "counter");
  it.x = pt.x;
  it.z = pt.z;
});
let menu = null;
for (let i = 0; i < 8 && !menu; i++) {
  await page.keyboard.press("KeyE");
  menu = await until(page, () => window.__levi.choice.info.open && window.__levi.choice.info.ids.length, null, 1000);
}
check(!!menu, `rental counter wheel open (${menu} slots)`);
const top = await page.evaluate(() => window.__levi.choice.info.ids);
const keep = top.indexOf("group:keep");
check(keep >= 0 || top.includes("shop_race_skis"), `the wheel has a "Gear to keep" group (${JSON.stringify(top)})`);
if (keep >= 0) await page.keyboard.press(keep === 9 ? "Digit0" : `Digit${keep + 1}`);
await until(page, () => window.__levi.choice.info.ids.includes("shop_race_skis"), null, 2000);
const shelf = await page.evaluate(() => ({
  ids: window.__levi.choice.info.ids,
  subs: window.__levi.choice.info.subs,
  labels: window.__levi.choice.info.labels,
}));
console.log("shelf:", JSON.stringify(shelf));
check(shelf.ids.includes("shop:season") && shelf.ids.includes("shop_race_skis"), "the shelf lists the season pass and the race skis");
const chromeAt = shelf.ids.indexOf("shop_chrome_skis");
check(chromeAt >= 0 && (await page.evaluate((i) => window.__levi.choice.info.off[i], chromeAt)), "chrome skis (€1200) are greyed out with €1000");
await shot(page, "shelf");
const ski = shelf.ids.indexOf("shop_race_skis");
await page.keyboard.press(ski === 9 ? "Digit0" : `Digit${ski + 1}`);
const bought = await until(page, () => window.__levi.state.prog?.unlocked.includes("shop_race_skis"), null, 3000);
const after = await page.evaluate(() => ({ money: window.__levi.state.stats.money, gear: window.__levi.avatar.look.gear.getHex() }));
check(!!bought && after.money === 610, `race skis bought for €390 (€${after.money} left)`);
check(after.gear === 0x23262b, `the race skis are worn at once (gear #${after.gear.toString(16)})`);
await page.evaluate(() => window.__levi.shop.pick({ kind: "action", id: "shop:season", label: "", price: 290 }));
const pass = await page.evaluate(() => ({
  money: window.__levi.state.stats.money,
  pass: window.__levi.state.stats.hasLiftPass,
  rows: window.__levi.shop.rows("rental counter").map((r) => r.id),
}));
check(pass.money === 320 && pass.pass, `season pass bought for €290 with today's lift pass (€${pass.money} left)`);
check(!pass.rows.includes("shop:season") && !pass.rows.includes("shop_race_skis"), `bought things leave the shelf (${JSON.stringify(pass.rows)})`);

await page.keyboard.press("Escape");
await page.evaluate(() => {
  window.__levi.state.stats.money = 1000;
  window.__levi.shop.pick({ kind: "action", id: "shop_retro_suit", label: "", price: 480 });
});
const suit = await page.evaluate(() => window.__levi.avatar.look.jacket.getHex());
check(suit === 0x36cbbd, `the neon one-piece is worn at once (jacket #${suit.toString(16)})`);
await page.waitForTimeout(500);
await shot(page, "worn");

await page.reload();
await waitTitle(page);
await page.click(".pf-acts [data-k=play]");
await until(page, hudLive, null, 45000);
await page.waitForTimeout(1000);
const kept = await page.evaluate(() => ({
  owned: window.__levi.state.prog?.unlocked.includes("shop_race_skis"),
  season: !!window.__levi.state.shop?.season,
  gear: window.__levi.avatar.look.gear.getHex(),
}));
check(kept.owned && kept.season && kept.gear === 0x23262b, `a reload keeps the skis, worn, and the season pass (${JSON.stringify(kept)})`);
checkNoErrors("shop", page);
await finish(browser);

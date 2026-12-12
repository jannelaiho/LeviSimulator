// The cabin shop on the phone, one player offline (src/cabins/phone*.ts): the home grid has a Cabins tile, the app
// lists the cabins with distance, Rent takes €150 and marks the cabin rented, Buy needs a second tap and takes €3000,
// and a short wallet leaves the buttons off.
import { chromium } from "playwright";
import { GPU_ARGS, check, finish, until, watchErrors, checkNoErrors, boot, shot, skipFlagOff, waitTitle, hudLive } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await page.routeWebSocket(/.*/, (ws) => ws.close());
await boot(page, { query: "&lowgfx=1" });
if (!(await page.evaluate(() => !!window.__levi.cabinsPhone))) await skipFlagOff(browser, "cabins");

await page.evaluate(() => {
  window.__levi.state.stats.money = 5000;
  window.__levi.phone.open();
});
const tile = await until(page, () => [...document.querySelectorAll(".ph-app")].some((e) => e.textContent.includes("Cabins")), null, 5000);
check(!!tile, "the phone's home grid has a Cabins tile");
await page.evaluate(() => [...document.querySelectorAll(".ph-app")].find((e) => e.textContent.includes("Cabins")).click());
await until(page, () => document.querySelectorAll(".cb-c").length >= 3, null, 5000);
const n = await page.$$eval(".cb-c", (e) => e.length);
check(n >= 3, `the app lists the cabins (${n})`);
await shot(page, "list");

await page.click("[data-rent]");
const rent = await until(page, () => !!window.__levi.state.cabins?.rent, null, 3000);
check(!!rent && (await page.evaluate(() => window.__levi.state.stats.money)) === 4850, "Rent takes €150 and gives the key");
check((await page.$$eval(".cb-c.mine", (e) => e.length)) === 1, "the rented cabin's card is marked");

await page.click("[data-buy]");
check((await page.evaluate(() => window.__levi.state.stats.money)) === 4850, "the first tap on Buy takes nothing");
check(/Confirm/.test(await page.textContent("[data-buy].sure")), "Buy asks to be confirmed");
await shot(page, "confirm");
await page.click("[data-buy].sure");
const bought = await until(page, () => window.__levi.state.cabins?.owned.length === 1, null, 3000);
check(!!bought && (await page.evaluate(() => window.__levi.state.stats.money)) === 1850, "the second tap buys it for €3000");

await page.evaluate(() => {
  window.__levi.state.stats.money = 10;
});
await page.keyboard.press("Escape");
await page.evaluate(() => window.__levi.phone.close());
await page.evaluate(() => window.__levi.phone.open());
await page.evaluate(() => [...document.querySelectorAll(".ph-app")].find((e) => e.textContent.includes("Cabins")).click());
await until(page, () => document.querySelectorAll(".cb-c").length >= 3, null, 5000);
const off = await page.$$eval("[data-rent][disabled],[data-buy][disabled]", (e) => e.length);
check(off >= 4, `with €10 every Rent and Buy button is off (${off})`);
await shot(page, "broke");

await checkNoErrors(page);
await browser.close();
finish();

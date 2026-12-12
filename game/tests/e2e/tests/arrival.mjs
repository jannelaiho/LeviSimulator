// Arrival day (src/arrival): a new character gets the five-step panel, each step completes from play and pays,
// the last one opens the Today card, and Skip hides it for good.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page);

const text = () => page.evaluate(() => document.querySelector(".arr")?.innerText ?? "");
const arr = () => page.evaluate(() => window.__levi.arrival.get());

check(await until(page, () => /Arrival day/.test(document.querySelector(".arr")?.innerText ?? ""), null, 15000), "a new character sees the panel");
check(/Skis and a lift pass/.test(await text()), "the first step is the gear");
check((await arr()).off !== true, "the arrival is on");
await shot(page, "step1");

const money0 = await page.evaluate(() => window.__levi.state.stats.money);
await page.evaluate(() => {
  const s = window.__levi.state;
  s.stats.hasSkis = true;
  s.stats.hasLiftPass = true;
});
check(await until(page, () => /Ride a lift/.test(document.querySelector(".arr")?.innerText ?? ""), null, 8000), "skis and a pass move it to the lift step");
check((await page.evaluate(() => window.__levi.state.stats.money)) === money0 + 15, "a step pays €15");

await page.click(".arr [data-a=mark]");
check(await page.evaluate(() => !!window.__levi.events?.guideTarget), "Show on map marks the lift");

for (const id of ["lift", "run", "snap"]) await page.evaluate((i) => window.__levi.arrival.finish(i), id);
check(await until(page, () => /Après/.test(document.querySelector(".arr")?.innerText ?? ""), null, 8000), "after the last-but-one step the drink is next");
await shot(page, "step5");
await page.evaluate(() => window.__levi.arrival.finish("drink"));
check((await arr()).fin === true, "finishing marks it done");
check(await until(page, () => document.querySelector(".today")?.classList.contains("show"), null, 3000), "the last step opens the Today card");
check((await page.evaluate(() => window.__levi.state.stats.money)) === money0 + 15 * 5 + 40, "five steps and the finish pay €115 together");
check(await until(page, () => (document.querySelector(".arr")?.style.display ?? "") === "none", null, 12000), "the panel goes away after the finish");

await page.evaluate(() => {
  const s = window.__levi.state;
  s.arrival = { v: 1, done: [], d0: 0, k0: 0 };
});
check(await until(page, () => /Arrival day/.test(document.querySelector(".arr")?.innerText ?? ""), null, 5000), "a fresh arrival shows again");
await page.click(".arr [data-a=skip]");
check(await until(page, () => (document.querySelector(".arr")?.style.display ?? "") === "none", null, 3000), "Skip hides the panel");

const skipped = await page.evaluate(() => window.__levi.state.stats.money);
await page.evaluate(() => window.__levi.arrival.finish("snap"));
check((await page.evaluate(() => window.__levi.state.stats.money)) === skipped, "a skipped arrival pays nothing for a later post");

checkNoErrors("arrival", page);
await browser.close();
finish();

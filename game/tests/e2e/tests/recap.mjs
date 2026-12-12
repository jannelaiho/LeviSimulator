// End-of-day recap (src/recap): crossing midnight after a day of play shows the card with that day's numbers, a quiet
// day shows nothing, and Esc closes it.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page, { query: "recaptest" });

const shown = () => page.evaluate(() => document.querySelector(".recap")?.classList.contains("show") ?? false);
const text = () => page.evaluate(() => document.querySelector(".recap")?.innerText ?? "");
const nextMidnight = () =>
  page.evaluate(() => {
    const s = window.__levi.state;
    s.time = (Math.floor(s.time / 1440) + 1) * 1440 - 0.5;
  });

// the first mark is taken on the first frame; a quiet day then ends with no card
await page.waitForTimeout(1500);
await nextMidnight();
await page.waitForTimeout(3000);
check(!(await shown()), "a day with nothing done shows no card");

await page.evaluate(() => {
  const s = window.__levi.state;
  s.record.distanceSkied += 4200;
  s.record.drinks += 3;
  s.record.crashes += 1;
  s.stats.money += 45;
});
await nextMidnight();
check(await until(page, () => document.querySelector(".recap")?.classList.contains("show") ?? false, null, 10000), "the card opens when the day ends");
const t = await text();
check(
  /skied\s*4\.2 km/.test(t) && /drinks\s*3/.test(t) && /crash\s*1/.test(t) && /earned\s*\+€45/.test(t),
  `it lists the day's numbers: ${t.replace(/\s+/g, " ")}`,
);
// the card fades by itself after a while and software frames are slow: reopen it so the picture has it
await page.evaluate(() => window.__levi.recap.show({ day: 2, skiedM: 4200, drinks: 3, crashes: 1, money: 45 }));
await shot(page, "recap");

await page.keyboard.press("Escape");
check(!(await shown()), "Esc closes it");
checkNoErrors("recap", page);
await finish(browser);

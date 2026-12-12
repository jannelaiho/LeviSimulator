// The side guide lists the fight keys for as long as a fight goes on, then steps aside.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page, { query: "&lowgfx=1" });
for (let i = 0; i < 3; i++) {
  await page.keyboard.press("q");
  await page.waitForTimeout(700);
}
check(!!(await until(page, () => document.querySelector(".context-guide")?.textContent.includes("Haymaker"), null, 5000)), "a punch brings up the fight keys");
await page.waitForTimeout(600);
await page.screenshot({ path: "/tmp/fight-guide.png" });
await page.waitForTimeout(3000);
for (let i = 0; i < 2; i++) {
  await page.keyboard.press("q");
  await page.waitForTimeout(1500);
}
check(
  await page.evaluate(() => {
    const g = document.querySelector(".context-guide");
    return g?.getAttribute("aria-hidden") === "false" && g.textContent.includes("Haymaker");
  }),
  "the fight keys stay up while the fight goes on",
);
check(
  !!(await until(
    page,
    () =>
      !document.querySelector(".context-guide")?.textContent.includes("Haymaker") ||
      document.querySelector(".context-guide")?.getAttribute("aria-hidden") === "true",
    null,
    15000,
  )),
  "the fight keys go away after the fight",
);
checkNoErrors("fight-guide", page, /Failed to load/);
await finish(browser);

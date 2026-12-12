// e2e: game-menu low
// covers: game/src/menu/
// covers: game/src/ui/audioSettings.ts
// The game menu (src/menu): Esc opens it when nothing else took the key, Esc again or Resume closes it, its entries
// open the map and the controls card, and a panel that is already open still gets the first Esc.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page);

const up = () => page.evaluate(() => document.querySelector(".gm")?.classList.contains("show") ?? false);
check(!(await up()), "the menu is not up by itself");

await page.keyboard.press("Escape");
check(await until(page, () => document.querySelector(".gm")?.classList.contains("show"), null, 3000), "Esc opens the menu");
const labels = await page.evaluate(() => [...document.querySelectorAll(".gm button")].map((b) => b.firstChild?.textContent));
check(labels.join() === "Resume,Map,Phone,Controls,Settings,Back to the title", `the entries: ${labels}`);
await shot(page, "menu");
await page.keyboard.press("Escape");
check(await until(page, () => !document.querySelector(".gm")?.classList.contains("show"), null, 3000), "Esc closes it again");

await page.keyboard.press("Escape");
await until(page, () => document.querySelector(".gm")?.classList.contains("show"), null, 3000);
const box = await page.locator(".gm button", { hasText: "Map" }).boundingBox();
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
check(await until(page, () => window.__levi.maps.big.isOpen, null, 3000), "a mouse click on Map opens the big map");
check(!(await up()), "choosing an entry closes the menu");
await page.keyboard.press("Escape");
check(!(await up()), "Esc on the map closes the map and does not open the menu");

await page.keyboard.press("KeyH");
await page.keyboard.press("Escape");
check(!(await up()), "Esc with the controls card open closes the card, not the menu");

// the browser drops the mouse capture when the window loses focus or on Esc: only a plain Esc may open the menu
const relock = async () => {
  await page.mouse.click(640, 360);
  return until(page, () => !!document.pointerLockElement, null, 3000);
};
const dropLock = async () => {
  await page.evaluate(() => document.exitPointerLock());
  await until(page, () => !document.pointerLockElement, null, 3000);
  await page.waitForTimeout(400);
};
if (await relock()) {
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await dropLock();
  check(!(await up()), "losing the window focus does not open the menu");
  await page.waitForTimeout(1200);
  await relock();
  await page.waitForTimeout(1200);
  await page.keyboard.press("KeyH");
  await page.keyboard.press("Escape");
  await dropLock();
  check(!(await up()), "Esc that closes an overlay does not open the menu");
  await page.waitForTimeout(1200);
  await relock();
  await page.waitForTimeout(1200);
  await dropLock();
  check(await up(), "a plain lock loss with nothing else open still opens the menu");
} else check(true, "pointer lock is not available here, lock checks skipped");

checkNoErrors("game-menu", page);
await browser.close();
finish();

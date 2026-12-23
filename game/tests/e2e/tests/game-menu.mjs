// e2e: game-menu low
// covers: game/src/menu/
// covers: game/src/ui/audioSettings.ts
import { chromium } from "playwright";
import { GPU_ARGS, SOFTWARE, boot, check, checkNoErrors, finish, shot, until, watchErrors, skipPart } from "../lib.mjs";

const PRETEND_LOCK = SOFTWARE && process.env.E2E_POINTER_LOCK !== "real";
const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page);

const up = () => page.evaluate(() => document.querySelector(".gm")?.classList.contains("show") ?? false);
check(!(await up()), "the menu is not up by itself");

await page.keyboard.press("Escape");
check(await until(page, () => document.querySelector(".gm")?.classList.contains("show"), null, 3000), "Esc opens the menu");
const labels = await page.evaluate(() => [...document.querySelectorAll(".gm button")].map((b) => b.firstChild?.textContent));
check(labels.join() === "Resume,Map,Phone,Today,Day so far,Controls,Settings,Back to the title", `the entries: ${labels}`);
await shot(page, "menu");
await page.keyboard.press("Escape");
check(await until(page, () => !document.querySelector(".gm")?.classList.contains("show"), null, 3000), "Esc closes it again");

// the game takes a mouse freed this soon after an Esc as part of the same press
await page.waitForTimeout(1600);
await page.keyboard.press("Escape");
await until(page, () => document.querySelector(".gm")?.classList.contains("show"), null, 3000);
check(await page.evaluate(() => !document.pointerLockElement), "the open menu has released the mouse");
const box = await page.locator(".gm button", { hasText: "Map" }).boundingBox();
await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
check(await until(page, () => window.__levi.maps.big.isOpen, null, 3000), "a mouse click on Map opens the big map");
check(!(await up()), "choosing an entry closes the menu");
await page.keyboard.press("Escape");
const mapGone = await until(page, () => !window.__levi.maps.big.isOpen, null, 3000);
check(mapGone && !(await up()), "Esc on the map closes the map and does not open the menu");

await page.keyboard.press("KeyH");
await page.keyboard.press("Escape");
const helpGone = await until(page, () => !document.querySelector(".overlay.help").classList.contains("show"), null, 3000);
check(helpGone && !(await up()), "Esc with the controls card open closes the card, not the menu");

await page.keyboard.press("Escape");
await until(page, () => document.querySelector(".gm")?.classList.contains("show"), null, 3000);
await page.keyboard.press("ArrowUp");
await page.keyboard.press("ArrowUp");
await page.keyboard.press("Enter");
const group = () => page.evaluate(() => document.querySelector(".snd-panel.show [data-group]:not([hidden])")?.dataset.group ?? "");
const seen = [await group()];
for (let i = 0; i < 3; i++) {
  await page.locator(".snd-tabs [role=tab]:focus").press("ArrowRight");
  seen.push(await group());
}
check(seen.join() === "sound,picture,controls,online", `Settings opens by keyboard and the arrow keys reach every group: ${seen}`);
await page.keyboard.press("Escape");
check((await group()) === "", "Esc closes Settings");

// the browser drops mouse capture on Esc or lost focus
const helpUp = () => page.evaluate(() => document.querySelector(".overlay.help").classList.contains("show"));
const relock = async () => {
  await page.mouse.click(640, 360);
  return until(page, () => !!document.pointerLockElement, null, 3000);
};
const dropLock = async () => {
  await page.evaluate(() => document.exitPointerLock());
  await until(page, () => !document.pointerLockElement, null, 3000);
  await page.waitForTimeout(400);
};
// the test's own mouse lock takes Esc as Chrome does; with the browser's real one a script's Esc never frees the mouse
const escKeptByBrowser = async () => {
  if (PRETEND_LOCK) await page.keyboard.press("Escape");
  await dropLock();
};
const escAlsoSent = async () => {
  await page.evaluate(() => (window.__e2eEscReachesPage = true));
  await page.keyboard.press("Escape");
  await dropLock();
  await page.evaluate(() => (window.__e2eEscReachesPage = false));
};
const listUp = () => page.evaluate(() => document.querySelector(".ev-panel.show") !== null);
await page.waitForTimeout(1200);
if (await relock()) {
  await page.waitForTimeout(1200);
  await page.evaluate(() => window.dispatchEvent(new Event("blur")));
  await dropLock();
  check(!(await up()), "losing the window focus does not open the menu");
  await page.waitForTimeout(1200);
  check(await relock(), "a click grabs the mouse before the overlay");
  await page.waitForTimeout(1200);
  await page.keyboard.press("KeyH");
  await escAlsoSent();
  check(!(await up()), "Esc that closes an overlay does not open the menu");
  for (const [pressEsc, browserKind] of [
    [escAlsoSent, "sends the key to the page"],
    [escKeptByBrowser, "keeps the key"],
  ]) {
    await page.waitForTimeout(1200);
    check(await relock(), "a click grabs the mouse again");
    await page.waitForTimeout(1200);
    await page.keyboard.press("KeyJ");
    check(await listUp(), "J opens today's list");
    await pressEsc();
    check(!(await listUp()) && !(await up()), `Esc closes today's list and not more, in a browser that ${browserKind}`);
  }
  await page.waitForTimeout(1200);
  check(await relock(), "a click grabs the mouse before a plain lock loss");
  await page.waitForTimeout(1200);
  await escKeptByBrowser();
  check(await up(), "a plain lock loss with nothing else open still opens the menu");
  await page.keyboard.press("KeyH");
  check((await helpUp()) && !(await up()), "H in the menu opens the controls card, as its row says");
  await page.keyboard.press("KeyI");
  check(!(await page.evaluate(() => document.documentElement.classList.contains("wheel-open"))), "the item wheel stays shut behind the controls card");
  await page.keyboard.press("KeyH");
  const kept = async (open, isUp, name) => {
    await page.waitForTimeout(1200);
    check(await relock(), `a click grabs the mouse before ${name}`);
    await page.waitForTimeout(1500);
    await open();
    check(await isUp(), `${name} is up with the mouse grabbed`);
    await escKeptByBrowser();
    check(!(await isUp()) && !(await up()), `an Esc the browser kept closes ${name}, not opening the menu`);
  };
  await kept(() => page.keyboard.press("KeyH"), helpUp, "the controls card");
  await page.waitForTimeout(1200);
  check(await relock(), "a click grabs the mouse before a click helper frees it");
  await page.waitForTimeout(1500);
  await page.keyboard.press("KeyJ");
  await page.click(".ev-panel.show h3");
  await page.waitForTimeout(1000);
  check((await listUp()) && !(await up()), "a test's click with the mouse grabbed closes nothing and opens no menu");
  await page.keyboard.press("KeyJ");
  await kept(
    () => page.evaluate(() => window.__levi.today.show()),
    () => page.evaluate(() => document.querySelector(".today").classList.contains("show")),
    "the Today card",
  );
} else if (PRETEND_LOCK) check(false, "the pretend pointer lock was not granted");
else skipPart("pointer lock is not available here: lock checks");

checkNoErrors("game-menu", page);
await browser.close();
finish();

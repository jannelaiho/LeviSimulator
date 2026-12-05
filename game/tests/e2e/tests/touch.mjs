// Touch smoke test: Chromium with an iPhone 13 landscape profile: touch UI comes up (html.touch.phone, on-screen buttons),
// the intro skips, the player stands in the village.
import { chromium, devices } from "playwright";
import { BASE, GPU_ARGS, check, finish, shot, startNew, waitTitle, skipIntro, watchErrors, checkNoErrors } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"] });
const page = watchErrors(await ctx.newPage());
await page.goto(`${BASE}/?debug`);
await waitTitle(page);
await startNew(page);
// skip the intro with the key event (no keyboard on a phone) until the HUD is live
check(await skipIntro(page, { synthetic: true }), "character made, intro skipped, HUD up");
await page.waitForTimeout(1500); // first frames of the game for the screenshot
await shot(page, "game");
const st = await page.evaluate(() => ({ touch: document.documentElement.className, btns: document.querySelectorAll("[class*=touch] button, .tc-btn").length, mode: window.__levi.state.player.mode }));
console.log(st);
check(/\btouch\b/.test(st.touch) && /\bphone\b/.test(st.touch), `touch + phone layout (html class "${st.touch}")`);
check(st.btns > 0, `${st.btns} on-screen buttons`);
check(st.mode === "walk", "player on foot");
checkNoErrors("touch", page);
await finish(browser);

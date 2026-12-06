// New-player flow with full graphics: title → character → the intro cinematic plays (watched for
// ~8 s, two screenshots) → Space skips it → in the game, NPCs around.
import { chromium } from "playwright";
import { BASE, GPU_ARGS, check, finish, until, shot, startNew, waitTitle, watchErrors, checkNoErrors } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await page.goto(`${BASE}/?debug&season=off&wx=calm`);
await waitTitle(page);
await shot(page, "1_title");
check(true, "title screen shown");
await startNew(page);
// the intro owns the screen: its overlay is up, the title is gone, the HUD hidden
const introUp = () => !!document.querySelector(".intro2") && !document.querySelector(".title.show");
const hudLive = () => {
  const c = document.querySelector(".hud-clock");
  return !!c?.textContent && c.offsetParent !== null;
};
check(!!(await until(page, introUp, null, 30000)), "intro started");
await page.waitForTimeout(3500);
const shotA = await shot(page, "2_intro_a");
await page.waitForTimeout(4500);
const shotB = await shot(page, "3_intro_b");
check((await page.evaluate(introUp)) && !(await page.evaluate(hudLive)), "intro still playing after 8 s (not skipped by itself, HUD hidden)");
check(!!shotA && !!shotB && !shotA.equals(shotB), `the intro is moving (two different frames${shotA && shotB ? "" : "; a screenshot timed out"})`);
await page.keyboard.press("Space");
const live = await until(
  page,
  () => {
    const c = document.querySelector(".hud-clock");
    return !document.querySelector(".intro2") && !!c?.textContent && c.offsetParent !== null && !!window.__levi?.state?.player;
  },
  null,
  20000,
);
check(!!live, "Space skipped the intro: HUD up");
await page.waitForTimeout(1000); // first frames of the game for the screenshot
await shot(page, "4_game");
const stats = await page.evaluate(() => window.__levi.npcs?.stats?.());
const me = await page.evaluate(() => {
  const s = window.__levi.state;
  return { mode: s.player.mode, x: s.player.x | 0, z: s.player.z | 0 };
});
console.log(stats);
console.log(me);
check(me.mode === "walk", `player on foot at the hotel (${me.x}, ${me.z})`);
check(stats?.pedestrians > 0 && stats?.charactersDrawn > 0, `the village is populated (${stats?.pedestrians} pedestrians, ${stats?.charactersDrawn} drawn)`);
checkNoErrors("flow", page);
await finish(browser);

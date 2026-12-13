// e2e: flow low
// covers: game/src/intro/
// covers: game/src/airport/
// covers: game/src/profiles/
// covers: game/src/npc/pedestrians.ts
// covers: game/src/npc/index.ts
// covers: game/src/world/streets.ts
// covers: game/src/world/streetWear.ts
// covers: game/src/world/roads.ts
// covers: game/src/world/roadDeck.ts
// shared: game/src/main.ts
// shared: game/src/boot/
// shared: game/src/ui/screens.ts
// New-player flow: title → character → the intro cinematic plays (watched for
import { chromium } from "playwright";
import { BASE, GPU_ARGS, check, finish, until, shot, startNew, waitTitle, watchErrors, checkNoErrors, leaveAirport } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
await page.goto(`${BASE}/?debug&season=off&wx=calm`);
await waitTitle(page);
await shot(page, "1_title");
check(true, "title screen shown");
await startNew(page);
const introUp = () => !!document.querySelector(".intro2") && !document.querySelector(".title.show");
const hudLive = () => {
  const c = document.querySelector(".hud-clock");
  return !!c?.textContent && c.offsetParent !== null;
};
check(!!(await until(page, introUp, null, 30000)), "intro started");
await page.waitForTimeout(8000);
check((await page.evaluate(introUp)) && !(await page.evaluate(hudLive)), "intro still playing after 8 s (not skipped by itself, HUD hidden)");
await shot(page, "2_intro", 120000);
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
await page.waitForTimeout(1000);
check(await until(page, () => window.__levi.state.interior?.id === "airport", null, 15000), "a new trip starts in the Kittilä airport hall");
await shot(page, "4_airport");
check(await leaveAirport(page), "the doors and the airport bus take the player to Levi");
check(await until(page, () => window.__levi.state.airport?.ride === "bus", null, 10000), "the trip remembers the airport bus");
const money = await page.evaluate(() => window.__levi.state.stats.money);
check(money === 2491, `the €9 bus fare is paid (€${money} left)`);
await page.waitForTimeout(1000);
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

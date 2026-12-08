// Ruber lists generic restaurant and bar records as stable quick-travel destinations.
import { chromium } from "playwright";
import { BASE, GPU_ARGS, check, checkNoErrors, finish, shot, skipIntro, startNew, waitTitle, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1100, height: 700 } }));

await page.goto(`${BASE}/?debug&season=off&wx=calm&lowgfx=1`);
await waitTitle(page);
await startNew(page);
check(await skipIntro(page), "start new game and skip the intro");
await page.evaluate(() => window.__levi.commands.push({ type: "teleport", x: 554, z: 626 }));
await page.waitForFunction(() => window.__levi.state.player.x > 500);

await page.keyboard.press("KeyO");
await page.waitForSelector(".ph.show .ph-home");
await page.keyboard.press("Digit1");
await page.waitForSelector(".ph-in input");

for (const { query, id, name, shotName } of [
  { query: "Bar", id: "venue:v26", name: "Bar", shotName: "bar" },
  { query: "Restaurant", id: "venue:v31", name: "Restaurant", shotName: "restaurant" },
]) {
  await page.locator(".ph-in input").fill(query);
  const row = page.locator(`[data-destination-id="${id}"]`);
  check((await row.count()) === 1 && (await row.locator(".n").textContent()) === name, `${name} is a taxi destination (${id})`);
  await shot(page, shotName);
}

await checkNoErrors("taxi-destinations", page);
await finish(browser);

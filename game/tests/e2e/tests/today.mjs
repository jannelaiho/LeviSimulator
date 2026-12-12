// The Today card (src/today): the settings entry opens it, it lists the three goals, the next happening and the
// nearest quest giver, Show on map marks the spot, and Esc closes it.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page);

const shown = () => page.evaluate(() => document.querySelector(".today")?.classList.contains("show") ?? false);
check(!(await shown()), "the card is not up by itself in a debug session");

// far from the giver: standing at the spot clears a marker at once, and a taxi is only offered for a distance
const q0 = await page.evaluate(() => window.__levi.today.model().quest);
if (q0) {
  await page.evaluate((q) => window.__levi.commands.push({ type: "teleport", x: q.x + 300, z: q.z, yaw: 0 }), q0);
  await until(page, (q) => Math.hypot(window.__levi.state.player.x - q.x, window.__levi.state.player.z - q.z) > 250, q0, 10000);
}
await page.click(".snd-btn");
await page.click(".today-open");
check(await until(page, () => document.querySelector(".today")?.classList.contains("show"), null, 5000), "the settings entry opens the card");
check(!q0 || (await page.$(".today [data-a=taxi]")) !== null, "a far spot offers a taxi");
const text = await page.evaluate(() => document.querySelector(".today")?.innerText ?? "");
check(/today/i.test(text), "the card says Today");
check(await page.evaluate(() => !document.querySelector(".snd-panel")?.classList.contains("show")), "the settings panel steps aside");
const m = await page.evaluate(() => window.__levi.today.model());
check(m.quest || m.happening, `it points at something: quest ${m.quest?.name}, happening ${m.happening?.title}`);
await shot(page, "card");

const mapBtn = await page.$(".today [data-a=map]");
if (mapBtn) {
  await mapBtn.click();
  check(!(await shown()), "Show on map closes the card");
  check(await page.evaluate(() => !!window.__levi.events?.guideTarget), "Show on map sets the guide target");
}

await page.evaluate(() => window.__levi.today.show());
check(await shown(), "the debug handle opens it again");
await page.keyboard.press("Escape");
check(await until(page, () => !document.querySelector(".today")?.classList.contains("show"), null, 3000), "Esc closes the card");

checkNoErrors("today", page);
await browser.close();
finish();

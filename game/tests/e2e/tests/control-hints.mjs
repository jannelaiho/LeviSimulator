// The movement guide follows the current mode and gets out of the way.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, finish, shot, skipFlagOff, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page);
if (!(await page.$(".context-guide"))) await skipFlagOff(browser, "CONTEXT_HINTS");

check(
  !!(await until(
    page,
    () => {
      const guide = document.querySelector(".context-guide");
      return guide?.textContent.includes("On foot") && guide.textContent.includes("Jump");
    },
    null,
    5000,
  )),
  "on-foot guide shows the available jump control",
);
await shot(page, "foot");
await page.keyboard.press("KeyI");
check(!!(await until(page, () => window.__levi.wheels.isOpen, null, 5000)), "equipment wheel opens");
check(
  !!(await until(page, () => document.querySelector(".context-guide")?.getAttribute("aria-hidden") === "true", null, 5000)),
  "the guide steps aside for the equipment wheel",
);
await page.keyboard.press("Escape");
await until(page, () => !window.__levi.wheels.isOpen, null, 5000);
await page.evaluate(() => {
  const s = window.__levi.state;
  s.stats.hasSkis = true;
  s.stats.xcSkis = undefined;
  window.__levi.commands.push({ type: "toggleSkis" });
});
check(
  !!(await until(
    page,
    () => window.__levi.state.player.mode === "ski" && document.querySelector(".context-guide")?.textContent.includes("Skiing"),
    null,
    5000,
  )),
  "downhill ski controls replace the on-foot guide",
);
check(
  !!(await until(
    page,
    () => {
      const guide = document.querySelector(".context-guide")?.textContent ?? "";
      const prompt = document.querySelector(".hud-prompt")?.textContent ?? "";
      return guide.includes("Skis off") && !prompt.includes("Skis off");
    },
    null,
    5000,
  )),
  "the ski action moves from the bottom prompt to the side guide",
);
check(
  !!(await until(page, () => document.querySelector(".context-guide")?.getAttribute("aria-hidden") === "true", null, 10000)),
  "the standing guide fades after a few seconds",
);
checkNoErrors("control-hints", page, /Failed to load/);
await finish(browser);

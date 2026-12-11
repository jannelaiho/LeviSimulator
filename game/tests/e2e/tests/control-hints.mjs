// The movement guide follows the current mode and gets out of the way; a rented snowboard is drawn where it is.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, finish, shot, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
await boot(page);
check(!!(await page.$(".context-guide")), "the movement guide is on the screen");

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
      // with equipped controls the guide's C row reads "Skis on / off"
      return /Skis (off|on \/ off)/.test(guide) && !prompt.includes("Skis off");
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
await page.evaluate(() => window.__levi.commands.push({ type: "toggleSkis" }));
await until(page, () => window.__levi.state.player.mode === "walk", null, 5000);

// equipment-unit.mjs proves the poses; this is the wiring from the rented board to the drawn avatar and the guide
const board = (where) =>
  until(
    page,
    (w) => {
      const e = window.__levi.avatar.equipment;
      return e.skis === 0 && !e.poles && (w === "feet" ? e.board && !e.boardCarry : e.boardCarry && !e.board);
    },
    where,
    5000,
  );
await page.evaluate(() => {
  window.__levi.state.drive.skis = { itemId: 1, label: "Test snowboard", kind: "board" };
});
check(!!(await board("shoulder")), "on foot the snowboard is carried on the shoulder, no skis or poles");
await page.evaluate(() => window.__levi.commands.push({ type: "toggleSkis" }));
check(!!(await until(page, () => window.__levi.state.player.mode === "ski", null, 5000)), "the snowboard goes on");
check(!!(await board("feet")), "riding draws the snowboard at the feet, no skis or poles");
check(
  !!(await until(page, () => document.querySelector(".context-guide")?.textContent?.includes("Snowboarding"), null, 5000)),
  "the guide says Snowboarding, not Skiing",
);
await page.evaluate(() => {
  window.__levi.state.player.speed = 0;
  window.__levi.commands.push({ type: "toggleSkis" });
});
check(!!(await until(page, () => window.__levi.state.player.mode === "walk", null, 5000)), "the snowboard comes off");
check(!!(await board("shoulder")), "and goes back on the shoulder");
if (await page.evaluate(() => !!window.__levi.tours)) {
  await page.evaluate(() => window.__levi.tours.startHusky(window.__levi.state));
  check(
    !!(await until(
      page,
      () => {
        const guide = document.querySelector(".context-guide");
        const text = guide?.textContent ?? "";
        return guide?.getAttribute("aria-hidden") === "false" && text.includes("Dog sled") && text.includes("Lean") && text.includes("Run behind");
      },
      null,
      5000,
    )),
    "the dog sled guide lists the sled controls on the runners",
  );
  await shot(page, "husky");
  await page.waitForTimeout(8000);
  check(
    await page.evaluate(() => {
      const guide = document.querySelector(".context-guide");
      const prompt = document.querySelector(".hud-prompt")?.textContent ?? "";
      return guide?.getAttribute("aria-hidden") === "false" && guide.textContent.includes("Dog sled") && !/snowball/i.test(prompt);
    }),
    "the dog sled guide stays up for the ride and no snowball prompt shows",
  );
}
checkNoErrors("control-hints", page, /Failed to load/);
await finish(browser);

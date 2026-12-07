// Ski and snowboard equip / unequip rendering uses the right props and poses.
import { chromium } from "playwright";
import { GPU_ARGS, boot, check, checkNoErrors, exception, finish, until, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());

try {
  await boot(page);
  await page.evaluate(() => {
    const L = window.__levi;
    const d = L.state.drive;
    if (!d) throw new Error("drive state is not ready");
    d.skis = { itemId: 1, label: "Test snowboard", kind: "board" };
    L.state.stats.hasSkis = true;
  });

  check(
    !!(await until(
      page,
      () => {
        const e = window.__levi.avatar.equipment;
        return e.boardCarry && !e.board && e.skis === 0 && !e.poles;
      },
      null,
      5000,
    )),
    "walking carries one snowboard on the shoulder without skis or poles",
  );

  await page.evaluate(() => window.__levi.commands.push({ type: "toggleSkis" }));
  check(!!(await until(page, () => window.__levi.state.player.mode === "ski", null, 5000)), "the snowboard equips");
  check(
    !!(await until(
      page,
      () => {
        const e = window.__levi.avatar.equipment;
        return e.board && !e.boardCarry && e.skis === 0 && !e.poles;
      },
      null,
      5000,
    )),
    "riding renders the snowboard at the feet without ski props or poles",
  );
  check(
    !!(await until(page, () => document.querySelector(".context-guide")?.textContent?.includes("Snowboarding"), null, 5000)),
    "desktop controls switch from skiing to snowboard wording",
  );

  await page.evaluate(() => {
    const L = window.__levi;
    L.state.player.speed = 0;
    L.commands.push({ type: "toggleSkis" });
  });
  check(!!(await until(page, () => window.__levi.state.player.mode === "walk", null, 5000)), "the snowboard unequips");
  check(
    !!(await until(
      page,
      () => {
        const e = window.__levi.avatar.equipment;
        return e.boardCarry && !e.board && e.skis === 0 && !e.poles;
      },
      null,
      5000,
    )),
    "unequipping returns the snowboard to the shoulder",
  );
  checkNoErrors("equipment", page);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

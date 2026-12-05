// (join) Shared setup of the bus-* parts (was one script, tests/bus.mjs): two players online in one room, SKIP when
// the build has no join events (JOIN_ENABLED, src/events/joinFlag.ts), teleport and prompt helpers.
import { chromium } from "playwright";
import { GPU_ARGS, skip, watchErrors, boot } from "../lib.mjs";

export async function openPair() {
  const browser = await chromium.launch({ args: GPU_ARGS });
  async function player() {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const page = watchErrors(await ctx.newPage());
    return boot(page, { online: true });
  }
  const [A, B] = await Promise.all([player(), player()]);
  if (!(await A.evaluate(() => !!window.__join))) await skip(browser, "JOIN_ENABLED is off (no window.__join: no ski bus / torch descent in this build)");
  const tp = (P, x, z, yaw) => P.evaluate((a) => { window.__levi.commands.push({ type: "teleport", ...a }); window.__levi.rig.yaw = a.yaw; }, { x, z, yaw });
  const prompt = (P) => P.evaluate(() => document.querySelector(".hud-prompt")?.innerText ?? "");
  return { browser, A, B, tp, prompt };
}

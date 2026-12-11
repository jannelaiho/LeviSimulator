// Typing in the phone chat: every key goes into the text field and none reaches the game's hotkeys (E, Q, C,
// P, Tab, M, H, digits...). Nothing opens, nothing closes, the player does not move, and focus stays in the field.
import { chromium } from "playwright";
import { GPU_ARGS, check, exception, finish, until, watchErrors, checkNoErrors, boot } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const P = watchErrors(await (await browser.newContext({ viewport: { width: 1280, height: 720 } })).newPage());
  await P.routeWebSocket(/.*/, (ws) => ws.close());
  await boot(P, { query: "&lowgfx=1" });

  // what a hotkey would change: open overlays, the phone's app, the player's place and gear
  const snap = () =>
    P.evaluate(() => {
      const L = window.__levi;
      const p = L.state.player;
      return {
        app: L.phone.app,
        wheel: L.wheels.isOpen,
        choice: L.choice.isOpen,
        shown: [...document.querySelectorAll(".show")]
          .map((e) => e.className)
          .filter((c) => !/toast|notif|banner/.test(c))
          .sort(),
        mode: p.mode,
        carry: JSON.stringify(L.state.carry ?? null),
        x: Math.round(p.x * 10),
        z: Math.round(p.z * 10),
      };
    });

  await P.evaluate(() => window.__levi.phone.open("friends"));
  check(!!(await until(P, () => !!document.querySelector(".ph-in input"), null, 5000)), "the phone chat is open");
  // the calls list's Do not disturb box sits above the chat field (it once took the chat field's key guard)
  check(!!(await until(P, () => !!document.querySelector(".ph-calls [data-dnd]"), null, 10000)), "the calls list is shown above the chat");
  await P.click(".ph-in input");
  check(await P.evaluate(() => document.activeElement === document.querySelector(".ph-in input")), "the chat field has focus");
  const before = await snap();

  const TEXT = "eqcpmhtvgfrlbxzo 1234 wasd";
  for (const ch of TEXT) await P.keyboard.press(ch === " " ? "Space" : ch);
  await P.keyboard.press("Tab");
  await P.keyboard.press("Shift+E");
  await P.waitForTimeout(600);
  const after = await snap();

  const value = await P.evaluate(() => document.querySelector(".ph-in input")?.value ?? null);
  check(value === TEXT + "E", `every letter went into the chat field: ${JSON.stringify(value)}`);
  check(await P.evaluate(() => document.activeElement === document.querySelector(".ph-in input")), "focus stays in the chat field (Tab included)");
  for (const k of Object.keys(before))
    check(JSON.stringify(before[k]) === JSON.stringify(after[k]), `typing changed nothing: ${k} ${JSON.stringify(before[k])} → ${JSON.stringify(after[k])}`);

  // Escape leaves the field; the next P is the game's again and closes the phone
  await P.keyboard.press("Escape");
  check(await P.evaluate(() => document.activeElement?.tagName !== "INPUT"), "Escape leaves the chat field");
  await P.keyboard.press("KeyP");
  check(!!(await until(P, () => !window.__levi.phone.app, null, 3000)), "P closes the phone once out of the field");
  checkNoErrors("typing", P);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

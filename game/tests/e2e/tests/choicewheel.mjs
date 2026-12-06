// The choice wheel by key and by touch: a quest giver's pitch goes on the prompt line, the wheel offers Accept or
// Not now, a blocked Accept is answered on the prompt line, and accepting starts the quest.
import { chromium, devices } from "playwright";
import { GPU_ARGS, check, exception, finish, until, shot, watchErrors, checkNoErrors, boot, waitTitle, startNew, skipIntro, BASE, sleep } from "../lib.mjs";
const browser = await chromium.launch({ args: GPU_ARGS });
const info = (P) => P.evaluate(() => window.__levi.choice.info);
const prompt = (P) => P.evaluate(() => document.querySelector(".hud-prompt")?.innerText ?? "");
/** stand next to a quest giver, facing them */
const toGiver = async (P, id) => {
  const g = await P.evaluate((id) => window.__leviQuests.giverAt(id), id);
  await P.evaluate((g) => {
    const L = window.__levi,
      yaw = Math.atan2(2, 0.5);
    L.commands.push({ type: "teleport", x: g.x + 2, z: g.z + 0.5, yaw });
    L.rig.yaw = yaw;
  }, g);
  await until(P, (g) => Math.hypot(window.__levi.state.player.x - g.x - 2, window.__levi.state.player.z - g.z - 0.5) < 0.5, g, 10000);
  await sleep(1200); // the E prompt settles on the giver
};
const questOn = (P, id) => P.evaluate((id) => (window.__levi.state.quests?.active ?? []).some((r) => r.id === id), id);
try {
  // ---------------------------------------------------------------- desktop, by key
  {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 720 } });
    const P = watchErrors(await ctx.newPage());
    await P.routeWebSocket(/.*/, (ws) => ws.close());
    await boot(P);
    await toGiver(P, "instructor");
    await P.keyboard.press("KeyE");
    const main = await until(
      P,
      () => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes("ask:black_run") && window.__levi.choice.info,
      null,
      4000,
    );
    check(!!main, `a tap of E opens Pirjo's wheel: ${JSON.stringify(main?.labels)}`);
    check(/Pirjo/.test(await prompt(P)), `her greeting is on the prompt line: "${await prompt(P)}"`);
    const i = main ? main.ids.indexOf("ask:black_run") : 0;
    await P.keyboard.press(`Digit${i + 1}`);
    const offer = await until(P, () => window.__levi.choice.info.ids.includes("take:black_run") && window.__levi.choice.info, null, 3000);
    check(!!offer && offer.labels.join() === "Accept,Not now", `the offer: ${JSON.stringify(offer?.labels)} (${offer?.subs[0]})`);
    const pitch = await until(
      P,
      () => /black run/i.test(document.querySelector(".hud-prompt")?.innerText ?? "") && document.querySelector(".hud-prompt").innerText,
      null,
      2000,
    );
    check(!!pitch, `the pitch is on the prompt line: "${pitch || (await prompt(P))}"`);
    // no skis: she answers on the prompt line and the offer stays up
    await P.evaluate(() => (window.__levi.state.stats.hasSkis = false));
    await P.keyboard.press("Digit1");
    const no = await until(P, () => /Skis first/.test(document.querySelector(".hud-prompt")?.innerText ?? ""), null, 2000);
    const still = await info(P);
    check(
      !!no && still.open && still.ids.includes("take:black_run") && !(await questOn(P, "black_run")),
      "without skis, Accept gets her answer on the prompt line and the offer stays",
    );
    await P.evaluate(() => (window.__levi.state.stats.hasSkis = true));
    await shot(P, "quest-offer");
    await P.keyboard.press("Escape");
    check(!!(await until(P, () => window.__levi.choice.info.ids.includes("ask:black_run"), null, 2000)), "Esc goes back to her list");
    await P.keyboard.press(`Digit${i + 1}`);
    await until(P, () => window.__levi.choice.info.ids.includes("take:black_run"), null, 3000);
    // move the highlight with S, then commit with E
    await P.keyboard.press("KeyS");
    check((await info(P)).sel === 0, "S highlights the first slot (Accept)");
    await P.keyboard.press("KeyE");
    check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "E commits the highlighted slot and the wheel closes");
    check(await questOn(P, "black_run"), "the quest is accepted");
    // E on a wheel with nothing highlighted leaves
    await P.keyboard.press("KeyE");
    await until(P, () => window.__levi.choice.info.open, null, 3000);
    await P.keyboard.press("KeyE");
    check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "E with nothing highlighted leaves");
    checkNoErrors("choicewheel desktop", P);
    await ctx.close();
  }

  // ---------------------------------------------------------------- touch
  {
    const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"] });
    const P = watchErrors(await ctx.newPage());
    await P.routeWebSocket(/.*/, (ws) => ws.close());
    await P.goto(`${BASE}/?debug&season=off&wx=calm`);
    await waitTitle(P);
    await startNew(P);
    check(await skipIntro(P, { synthetic: true }), "touch: intro skipped");
    const cdp = await ctx.newCDPSession(P);
    const tap = async (i) => {
      const p = await P.evaluate((i) => window.__levi.choice.slotPoint(i), i);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: p.x, y: p.y, radiusX: 8, radiusY: 8, force: 1 }] });
      await sleep(80);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await P.evaluate(() => (window.__levi.state.stats.hasSkis = true));
    await toGiver(P, "instructor");
    // the on-screen E button (a tap)
    const e = await P.evaluate(() => {
      const b = document.querySelector(".tc-e");
      if (!b || b.getBoundingClientRect().width === 0) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    });
    if (e) {
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: e.x, y: e.y, radiusX: 8, radiusY: 8, force: 1 }] });
      await sleep(80);
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    } else await P.evaluate(() => document.dispatchEvent(new KeyboardEvent("keydown", { code: "KeyE", bubbles: true })));
    const main = await until(
      P,
      () => window.__levi.choice.info.open && window.__levi.choice.info.ids.includes("ask:black_run") && window.__levi.choice.info,
      null,
      4000,
    );
    check(!!main, `touch: the E button opens Pirjo's wheel (${e ? "button" : "key event"})`);
    const hidden = await P.evaluate(() => [...document.querySelectorAll(".tc-e, .tc-jump")].every((b) => b.getBoundingClientRect().width === 0));
    check(hidden, "touch: the touch buttons step aside");
    const i = main ? main.ids.indexOf("ask:black_run") : 0;
    await tap(i);
    const offer = await until(P, () => window.__levi.choice.info.ids.includes("take:black_run") && window.__levi.choice.info, null, 3000);
    check(!!offer, "touch: tapping the quest shows Accept / Not now");
    await shot(P, "quest-offer-touch");
    await tap(1); // Not now
    check(!!(await until(P, () => window.__levi.choice.info.ids.includes("ask:black_run"), null, 2000)), "touch: Not now goes back to her list");
    await tap(i);
    await until(P, () => window.__levi.choice.info.ids.includes("take:black_run"), null, 3000);
    await tap(-1); // the hub goes back
    check(!!(await until(P, () => window.__levi.choice.info.ids.includes("ask:black_run"), null, 2000)), "touch: tapping the hub goes back");
    await tap(i);
    await until(P, () => window.__levi.choice.info.ids.includes("take:black_run"), null, 3000);
    await tap(0); // Accept
    check(!!(await until(P, () => !window.__levi.choice.info.open, null, 2000)), "touch: Accept closes the wheel");
    check(await questOn(P, "black_run"), "touch: the quest is accepted");
    checkNoErrors("choicewheel touch", P);
    await ctx.close();
  }
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

// "Watch the intro" on the title screen, full graphics: I starts the film, Space skips it, the title comes back with
// storage, the sim state, the world time and the connection as they were; a click on the entry plays it again and
// a stretch runs unskipped, then it ends by itself. Then the same on a phone in landscape with taps.
import { chromium, devices } from "playwright";
import { BASE, GPU_ARGS, SLACK, check, exception, finish, shot, until, waitTitle, watchErrors, checkNoErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const introUp = () => !!document.querySelector(".intro2") && !document.querySelector(".title.show");
  const titleBack = () => !document.querySelector(".intro2") && !!document.querySelector(".title.show .pf-intro");
  const introT = () => window.__introT ?? -1;
  // everything a replay must leave alone: storage (saves, the seen flag), the sim state with its clock, the net
  const snapshot = () => ({
    storage: JSON.stringify(Object.fromEntries(Object.keys(localStorage).map((k) => [k, localStorage.getItem(k)]))),
    state: JSON.stringify(window.__levi?.state ?? null),
    online: !!window.__leviNet?.client?.isOnline,
    hud: !!document.querySelector(".hud-clock")?.offsetParent,
  });

  /** Make a character with real clicks and stay on the title (no trip starts). */
  const makeCharacter = async (page, tap) => {
    const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
    await press(".pf-acts [data-k=new]");
    const nm = await page.waitForSelector("input[data-k=name]", { timeout: 10000 * SLACK });
    if (!(await nm.inputValue())) await nm.fill("Tester" + Math.floor(Math.random() * 900 + 100));
    await press("[data-k=ok]");
    await page.waitForFunction(() => /Play as/.test(document.querySelector(".pf-acts [data-k=play]")?.textContent ?? ""), null, { timeout: 10000 * SLACK });
  };

  // ---- desktop
  const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
  await page.goto(`${BASE}/?debug&season=off&wx=calm`);
  await waitTitle(page);
  await makeCharacter(page, false);
  check(await page.isVisible(".pf-intro"), "the title shows the Watch the intro entry");
  await shot(page, "1_title");
  const before = await page.evaluate(snapshot);

  await page.keyboard.press("KeyI");
  check(!!(await until(page, introUp, null, 30000)), "I starts the intro and the title steps aside");
  check(!!(await until(page, () => (window.__introT ?? -1) > 1.5, null, 30000)), "the intro is running");
  await shot(page, "2_intro");
  await page.keyboard.press("Space");
  check(!!(await until(page, titleBack, null, 15000)), "Space skips it: back on the title");
  const after = await page.evaluate(snapshot);
  check(after.storage === before.storage, "storage unchanged (save, seen flag)");
  check(after.state === before.state, "sim state and its clock unchanged");
  check(after.online === before.online && !after.hud, "no trip started, connection as it was");

  await page.click(".pf-intro");
  check(!!(await until(page, introUp, null, 30000)), "the entry's button starts it again");
  await page.waitForTimeout(6000);
  const t = await page.evaluate(introT);
  check(t > 4 && (await page.evaluate(introUp)), `a stretch plays without a skip (intro at ${t.toFixed(1)} s)`);
  await shot(page, "3_intro_unskipped");
  // let it end by itself: jump to its last seconds (debug seek), then the film's own clock finishes it
  await page.evaluate(() => {
    window.__introSeek = 41;
  });
  await page.waitForTimeout(300);
  await page.evaluate(() => {
    window.__introSeek = undefined;
  });
  check(!!(await until(page, titleBack, null, 30000)), "at its end the intro returns to the title by itself");
  const ended = await page.evaluate(snapshot);
  check(ended.storage === before.storage && ended.state === before.state && !ended.hud, "nothing changed after a full play either");
  checkNoErrors("desktop", page);

  // ---- phone, landscape: the entry by tap, a tap skips
  const ctx = await browser.newContext({ ...devices["iPhone 13 landscape"] });
  const phone = watchErrors(await ctx.newPage());
  await phone.goto(`${BASE}/?debug&season=off&wx=calm`);
  await waitTitle(phone);
  await makeCharacter(phone, true);
  check(await phone.isVisible(".pf-intro"), "phone: the entry is on the title");
  await shot(phone, "4_phone_title");
  const pBefore = await phone.evaluate(snapshot);
  await phone.tap(".pf-intro");
  check(!!(await until(phone, introUp, null, 30000)), "phone: a tap starts the intro");
  check(!!(await until(phone, () => (window.__introT ?? -1) > 1.5, null, 30000)), "phone: the intro is running");
  await shot(phone, "5_phone_intro");
  await phone.tap("body", { position: { x: 400, y: 200 } });
  check(!!(await until(phone, titleBack, null, 15000)), "phone: a tap skips it, back on the title");
  const pAfter = await phone.evaluate(snapshot);
  check(pAfter.storage === pBefore.storage && pAfter.state === pBefore.state && !pAfter.hud, "phone: nothing changed");
  checkNoErrors("phone", phone);
} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

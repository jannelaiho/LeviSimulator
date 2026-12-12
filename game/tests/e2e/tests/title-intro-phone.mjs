// "Watch the intro" on a phone (the iPhone profile is low-end, so it runs as a low test): a tap starts the film, a tap skips it, nothing changed. Split from
// title-intro so each stays inside the per-test limit where full-graphics WebGL is drawn in software.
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
  const makeCharacter = async (page, tap) => {
    const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
    await press("[data-k=new]");
    const nm = await page.waitForSelector("input[data-k=name]", { timeout: 10000 * SLACK });
    if (!(await nm.inputValue())) await nm.fill("Tester" + Math.floor(Math.random() * 900 + 100));
    await press("[data-k=ok]");
    await page.waitForFunction(() => /Play as/.test(document.querySelector(".pf-acts [data-k=play]")?.textContent ?? ""), null, { timeout: 10000 * SLACK });
  };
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

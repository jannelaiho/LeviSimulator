// "Watch the intro" on the title screen, full graphics: I starts the film, Space skips it, the title comes back with
// storage, the sim state, the world time, the connection, the weather, the sky, the hidden avatar and NPCs and the
// speaker button as they were; a click on the entry plays it again and a stretch runs unskipped, then it ends by
// itself, and the title's arrows and Enter still work. Then the same on a phone in landscape with taps.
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
  // what the film changes while it runs and must put back: the weather, the sky hour (fog colour, exposure), the
  // objects it hides (the intro's own list in src/intro/index.ts), the speaker button
  const looks = () => {
    const L = window.__levi,
      w = window.__leviWeather ?? {};
    const HIDE =
      /^(npcs?|vehicles|reindeer|characters|avatar|player|event-beacons|event-props|quests|iceFishing|molkky|cards-pickup|tours-(dogs|dog-legs|lines|deer|deer-head|deer-legs|dogsled|sleigh|reki))$/i;
    const shown = [];
    L.scene.traverse((o) => HIDE.test(o.name) && shown.push(`${o.name}:${o.visible}`));
    const btn = document.querySelector(".snd-btn");
    return {
      weather: ["snow", "cloud", "activity", "visibility", "aurora"].map((k) => `${k}:${(w[k] ?? 0).toFixed(2)}`).join(" "),
      sky: `${L.scene.fog?.color?.getHexString?.() ?? ""} ${L.renderer.toneMappingExposure.toFixed(3)}`,
      hidden: `${shown.join(" ")} avatar:${L.avatar.root.visible} npcs:${L.npcs.root.visible}`,
      speaker: btn ? `${btn.style.visibility}|${getComputedStyle(btn).visibility}` : "none",
      filter: L.renderer.domElement.style.filter,
    };
  };
  /** the film's changes undone, a few frames after the title is back */
  const looksBack = async (page, before, when) => {
    await page.waitForTimeout(500);
    const now = await page.evaluate(looks);
    for (const k of Object.keys(before))
      check(now[k] === before[k], `${when}: ${k} as before (${now[k] === before[k] ? now[k].slice(0, 80) : `${before[k]} -> ${now[k]}`})`);
  };

  /** Make a character with real clicks and stay on the title (no trip starts). */
  const makeCharacter = async (page, tap) => {
    const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
    await press("[data-k=new]");
    const nm = await page.waitForSelector("input[data-k=name]", { timeout: 10000 * SLACK });
    if (!(await nm.inputValue())) await nm.fill("Tester" + Math.floor(Math.random() * 900 + 100));
    await press("[data-k=ok]");
    await page.waitForFunction(() => /Play as/.test(document.querySelector(".pf-acts [data-k=play]")?.textContent ?? ""), null, { timeout: 10000 * SLACK });
  };
  const selected = (page) => page.evaluate(() => document.querySelector(".pf-card.on .nm")?.textContent ?? "");

  // ---- desktop
  const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
  await page.goto(`${BASE}/?debug&season=off&wx=calm`);
  await waitTitle(page);
  await makeCharacter(page, false);
  await makeCharacter(page, false);
  check(await page.isVisible(".pf-intro"), "the title shows the Watch the intro entry");
  await shot(page, "1_title");
  // the live weather follows the wall clock, even on the title: pin it, so any difference is the film's
  await page.evaluate(() => {
    window.__leviWeather.force = { snow: 0.3, cloud: 0.5, activity: 0.2, windX: 1, windZ: 0 };
  });
  await page.waitForTimeout(500);
  const before = await page.evaluate(snapshot);
  const looksBefore = await page.evaluate(looks);

  await page.keyboard.press("KeyI");
  check(!!(await until(page, introUp, null, 30000)), "I starts the intro and the title steps aside");
  check(!!(await until(page, () => (window.__introT ?? -1) > 1.5, null, 30000)), "the intro is running");
  const during = await page.evaluate(looks);
  check(during.hidden !== looksBefore.hidden && /avatar:false/.test(during.hidden), "while it plays the film hides the avatar and the live game");
  await shot(page, "2_intro");
  await page.keyboard.press("Space");
  check(!!(await until(page, titleBack, null, 15000)), "Space skips it: back on the title");
  const after = await page.evaluate(snapshot);
  check(after.storage === before.storage, "storage unchanged (save, seen flag)");
  check(after.state === before.state, "sim state and its clock unchanged");
  check(after.online === before.online && !after.hud, "no trip started, connection as it was");
  await looksBack(page, looksBefore, "after a skip");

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
  await looksBack(page, looksBefore, "after a full play");
  // the title's own keys still work: arrows pick the other character, Enter plays (a new trip: its intro)
  const was = await selected(page);
  await page.keyboard.press("ArrowRight");
  const picked = await selected(page);
  check(!!picked && picked !== was, `ArrowRight picks the other character (${was} -> ${picked})`);
  await page.keyboard.press("Enter");
  check(
    !!(await until(
      page,
      () => !document.querySelector(".title.show") && (!!document.querySelector(".intro2") || !!document.querySelector(".hud-clock")?.offsetParent),
      null,
      30000,
    )),
    "Enter starts the trip",
  );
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

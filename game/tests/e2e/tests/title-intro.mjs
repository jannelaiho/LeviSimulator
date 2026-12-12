// "Watch the intro" on the title screen, full graphics: I starts the film, Space skips it, the title comes back with
import { chromium } from "playwright";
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
  const looks = () => {
    const L = window.__levi,
      w = window.__leviWeather ?? {};
    const HIDE =
      /^(npcs?|vehicles|reindeer|characters|avatar|player|event-beacons|event-props|quests|iceFishing|molkky|tours-(dogs|dog-legs|lines|deer|deer-head|deer-legs|dogsled|sleigh|reki))$/i;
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
  const looksBack = async (page, before, when) => {
    await page.waitForTimeout(500);
    const now = await page.evaluate(looks);
    for (const k of Object.keys(before))
      check(now[k] === before[k], `${when}: ${k} as before (${now[k] === before[k] ? now[k].slice(0, 80) : `${before[k]} -> ${now[k]}`})`);
  };

  const makeCharacter = async (page, tap) => {
    const press = (sel) => (tap ? page.tap(sel) : page.click(sel));
    await press("[data-k=new]");
    const nm = await page.waitForSelector("input[data-k=name]", { timeout: 10000 * SLACK });
    if (!(await nm.inputValue())) await nm.fill("Tester" + Math.floor(Math.random() * 900 + 100));
    await press("[data-k=ok]");
    await page.waitForFunction(() => /Play as/.test(document.querySelector(".pf-acts [data-k=play]")?.textContent ?? ""), null, { timeout: 10000 * SLACK });
  };
  const selected = (page) => page.evaluate(() => document.querySelector(".pf-card.on .nm")?.textContent ?? "");

  const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
  await page.goto(`${BASE}/?debug&season=off&wx=calm`);
  await waitTitle(page);
  await makeCharacter(page, false);
  await makeCharacter(page, false);
  check(await page.isVisible(".pf-intro"), "the title shows the Watch the intro entry");
  await shot(page, "1_title");
  await page.evaluate(() => {
    window.__leviWeather.force = { snow: 0.3, cloud: 0.5, activity: 0.2, windX: 1, windZ: 0 };
  });
  await page.waitForTimeout(500);
  // the weather eases to the forced values over game time, so a slow software-WebGL start has not got there yet;
  // a replay that ends later would then look "changed"
  await until(page, () => Math.abs(window.__leviWeather.snow - 0.3) < 0.005 && Math.abs(window.__leviWeather.cloud - 0.5) < 0.005, null, 90000);
  const before = await page.evaluate(snapshot);
  const looksBefore = await page.evaluate(looks);

  await page.keyboard.press("KeyI");
  check(!!(await until(page, introUp, null, 30000)), "I starts the intro and the title steps aside");
  check(!!(await until(page, () => (window.__introT ?? -1) > 1.5, null, 30000)), "the intro is running");
  const during = await page.evaluate(looks);
  check(during.hidden !== looksBefore.hidden && /avatar:false/.test(during.hidden), "while it plays the film hides the avatar and the live game");
  await shot(page, "2_intro", 8000);
  await page.keyboard.press("Space");
  check(!!(await until(page, titleBack, null, 15000)), "Space skips it: back on the title");
  const after = await page.evaluate(snapshot);
  check(after.storage === before.storage, "storage unchanged (save, seen flag)");
  check(after.state === before.state, "sim state and its clock unchanged");
  check(after.online === before.online && !after.hud, "no trip started, connection as it was");
  await looksBack(page, looksBefore, "after a skip");

  await page.click(".pf-intro");
  check(!!(await until(page, introUp, null, 30000)), "the entry's button starts it again");
  // software WebGL draws the intro at a frame or two a second and its clock steps a capped time per frame: wait for progress, not a fixed 4 s
  const played = await until(page, () => (window.__introT ?? -1) > 0.5, null, 60000);
  const t = await page.evaluate(introT);
  check(!!played && (await page.evaluate(introUp)), `a stretch plays without a skip (intro at ${t.toFixed(1)} s)`);
  await shot(page, "3_intro_unskipped", 8000);
  // let it end by itself: jump to its last seconds (debug seek), then the film's own clock finishes it
  await page.evaluate(() => {
    window.__introSeek = 41;
  });
  // hold the seek until a drawn frame has taken it: software WebGL draws a frame or two a second
  await until(page, () => (window.__introT ?? -1) > 40, null, 60000);
  await page.evaluate(() => {
    window.__introSeek = undefined;
  });
  check(!!(await until(page, titleBack, null, 30000)), "at its end the intro returns to the title by itself");
  const ended = await page.evaluate(snapshot);
  check(ended.storage === before.storage && ended.state === before.state && !ended.hud, "nothing changed after a full play either");
  await looksBack(page, looksBefore, "after a full play");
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

} catch (e) {
  await exception(e);
} finally {
  await finish(browser);
}

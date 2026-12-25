import { hudLive, SLACK, SOFTWARE, standing, startNew, until, waitTitle } from "../lib.mjs";
import { installSeed, separateIds } from "./seededPage.mjs";

export const SEED_STEP_MS = 1000 / 60;
const SEED_START_MS = 600_000;
const SEED_DATE = "2026-01-15T12:00:00+02:00";

/** The whole number behind a `--seed`, or null without one. */
export function readSeed(text) {
  if (text === null) return null;
  const seed = Number(text);
  if (!(Number.isInteger(seed) && seed >= 0 && text !== "")) throw new Error("--seed is a whole number, e.g. --seed 1");
  return seed;
}

async function serveScript(route) {
  try {
    const response = await route.fetch();
    await route.fulfill({ response, body: separateIds(await response.text()) });
  } catch {
    // the page is closing, or it reports the script as not loaded
    await route.abort().catch(() => {});
  }
}

/** Before the page opens the game. A room's players and clock and the server's answers differ every run, so a seeded run always plays offline. `silent` for pictures: sound makes them differ, but belongs in a measured frame. */
export async function seedPage(page, seed, { silent = false } = {}) {
  await page.addInitScript(`(${installSeed})(window, ${JSON.stringify({ seed, stepMs: SEED_STEP_MS, date: SEED_DATE, silent })})`);
  await page.route((url) => url.pathname.endsWith(".js"), serveScript);
  await page.routeWebSocket(/.*/, (ws) => ws.close());
  await page.route("**/api/**", (route) => route.fulfill({ status: 502 }));
}

/** Runs frames until `fn` answers, for at most `timeout` ms of the page's clock. */
export async function untilSeeded(page, fn, arg, timeout) {
  await page.evaluate(`window.__seed.run(${Math.ceil(timeout / SEED_STEP_MS)}, () => (${fn})(${JSON.stringify(arg)}))`);
  return page.evaluate(fn, arg);
}

/** From the title screen into the game, which then stands still until frames are run. False when the HUD never came up. */
export async function enterSeeded(page, { phone = false } = {}) {
  await waitTitle(page);
  await page.evaluate(() => {
    if (!window.__seed.idsDrawn()) throw new Error("three.js makes its ids in a new way, which separateIds in seededPage.mjs does not find");
    const title = window.__levi.state;
    window.__seedTripBegun = () => window.__levi.state !== title;
  });
  await startNew(page);
  const space = (type) =>
    phone
      ? page.evaluate((t) => window.dispatchEvent(new KeyboardEvent(t, { code: "Space" })), type)
      : page.keyboard[type === "keydown" ? "down" : "up"]("Space");
  // the film moves the clouds and the chairs: no frame runs before it has heard the key, or it plays for as long as that takes
  const heard = () => !!document.querySelector(".hold-skip.on") || window.__seedTripBegun();
  const giveUp = Date.now() + 45000 * SLACK;
  for (;;) {
    await space("keydown");
    if (await page.evaluate(heard)) break;
    await space("keyup");
    if (Date.now() > giveUp) return false;
    await page.waitForTimeout(50);
  }
  await page.evaluate((ms) => {
    window.__seed.setClock(ms);
    void window.__seed.run(Number.POSITIVE_INFINITY, window.__seedTripBegun);
  }, SEED_START_MS / 2);
  const begun = await until(page, () => window.__seedTripBegun(), null, 45000);
  await space("keyup");
  if (!begun) return false;
  await page.evaluate(() => window.__seed.pause());
  standing.add(page);
  // jobs the game starts 1.5 to 4 s after loading go on in real time once begun: a GPU gets here before them
  if (!SOFTWARE) await page.waitForTimeout(5000);
  await page.evaluate((ms) => {
    // each try to reach the server ends in real time and draws a random number
    window.__leviNet.client.stop();
    window.__seed.restart(ms);
  }, SEED_START_MS);
  return untilSeeded(page, hudLive, null, 10000);
}

/** The terrain shade worker answers in real time: lets its last answer land on the next picture. */
export async function settleShade(page) {
  await page.waitForTimeout(1500);
  await page.evaluate(() => window.__seed.run(2));
}

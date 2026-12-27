// Run against a local server serving a fresh build: cd game && npm run build && npx wrangler dev --local --port 8787 &
// npm run webcam-stills -- http://127.0.0.1:8787 [camera id …]
import fs from "node:fs";
import { chromium } from "playwright";
import { fakePointerLock } from "../tests/e2e/helpers/pointerLock.mjs";
import { buildChunks, GPU_ARGS, SLACK, SOFTWARE, suppressDraws, waitTitle } from "../tests/e2e/lib.mjs";
import { WEATHER } from "../tests/e2e/look-weather.mjs";
const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const out = new URL("../public/webcams/", import.meta.url);
fs.mkdirSync(out, { recursive: true });
const QUALITY = 62;

const browser = await chromium.launch({ args: GPU_ARGS });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await suppressDraws(page);
  if (SOFTWARE) await page.addInitScript(fakePointerLock);
  // automatic picks the low tier on software WebGL
  await page.addInitScript(() => localStorage.setItem("levisim.gfx", "high"));
  // the real sky over Levi would replace the clear one
  await page.route("**/api/weather", (route) => route.fulfill({ status: 204 }));
  await page.goto(`${base}/?debug&season=off&wx=calm&style=painted`);
  await waitTitle(page);
  await buildChunks(page);
  await page.evaluate(({ at, snow, cloud }) => {
    const w = window.__leviWeather;
    Object.defineProperty(w, "offsetMs", { configurable: true, get: () => at - Date.now() });
    w.force = { snow, cloud };
  }, WEATHER.clear);
  await page.keyboard.press("KeyC");
  await page.waitForFunction(() => window.__leviNet?.watching && window.__leviNet.client.isOnline, null, { timeout: 60000 * SLACK });
  await page.addStyleTag({ content: ".wc-bar, .wc-list, .net-chat, .net-chat-in, .net-status, .snd-btn { display: none !important; }" });
  const only = process.argv.slice(3);
  const ids = (await page.evaluate(() => window.__levi.webcams.d.cams.map((c) => c.id))).filter((id) => !only.length || only.includes(id));
  for (const id of ids) {
    await page.evaluate((id) => {
      const w = window.__levi.webcams;
      w.choose(w.d.cams.findIndex((c) => c.id === id));
    }, id);
    await page.waitForTimeout(4000); // the NPCs fill in around a new camera
    // noon in the shared world clock; set it again until the caption shows it, the clock can still be settling
    for (let i = 0; i < 5; i++) {
      await page.evaluate(() => {
        const s = window.__levi.state;
        window.__leviClock.debugOffsetMs += (((((12 * 60 - (s.time % 1440) + 720) % 1440) + 1440) % 1440) - 720) * 1000;
      });
      await page.waitForTimeout(2500); // the sky blends to the new hour
      const hour = await page.evaluate(() => Number(/ (\d\d):\d\d /.exec(document.querySelector(".wc-stamp")?.textContent ?? "")?.[1]));
      if (hour >= 11 && hour <= 13) break;
    }
    const file = new URL(`${id}.jpg`, out);
    await page.evaluate(() => {
      window.__e2eDraw = 2;
    });
    if (SOFTWARE) await page.waitForFunction(() => window.__e2eDraw === 0, null, { timeout: 60000 * SLACK });
    await page.screenshot({ path: file.pathname, type: "jpeg", quality: QUALITY, timeout: 60000 * SLACK });
    console.log(`${id}: ${fs.statSync(file).size} bytes`);
  }
} finally {
  await browser.close();
}

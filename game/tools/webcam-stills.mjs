// Renders the still picture of every slope webcam that a /cam/<id> link shows in its preview (worker/camLink.ts):
// game/public/webcams/<id>.jpg, 1200 x 630, around noon, with the webcam's caption and without its buttons.
// Run it after a camera is added or moved, against a local server that serves a fresh build:
//   cd game && npm run build && npx wrangler dev --port 8787 &
//   npm run webcam-stills -- http://127.0.0.1:8787 [camera id …]   (no ids: every camera)
import fs from "node:fs";
import { createRequire } from "node:module";

const require = createRequire(new URL("../package.json", import.meta.url));
const { chromium } = require("playwright");
const base = (process.argv[2] ?? "http://127.0.0.1:8787").replace(/\/$/, "");
const out = new URL("../public/webcams/", import.meta.url);
fs.mkdirSync(out, { recursive: true });

const args =
  process.platform === "darwin"
    ? ["--use-angle=metal", "--ignore-gpu-blocklist", "--enable-gpu"]
    : ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"];
const browser = await chromium.launch({ args });
try {
  const page = await browser.newPage({ viewport: { width: 1200, height: 630 }, deviceScaleFactor: 1 });
  await page.goto(`${base}/?debug&season=off&wx=calm`);
  await page.waitForSelector(".title.show", { timeout: 180000 });
  await page.keyboard.press("KeyC");
  await page.waitForFunction(() => window.__leviNet?.watching && window.__leviNet.client.isOnline, null, { timeout: 60000 });
  await page.addStyleTag({ content: ".wc-bar, .wc-list, .net-chat, .net-chat-in, .net-status, .snd-btn { display: none !important; }" });
  const only = process.argv.slice(3);
  const ids = (await page.evaluate(() => window.__levi.webcams.d.cams.map((c) => c.id))).filter((id) => !only.length || only.includes(id));
  for (const id of ids) {
    await page.evaluate((id) => {
      const w = window.__levi.webcams;
      w.choose(w.d.cams.findIndex((c) => c.id === id));
    }, id);
    await page.waitForTimeout(4000); // the NPCs fill in around a new camera
    // noon in the shared world clock (it runs a game minute a second): the best light of a December day
    // (set it again until the caption shows it: the clock can still be settling on the server's time)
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
    await page.screenshot({ path: file.pathname, type: "jpeg", quality: 78, timeout: 180000 });
    console.log(`${id}: ${fs.statSync(file).size} bytes`);
  }
} finally {
  await browser.close();
}

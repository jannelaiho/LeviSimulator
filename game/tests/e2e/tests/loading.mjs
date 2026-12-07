// The loading plate stays visibly active, fits desktop and phone, respects reduced motion and reports real build stages.
import { chromium } from "playwright";
import { BASE, GPU_ARGS, check, checkNoErrors, finish, shot, until, waitTitle, watchErrors } from "../lib.mjs";

const browser = await chromium.launch({ args: GPU_ARGS });
const page = watchErrors(await browser.newPage({ viewport: { width: 1280, height: 720 } }));
let releaseMeta;
const metaHeld = new Promise((resolve) => {
  releaseMeta = resolve;
});
await page.route("**/world/meta.json", async (route) => {
  await metaHeld;
  await route.continue();
});
await page.addInitScript(() => {
  window.__loadingStatuses = [];
  const animate = window.requestAnimationFrame.bind(window);
  window.__restoreAnimationFrames = () => {
    window.requestAnimationFrame = animate;
  };
  window.requestAnimationFrame = () => 0;
  let last = "";
  const collect = () => {
    const status = document.querySelector(".loading .status")?.textContent?.trim();
    if (status && status !== last) {
      last = status;
      window.__loadingStatuses.push(status);
    }
  };
  new MutationObserver(collect).observe(document, { childList: true, characterData: true, subtree: true });
});

await page.goto(`${BASE}/?debug&season=off&wx=calm`, { waitUntil: "domcontentloaded" });
await until(page, () => !!document.querySelector(".loading .status"), null, 10000);
check(await page.locator(".loading .status").textContent(), "loading status is visible while the first request is held");
const active = await page.locator(".loading .plane").evaluate((bar) => ({
  animation: getComputedStyle(bar, "::after").animationName,
  width: bar.getBoundingClientRect().width,
  decorative: bar.getAttribute("aria-hidden") === "true",
}));
check(active.animation === "fly" && active.width >= 300 && active.decorative, "the desktop loading indicator is clearly animated and decorative");
await shot(page, "desktop");

await page.setViewportSize({ width: 844, height: 390 });
const phoneFits = await page.locator(".loading").evaluate((plate) => {
  const msg = plate.querySelector(".msg").getBoundingClientRect();
  const status = plate.querySelector(".status").getBoundingClientRect();
  const bar = plate.querySelector(".plane").getBoundingClientRect();
  return msg.left >= 0 && msg.right <= innerWidth && status.left >= 0 && status.right <= innerWidth && bar.right <= innerWidth;
});
check(phoneFits, "the loading content fits a landscape phone");
await shot(page, "phone");

await page.emulateMedia({ reducedMotion: "reduce" });
const reduced = await page.locator(".loading .plane").evaluate((bar) => {
  const fill = getComputedStyle(bar, "::after");
  return { animation: fill.animationName, fillWidth: fill.width, barWidth: getComputedStyle(bar).width };
});
check(reduced.animation === "none" && reduced.fillWidth === reduced.barWidth, "reduced motion uses a static full-width indicator");

releaseMeta();
await waitTitle(page);
await page.evaluate(() => window.__restoreAnimationFrames());
const statuses = await page.evaluate(() => window.__loadingStatuses);
const expected = [
  "Downloading the map and terrain…",
  "Preparing the forest…",
  "Building the fell…",
  "Building Sirkka…",
  "Placing village details…",
  "Planting the forest…",
  "Finishing the trip…",
];
check(
  expected.every((status, i) => statuses.indexOf(status) >= (i ? statuses.indexOf(expected[i - 1]) : 0)),
  "real loading milestones appear in order",
);
checkNoErrors("loading", page);
await finish(browser);

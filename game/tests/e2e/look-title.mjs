import path from "node:path";
import { realErrors, SLACK, suppressDraws, waitTitle, watchErrors } from "./lib.mjs";

const SIZES = {
  desktop: { viewport: { width: 1280, height: 720 } },
  phone: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

// the 3D view behind the menu is hidden: a screenshot with it times out on software WebGL
/** Returns the errors the pages logged. */
export async function titlePictures(browser, url, outDir) {
  const errors = [];
  for (const [name, options] of Object.entries(SIZES)) {
    const context = await browser.newContext(options);
    const page = watchErrors(await context.newPage());
    await suppressDraws(page);
    await page.goto(url);
    await waitTitle(page);
    await page.addStyleTag({ content: "canvas { visibility: hidden !important }" });
    const file = path.join(outDir, `title-${name}.png`);
    await page.screenshot({ path: file, timeout: 30000 * SLACK });
    console.log(JSON.stringify({ shot: file }));
    // an offline preview has no Worker, so its API calls fail with 502
    errors.push(...realErrors(page, /Failed to load resource: the server responded with a status of 502/));
    await context.close();
  }
  return errors;
}

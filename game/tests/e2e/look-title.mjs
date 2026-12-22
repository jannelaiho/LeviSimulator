import path from "node:path";
import { SLACK, suppressDraws, waitTitle, watchErrors } from "./lib.mjs";

const SIZES = {
  desktop: { viewport: { width: 1280, height: 720 } },
  phone: { viewport: { width: 844, height: 390 }, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
};

/** look.mjs --title: the main menu at desktop and phone size. The 3D view behind it is hidden: a screenshot with it times out on software WebGL. */
export async function titlePictures(browser, url, outDir) {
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
    await context.close();
  }
}

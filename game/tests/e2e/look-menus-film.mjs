// How a menu opens and closes, for look-menus.mjs. A frame on software WebGL takes longer than the motion itself, so the
// page's animations are held as they start and set to each time by hand. Motion that code steps itself is not held.
import { rmSync } from "node:fs";
import { saveSheet } from "./helpers/devPage.mjs";

const TIMES = [0, 40, 90, 250];
const WIDTH = 640;

// runs in the page
function holdMotion(longest) {
  const seen = new Set(document.getAnimations());
  const held = new Map();
  let now = 0;
  let frame = 0;
  const hold = () => {
    for (const a of document.getAnimations()) {
      if (seen.has(a)) continue;
      seen.add(a);
      if (!(a.effect.getComputedTiming().endTime <= longest)) continue;
      a.pause();
      a.currentTime = 0;
      held.set(a, now);
    }
  };
  const everyFrame = () => {
    hold();
    frame = requestAnimationFrame(everyFrame);
  };
  // a menu that opens and is measured in one go would have started before the next frame
  const changes = new MutationObserver(hold);
  changes.observe(document, { subtree: true, childList: true, attributes: true });
  everyFrame();
  const each = (use) => {
    // an animation whose element is gone would start again if its time were set
    for (const [a, from] of held) if (a.playState !== "idle") use(a, from);
  };
  window.__film = {
    to(ms) {
      hold();
      now = ms;
      each((a, from) => {
        a.currentTime = ms - from;
      });
    },
    end() {
      changes.disconnect();
      cancelAnimationFrame(frame);
      each((a) => a.finish());
      const names = [...held.keys()].map((a) => {
        const { target, pseudoElement } = a.effect;
        const on = target.classList[0] ? `.${target.classList[0]}` : target.tagName.toLowerCase();
        return `${on}${pseudoElement ?? ""} ${a.transitionProperty ?? a.animationName ?? "script"}`;
      });
      return [...new Set(names)];
    },
  };
}

async function strip(page, act) {
  await page.evaluate(holdMotion, 5000);
  const pictures = [];
  let moved = [];
  try {
    await act(page);
    await page.waitForTimeout(300);
    for (const ms of TIMES) {
      await page.evaluate((ms) => window.__film.to(ms), ms);
      pictures.push(await page.screenshot({ type: "jpeg", quality: 90, timeout: 90000 }));
    }
  } finally {
    moved = await page.evaluate(() => window.__film.end());
  }
  return { pictures, moved };
}

const row = (title, { pictures, moved }) => {
  const cells = pictures.map((p, i) => `<figure><img src="data:image/jpeg;base64,${p.toString("base64")}"><figcaption>${TIMES[i]} ms</figcaption></figure>`);
  return `<h2>${title}</h2><p>${moved.join(", ") || "nothing moves"}</p><div>${cells.join("")}</div>`;
};

/** Saves one strip with a row of opening and a row of closing. `opened` is what `is` said at the end of the opening, `moved` whether anything was held. */
export async function filmMenu(browser, page, { file, title, open, is, close }) {
  rmSync(file, { force: true });
  await page.waitForTimeout(500);
  const opening = await strip(page, open);
  await page.waitForTimeout(500);
  const opened = await is(page);
  const closing = await strip(page, close);
  await saveSheet(browser, file, {
    width: TIMES.length * WIDTH,
    css: `div{display:flex}figure{margin:0;width:${WIDTH}px}img{width:100%;display:block}h2,p,figcaption{margin:8px}`,
    body: row(`${title}, opening`, opening) + row(`${title}, closing`, closing),
  });
  return { opened, moved: opening.moved.length + closing.moved.length > 0 };
}

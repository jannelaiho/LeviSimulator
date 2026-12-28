import { devices } from "playwright";

// an iPhone 13 to 16 and an iPhone SE, on their sides, with the whole screen as the game asks for it
const PHONES = { phone: { width: 844, height: 390, dpr: 3 }, "phone-small": { width: 667, height: 375, dpr: 2 } };
const SCREENS = [...Object.keys(PHONES), "desktop"];
const PAUSED_MS = 3000;

/**
 * Reads --as: one entry a player, words joined by "+", such as "phone+kunta,painted,phone". Returns { screen, style } for
 * each of `count` players; `style` is null where the page keeps the game's own choice.
 */
export function looksOf(text, count, screen = "desktop") {
  const entries = text ? text.split(",") : [];
  if (entries.length && entries.length !== count) throw new Error(`--as names ${entries.length} players, the run has ${count}`);
  return Array.from({ length: count }, (_, i) => {
    const look = { screen, style: null };
    for (const word of (entries[i] ?? "").split("+").filter(Boolean)) {
      if (SCREENS.includes(word)) look.screen = word;
      else if (/^[a-z]+$/.test(word)) look.style = word;
      else throw new Error(`--as: not a screen or a style: ${word}`);
    }
    return look;
  });
}

/** What `browser.newContext` takes for a "phone" or "phone-small" screen in an engine ("webkit", "chromium" or "firefox"). */
export function phoneContext(engine, screen = "phone") {
  const { width, height, dpr } = PHONES[screen];
  const size = { viewport: { width, height }, hasTouch: true };
  // Playwright's iPhones leave room for Safari's bars and the notch, which a page with viewport-fit=cover gets as well
  if (engine === "webkit") return { ...devices["iPhone 13 landscape"], ...size, screen: { width, height }, deviceScaleFactor: dpr };
  return { ...size, deviceScaleFactor: 2, ...(engine === "chromium" ? { isMobile: true } : {}) };
}

const isPaused = async (page) => {
  let timer;
  const late = new Promise((done) => {
    timer = setTimeout(done, PAUSED_MS, false);
  });
  const open = page.evaluate(() => !!document.querySelector(".gm.show")).catch(() => false);
  return Promise.race([open, late]).finally(() => clearTimeout(timer));
};

/** A warning that names the players whose pause menu is open, or null. */
export async function pausedLine(players) {
  const paused = await Promise.all(players.map((page) => !page.isClosed() && isPaused(page)));
  const names = paused.flatMap((is, i) => (is ? [String.fromCharCode(65 + i)] : []));
  return names.length ? `WARNING the pause menu is open for ${names.join(", ")}: keys do nothing there until Esc closes it` : null;
}

const isUpright = (page) => page.evaluate(() => document.documentElement.classList.contains("phone") && matchMedia("(orientation: portrait)").matches);

/**
 * Before a reload: a phone page left upright stays behind "Turn sideways", where it cannot be resumed. Call the returned
 * function once the page has left the game, since a full screen page refuses a new size.
 */
export async function sidewaysLater(page) {
  if (!(await isUpright(page))) return null;
  const { width, height } = page.viewportSize();
  return () => page.setViewportSize({ width: Math.max(width, height), height: Math.min(width, height) });
}

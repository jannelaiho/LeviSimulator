const SCREENS = ["phone", "desktop"];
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
      if (!/^[a-z]+$/.test(word)) throw new Error(`--as: not a screen or a style: ${word}`);
      if (SCREENS.includes(word)) look.screen = word;
      else look.style = word;
    }
    return look;
  });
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

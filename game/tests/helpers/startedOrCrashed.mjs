/** Waits for `selector`, and fails as soon as the page throws: a game that crashed at the start never shows it. */
export function startedOrCrashed(page, selector, timeout) {
  const crashed = new Promise((_, reject) => page.once("pageerror", (e) => reject(new Error(`the game did not start: ${e.message}`, { cause: e }))));
  return Promise.race([page.waitForSelector(selector, { timeout }), crashed]);
}

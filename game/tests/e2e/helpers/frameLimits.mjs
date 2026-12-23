/** Chromium draws as fast as it can with these, instead of at the display's rate. */
export const NO_DISPLAY_LIMIT = ["--disable-gpu-vsync", "--disable-frame-rate-limit"];

/** Runs in the page before the game: its setting, the cap on fast screens, quiet mode and the unfocused window's rate no longer hold a frame back. */
export function liftGameLimits() {
  localStorage.setItem("levisim.fps", "0");
  localStorage.setItem("levisim.cap40", "0");
  localStorage.setItem("levisim.quiet", "0");
  document.hasFocus = () => true;
}

/** What held the measured frames back, in words. `gameFps` is the game's own limit after the measuring, 0 for none and null in a build that cannot say. */
export function frameLimit(uncapped, gameFps) {
  const held = [
    ...(uncapped ? [] : ["the display's rate"]),
    ...(gameFps === null ? ["perhaps the game's own (a build this old cannot say)"] : gameFps > 0 ? [`the game's ${gameFps} fps`] : []),
  ];
  return held.length ? held.join(" and ") : "none";
}

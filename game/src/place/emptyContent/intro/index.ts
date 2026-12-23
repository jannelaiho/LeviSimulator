type Intro = typeof import("../../../../../places/levi/content/intro");

export const INTRO_SEEN_KEY: Intro["INTRO_SEEN_KEY"] = "introSeen";
export const playIntro: Intro["playIntro"] = () => Promise.resolve();

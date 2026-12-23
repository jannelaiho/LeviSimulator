type Intro = typeof import("../../../../../places/levi/content/intro");
type Fits<T extends Intro> = T;
export type StandInFits = Fits<typeof import("./index")>;

export const INTRO_SEEN_KEY: Intro["INTRO_SEEN_KEY"] = "introSeen";
export const playIntro: Intro["playIntro"] = () => Promise.resolve();

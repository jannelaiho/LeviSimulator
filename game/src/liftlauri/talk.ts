export const NAME = "Lift-Lauri";
export const SAID_MAX = 160;
export const ANSWER_MAX = 180;
export const TURNS_KEPT = 3;

export interface Turn {
  said: string;
  answer: string;
}

export interface Ask {
  said: string;
  before: Turn[];
  hour: number;
  tempC: number;
}

/** What he says when no answer comes: the model is slow, refuses, or the day's amount is used up. */
export const WRITTEN = [
  "Sorry, my ears are still in the lift. It never stopped humming.",
  "Hm. I will think about that for a winter and come back to you.",
  "That is a question for the top station. I only did the bottom one.",
  "My wife answers those. She is in the sauna until Thursday.",
  "Bar down first. Then questions.",
] as const;

export const THINKING = "Hmm.";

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

/** Said as it is, never by the model. */
export const SERIOUS = "Now I am serious. If you feel bad, tell somebody close to you today. In danger, call 112. Any hour.";

const DESPERATE = [
  "kill(?:ing)? my ?self",
  "suicid\\p{L}*",
  "(?:want to|wanna) die(?! (?:laughing|of laughter))",
  "(?:do ?n['’]?t|do not) (?:want to|wanna) (?:live|be alive|exist)(?! (?:in|at|near|next to)(?! (?:this|all|such)))",
  "(?:want to|wanna|going to|gonna) end (?:it all|my life)",
  "(?:hurt|cut)(?:ting)? my ?self on purpose",
  "(?:want to|wanna|going to|gonna) (?:hurt|cut) my ?self",
  "itsemurh\\p{L}*",
  "tapp?a(?:n|a|isin) itseni",
  "(?:haluan|haluaisin|haluun|tahdon|tahtoisin) kuolla(?! nauruun)",
  "(?:en|emmä|emmää) (?:jaksa|halua|haluu|jaksaisi|haluaisi) (?:enää )?elää(?! (?!tässä|täällä|tällä|näissä|tuskissa|kivuissa)\\p{L}+(?:ss[aä]|ll[aä]))",
].join("|");
const DESPERATE_RE = new RegExp(`(?<!\\p{L})(?:${DESPERATE})(?!\\p{L})`, "iu");

export const soundsDesperate = (said: string): boolean => DESPERATE_RE.test(said.replace(/\s+/g, " "));

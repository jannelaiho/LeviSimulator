import { pick } from "../math.ts";
import { type Mood, moodOf } from "./feelings.ts";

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
export const WRITTEN = {
  en: [
    "Sorry, my ears are still in the lift. It never stopped humming.",
    "Hm. I will think about that for a winter and come back to you.",
    "That is a question for the top station. I only did the bottom one.",
    "My wife answers those. She is in the sauna until Thursday.",
    "Bar down first. Then questions.",
  ],
  fi: [
    "Anteeksi, korvat on vielä hississä. Se humisi 41 talvea.",
    "Hm. Mietin tuota yhden talven ja palaan asiaan.",
    "Tuo on yläaseman asioita. Mie hoidin vain alapään.",
    "Vaimo vastaa noihin. Se on saunassa torstaihin asti.",
    "Kysy uudestaan, kun lumi on sulanut.",
  ],
} as const;

export const THINKING = "Hmm.";

/** Said as it is, never by the model. */
export const SERIOUS = {
  en: "Now I am serious. If you feel bad, tell somebody close to you today. In danger, call 112 or your own emergency number. Any hour.",
  fi: "Nyt puhun vakavissani. Jos sulla on paha olla, kerro siitä tänään jollekin läheiselle. Hädässä soita 112. Mihin aikaan vain.",
} as const;

export const KIND = {
  en: "I am sorry to hear that. Words are not my trade, but I listened. Is there somebody you could tell this to today?",
  fi: "Ikävä kuulla. Mie en oo sanojen mies, mutta kuuntelin. Onko sulla joku, jolle voisit kertoa tästä tänään?",
} as const;

export type Tongue = keyof typeof WRITTEN;

const FINNISH =
  /(?<!\p{L})(?:moi|moikka|moro|terve|hei|heippa|kiitos|joo|juu|mikä|mikäs|missä|mistä|mihin|miksi|miks|miten|milloin|kuka|ketä|onko|oletko|ootko|oot|olet|oon|olen|minä|sinä|mä|sä|mie|sie|mun|sun|mulla|sulla|mulle|sulle|minun|sinun|minulla|kerro|sano|voitko|voiko|osaatko|haluan|haluatko|ei|että|niin|vaan|myös|täällä|täältä|tämä|nyt|kun|ja|perkele|saatana|vittu|huomenta|en|aion|taidan|mut|tän|tarviin|musta|poliisi|yksi|yks|olut|hissi|taas|rahat|laula|lainaa|apua|koska|millon|peli|paikka|parempi|maailma|jätti|itse\p{L}*|itte\p{L}*|\p{L}*(?:ää|yö|öö|äi|uo|aa|ii|uu|kk[aäiou]|tt[iu]|äm|yt|hd)\p{L}*|\p{L}{4,}(?:sin|seni|vat|vät|aan|een|iin)|\p{L}{3,}(?:ssa|ssä|sta|stä|lla|llä|lta|ltä|nko|nkö|tko|tkö))(?!\p{L})/iu;
const OTHER = /(?<!\p{L})(?:the|is|you|i|what|and|to|a|my|der|die|das|ich|är|jag|och|det|el|la|que|le|les|je)(?!\p{L})/iu;

export const tongueOf = (said: string): Tongue => (FINNISH.test(said) && !OTHER.test(said) ? "fi" : "en");

/** After a sad line, the next ones are not joked about either. */
export function moodOfTalk(said: string, before: readonly Turn[]): Mood {
  const now = moodOf(said);
  const wasSad = before.some((t) => ["desperate", "sad"].includes(moodOf(t.said)) || t.answer === SERIOUS.en || t.answer === SERIOUS.fi);
  return now === "plain" && wasSad ? "sad" : now;
}

export function unanswered(said: string, before: readonly Turn[]): string {
  const tongue = tongueOf(said);
  const mood = moodOfTalk(said, before);
  if (mood === "plain") return pick(WRITTEN[tongue]);
  return mood === "sad" ? KIND[tongue] : SERIOUS[tongue];
}

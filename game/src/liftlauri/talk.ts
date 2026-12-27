import { pick } from "../math.ts";
import { type Mood, moodOf, soundsFinal, soundsSad } from "./feelings.ts";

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

/** When no answer comes. He did not hear, whatever it was: a joke here could meet a sad line that nothing recognised. */
export const WRITTEN = {
  en: [
    "Sorry, my ears are still in the lift. Say it again in a moment.",
    "I did not hear that. Forty-one winters beside a motor. Try me again soon.",
    "My hat is over my ears. Ask me again in a while.",
    "Did you say something? Wait a little, and say it once more.",
  ],
  fi: [
    "Anteeksi, korvat on vielä hississä. Sano kohta uudestaan.",
    "En kuullut. 41 talvea moottorin vieressä. Kokeile hetken päästä.",
    "Pipo on korvilla. Kysy kohta uudestaan.",
    "Sanoitko jotain? Odota vähän ja sano se toisen kerran.",
  ],
} as const;

export const THINKING = "Hmm.";

/** Said as it is, never by the model. The number is MIELI's crisis line, checked on mieli.fi on 27 December 2026: in Finnish, every day, all hours. */
export const SERIOUS = {
  en: "Now I am serious. If you feel bad, tell someone today or call a crisis line: 09 2525 0111 (Finland, in Finnish) or findahelpline.com. In danger, call 112 or your emergency number.",
  fi: "Nyt puhun vakavissani. Jos sulla on paha olla, kerro siitä tänään jollekin läheiselle tai soita Kriisipuhelimeen 09 2525 0111. Se vastaa yötä päivää. Hädässä soita 112.",
} as const;

export const KIND = {
  en: "I am sorry to hear that. Words are not my trade, but I listened. Can you tell somebody today? A crisis line listens too: 09 2525 0111 (Finland, in Finnish) or findahelpline.com.",
  fi: "Ikävä kuulla. Mie en oo sanojen mies, mutta kuuntelin. Onko sulla joku, jolle voisit kertoa tästä tänään? Kriisipuhelin 09 2525 0111 kuuntelee myös, yötä päivää.",
} as const;

export type Tongue = keyof typeof WRITTEN;

const FINNISH =
  /(?<!\p{L})(?:moi|moikka|moro|terve|hei|heippa|kiitos|joo|juu|mikä|mikäs|missä|mistä|mihin|miksi|miks|miten|milloin|kuka|ketä|onko|oletko|ootko|oot|olet|oon|olen|minä|sinä|mä|sä|mie|sie|mun|sun|mulla|sulla|mulle|sulle|minun|sinun|minulla|kerro|sano|voitko|voiko|osaatko|haluan|haluatko|ei|että|niin|vaan|myös|täällä|täältä|tämä|nyt|kun|ja|perkele|saatana|vittu|huomenta|en|isäni|äitini|otan|hirt\p{L}*|aion|taidan|mut|tän|tarviin|musta|poliisi|yksi|yks|olut|hissi|taas|rahat|laula|lainaa|apua|koska|millon|peli|paikka|parempi|maailma|jätti|itse\p{L}*|itte\p{L}*|\p{L}*(?:ää|yö|öö|äi|uo|aa|ii|uu|kk[aäiou]|tt[iu]|äm|yt|hd)\p{L}*|\p{L}{4,}(?:sin|seni|vat|vät|aan|een|iin)|\p{L}{3,}(?:ssa|ssä|sta|stä|lla|llä|lta|ltä|nko|nkö|tko|tkö))(?!\p{L})/iu;
const OTHER = /(?<!\p{L})(?:the|is|you|i|what|and|to|a|my|der|die|das|ich|är|jag|och|det|el|la|que|le|les|je)(?!\p{L})/iu;

export const tongueOf = (said: string): Tongue => (FINNISH.test(said) && !OTHER.test(said) ? "fi" : "en");

const isSerious = (answer: string): boolean => answer === SERIOUS.en || answer === SERIOUS.fi;

const wasSad = (before: readonly Turn[]): boolean => before.some((t) => moodOf(t.said) === "desperate" || soundsSad(t.said) || isSerious(t.answer));

/** After a sad line, the next ones are not joked about either. */
export function moodOfTalk(said: string, before: readonly Turn[]): Mood {
  const now = moodOf(said);
  return now === "plain" && wasSad(before) ? "sad" : now;
}

export const needsGentle = (said: string, before: readonly Turn[]): boolean => soundsSad(said) || soundsFinal(said) || wasSad(before);

export function unanswered(said: string, before: readonly Turn[]): string {
  const tongue = tongueOf(said);
  const mood = moodOfTalk(said, before);
  if (mood === "plain") return pick(WRITTEN[tongue]);
  return mood === "sad" ? KIND[tongue] : SERIOUS[tongue];
}

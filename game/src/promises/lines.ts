import { BROKEN, KINDS, type PromiseKind } from "./limits.ts";

interface Words {
  /** on the wheel and on the note */
  short: string;
  full: string;
  gone: string;
}

export const WORDS: Record<PromiseKind, Words> = {
  drink: { short: "Not a drop", full: "I will not drink a drop.", gone: "So much for not a drop." },
  fall: { short: "No falling over", full: "I will stay on my feet.", gone: "So much for staying on your feet." },
  fight: { short: "No fighting", full: "I will hit nobody. Not even a reindeer.", gone: "So much for peace on earth." },
  spend: { short: "No spending", full: "My money stays in my pocket.", gone: "So much for saving money." },
  drive: { short: "No driving", full: "I will walk like everybody's grandfather did.", gone: "So much for walking." },
  bar: { short: "No bars", full: "I will not set foot in a bar.", gone: "So much for staying out of bars." },
};

export const wordsOf = (kind: number): Words => WORDS[KINDS[kind]];

/** What villagers have pinned up. Two of them have given up already. */
export interface VillageNote {
  text: string;
  by: string;
  lasted?: string;
}
export const VILLAGE: readonly VillageNote[] = [
  { text: "Learn to stop", by: "Ski class 2" },
  { text: "Sing quieter", by: "Karaoke Kari", lasted: "4 min" },
  { text: "Be on time", by: "The ski bus" },
  { text: "Find the other mitten", by: "Left hand" },
  { text: "Bite nobody", by: "Husky no. 7", lasted: "2 days" },
  { text: "Smile once", by: "Lift operator" },
  { text: "Stay off the road", by: "The reindeer" },
];

export function lastedText(seconds: number): string {
  const s = Math.floor(seconds);
  if (s < 60) return `${s} s`;
  const min = Math.floor(s / 60);
  return min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${min % 60} min`;
}

export const brokeText = (kind: number, held: number): string => `${wordsOf(kind).gone} Your promise lasted ${lastedText(held)}.`;
export const KEPT_TEXT = "You kept your New Year's promise for a whole day. The village did not see that coming.";

/** `nick` must be safe to show already. */
export const friendText = (nick: string, kind: number, state: number, held: number): string =>
  state === BROKEN
    ? `${nick} broke a New Year's promise after ${lastedText(held)}: ${wordsOf(kind).short.toLowerCase()}.`
    : `${nick} kept a New Year's promise for a whole day: ${wordsOf(kind).short.toLowerCase()}.`;

/** The worst words only: slurs, sexual violence and Nazi names. Ordinary swearing passes. */
const ANYWHERE = [
  "hitler",
  "nigger",
  "nigga",
  "neekeri",
  "faggot",
  "tranny",
  "pedofiili",
  "pedophile",
  "paedophile",
  "childporn",
  "lapsiporno",
  "raiskaa",
  "raiskaus",
  "raiskaaja",
  "siegheil",
  "gaschamber",
  "whitepower",
  "killjews",
];
/** Inside other words and names these are harmless (Nazim, grape, Kikerö), so only as a word of their own. */
const ALONE = /^(?:nazi|natsi|rape|rapist|kike|pedo|fag|cunt|huora|ryss[äa]|kkk)s?$/u;

const LOOKS_LIKE: Readonly<Record<string, string>> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t" };

const plain = (s: string): string => s.replace(/[013457]/g, (c) => LOOKS_LIKE[c]);

const HARMLESS = /[Rr]ape[Ss]eed|(?<![a-z])[Ww]hitler|(?<=[a-z])Whitler|(?<![A-Za-z])WHITLER/g;

export function badName(name: string): boolean {
  const nick = name.replace(HARMLESS, "");
  const low = nick.toLowerCase();
  const words = low
    .replace(/([\p{L}])\d+$/u, "$1")
    .split(/[^\p{L}\p{N}]+/u)
    .filter(Boolean);
  if (words.length > 2 && words.every((w) => w.length === 1)) words.push(words.join(""));
  const camel = nick.match(/\p{Lu}?\p{Ll}+|\p{Lu}+(?!\p{Ll})/gu) ?? [];
  if (words.some((w) => ALONE.test(plain(w))) || camel.some((w) => ALONE.test(w.toLowerCase()))) return true;
  const run = plain(low.normalize("NFKD").replace(/[^\p{L}\p{N}]/gu, ""));
  const pairs = run.replace(/(.)\1{2,}/gu, "$1$1");
  const singles = run.replace(/(.)\1{2,}/gu, "$1");
  return ANYWHERE.some((w) => pairs.includes(w) || singles.includes(w));
}

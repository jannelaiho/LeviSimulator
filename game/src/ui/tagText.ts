const SHORT = 28;
const MOST = 40;

/** The words on the bubble over a thing in reach: no emoji, no aside in brackets and no tip after a colon where it gets long unless it is a price, and never a word cut in half. */
export function tagText(label: string): string {
  let t = label
    .replace(/<[^>]*>/g, "")
    // biome-ignore lint/suspicious/noMisleadingCharacterClass: U+FE0F is listed on purpose, to strip variation selectors left beside the emoji
    .replace(/[\u{1F000}-\u{1FAFF}\u{2600}-\u{27BF}\u{FE0F}]/gu, "")
    .replace(/\s+/g, " ")
    .trim();
  if (t.length > SHORT) t = t.replace(/\s*\([^)€]*\)/g, "");
  if (t.length <= MOST) return t;
  const price = /\s*\([^)]*€[^)]*\)$/.exec(t)?.[0] ?? "";
  const whole = t.slice(0, t.length - price.length);
  const colon = whole.indexOf(": ");
  const words = colon > 0 ? whole.slice(0, colon) : whole;
  const room = MOST - 1 - price.length;
  if (words.length <= room) return words + price;
  const end = words.lastIndexOf(" ", room);
  return `${words.slice(0, end > 0 ? end : room)}…${price}`;
}
